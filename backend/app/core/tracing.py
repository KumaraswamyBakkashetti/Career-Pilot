"""Where a request or job spent its time, under one ID that follows the work into the background."""

import threading
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from time import perf_counter

from app.core.logging import request_id_context
from app.core.metrics import metrics


class Timings:
    """Total time spent waiting for each dependency. Parallel calls each count in full."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._seconds: dict[str, float] = defaultdict(float)

    def add(self, dependency: str, seconds: float) -> None:
        with self._lock:
            self._seconds[dependency] += seconds

    def milliseconds(self) -> dict[str, float]:
        with self._lock:
            return {name: round(value * 1000, 2) for name, value in self._seconds.items()}


_timings: ContextVar[Timings | None] = ContextVar("timings", default=None)


@contextmanager
def trace(request_id: str | None) -> Iterator[Timings]:
    """Give everything inside, including pool threads, this ID and one place to add timings."""
    timings = Timings()
    id_token = request_id_context.set(request_id)
    timings_token = _timings.set(timings)
    try:
        yield timings
    finally:
        _timings.reset(timings_token)
        request_id_context.reset(id_token)


def record(dependency: str, seconds: float, outcome: str = "ok") -> None:
    metrics.observe(
        "careerpilot_dependency_seconds", seconds, dependency=dependency, outcome=outcome
    )
    current = _timings.get()
    if current is not None:
        current.add(dependency, seconds)


@contextmanager
def timed(dependency: str) -> Iterator[None]:
    start = perf_counter()
    outcome = "error"
    try:
        yield
        outcome = "ok"
    finally:
        record(dependency, perf_counter() - start, outcome)
