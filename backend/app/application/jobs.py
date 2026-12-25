"""Durable background work: at-least-once delivery with leases, retries and a final failure."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from contextlib import suppress
from dataclasses import dataclass
from time import perf_counter
from typing import Any, Protocol

from app.core.errors import ApplicationError
from app.core.metrics import metrics
from app.core.tracing import trace

LEASE_SECONDS = 60
MAX_ATTEMPTS = 4
MAINTENANCE_SECONDS = 60


@dataclass(frozen=True)
class Job:
    key: str
    kind: str
    payload: dict[str, Any]
    attempts: int
    owner: str
    request_id: str | None = None  # The request that asked for this work.


class JobQueue(Protocol):
    async def enqueue(self, kind: str, key: str, payload: dict[str, Any]) -> None: ...
    async def claim(self, kinds: list[str], lease_seconds: int) -> Job | None: ...
    async def extend(self, job: Job, lease_seconds: int) -> bool: ...
    async def complete(self, job: Job) -> None: ...
    async def retry(self, job: Job, delay_seconds: float, error: str) -> None: ...
    async def release(self, job: Job) -> None: ...
    async def fail(self, job: Job, error: str) -> None: ...


@dataclass(frozen=True)
class JobHandler:
    """`run` must be idempotent; `failed` records the outcome when retries are exhausted."""

    run: Callable[[dict[str, Any]], Awaitable[None]]
    failed: Callable[[dict[str, Any], str], Awaitable[None]]


def error_code(exc: Exception) -> str:
    return exc.code if isinstance(exc, ApplicationError) else type(exc).__name__


class JobWorker:
    def __init__(
        self,
        queue: JobQueue,
        handlers: dict[str, JobHandler],
        maintenance: Callable[[], Awaitable[None]] | None = None,
        concurrency: int = 1,
        poll_seconds: float = 1.0,
    ) -> None:
        self.queue = queue
        self.handlers = handlers
        self.maintenance = maintenance
        self.concurrency = concurrency
        self.poll_seconds = poll_seconds
        self.logger = logging.getLogger("careerpilot.jobs")
        self._tasks: list[asyncio.Task[None]] = []

    def start(self) -> None:
        self._tasks = [asyncio.create_task(self._work()) for _ in range(self.concurrency)]
        if self.maintenance is not None:
            self._tasks.append(asyncio.create_task(self._maintain(self.maintenance)))

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []

    async def _work(self) -> None:
        delay = self.poll_seconds
        while True:
            try:
                worked = await self.run_once()
                delay = self.poll_seconds
            except Exception as exc:
                worked = False
                delay = min(delay * 2, 30)
                self.logger.warning("job_loop_failed", extra={"category": error_code(exc)})
            if not worked:
                await asyncio.sleep(delay)

    async def _maintain(self, action: Callable[[], Awaitable[None]]) -> None:
        while True:
            try:
                await action()
            except Exception as exc:
                self.logger.warning("maintenance_failed", extra={"category": error_code(exc)})
            await asyncio.sleep(MAINTENANCE_SECONDS)

    async def _keep_lease(self, job: Job, work: asyncio.Task[None]) -> None:
        while True:
            await asyncio.sleep(LEASE_SECONDS / 3)
            try:
                owned = await self.queue.extend(job, LEASE_SECONDS)
            except ApplicationError:
                continue  # The lease outlives a short database interruption.
            if not owned:
                work.cancel()
                return

    async def run_once(self) -> bool:
        job = await self.queue.claim(list(self.handlers), LEASE_SECONDS)
        if job is None:
            return False
        with trace(job.request_id) as timings:
            start = perf_counter()
            outcome = "released"
            try:
                outcome = await self._run(job)
            finally:
                duration = perf_counter() - start
                metrics.count("careerpilot_jobs_total", kind=job.kind, outcome=outcome)
                metrics.observe("careerpilot_job_seconds", duration, kind=job.kind)
                self.logger.info(
                    "job_finished",
                    extra={
                        "operation": job.kind,
                        "outcome": outcome,
                        "duration_ms": round(duration * 1000, 2),
                        "waited_ms": timings.milliseconds(),
                    },
                )
        return True

    async def _run(self, job: Job) -> str:
        handler = self.handlers[job.kind]
        if job.attempts > MAX_ATTEMPTS:  # The process died repeatedly while running this job.
            await self._give_up(job, handler, "ATTEMPTS_EXHAUSTED")
            return "failed"

        async def execute() -> None:
            await handler.run(job.payload)

        work = asyncio.create_task(execute())
        lease = asyncio.create_task(self._keep_lease(job, work))
        try:
            await asyncio.wait({work})
            if work.cancelled():
                return "lease_lost"
            failure = work.exception()
            if failure is None:
                await self.queue.complete(job)
                return "completed"
            if not isinstance(failure, Exception):
                raise failure
            if job.attempts >= MAX_ATTEMPTS:
                await self._give_up(job, handler, error_code(failure))
                return "failed"
            await self.queue.retry(job, 2.0**job.attempts, error_code(failure))
            return "retried"
        except asyncio.CancelledError:
            work.cancel()
            with suppress(Exception):
                await self.queue.release(job)  # Another replica can continue immediately.
            raise
        finally:
            lease.cancel()

    async def _give_up(self, job: Job, handler: JobHandler, error: str) -> None:
        await handler.failed(job.payload, error)
        await self.queue.fail(job, error)
        self.logger.error("job_failed", extra={"operation": job.kind, "category": error})
