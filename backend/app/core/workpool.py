"""Bounded execution for slow blocking work, isolated from the shared request thread pool."""

import asyncio
import contextvars
import threading
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any

from app.core.errors import ApplicationError


class BoundedPool:
    """Run at most `workers` calls at once, queue a few more, and reject the rest quickly."""

    def __init__(self, name: str, workers: int, waiting: int) -> None:
        self._executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix=name)
        self._limit = workers + waiting
        self._active = 0
        self._lock = threading.Lock()

    def _finished(self, _future: Future[Any]) -> None:
        with self._lock:
            self._active -= 1

    async def run[T](self, function: Callable[..., T], *args: Any) -> T:
        with self._lock:
            if self._active >= self._limit:
                raise ApplicationError("INTERVIEW_BUSY", retry_after=5)
            self._active += 1
        try:
            # The copied context keeps the request ID and timings inside the thread.
            future = self._executor.submit(contextvars.copy_context().run, function, *args)
        except RuntimeError as exc:
            self._finished(Future())
            raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
        # Capacity is released when the thread really ends, even if the caller disconnects.
        future.add_done_callback(self._finished)
        return await asyncio.wrap_future(future)

    def close(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
