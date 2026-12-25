"""Small Prometheus text exporter. Labels are bounded and never contain private identifiers."""

import threading
from collections import defaultdict

BUCKETS = (0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 30.0, 120.0)
Labels = tuple[tuple[str, str], ...]


def _render(labels: Labels) -> str:
    escaped = (
        (key, value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n"))
        for key, value in labels
    )
    body = ",".join(f'{key}="{value}"' for key, value in escaped)
    return f"{{{body}}}" if body else ""


class Metrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counters: dict[str, dict[Labels, int]] = defaultdict(lambda: defaultdict(int))
        self._histograms: dict[str, dict[Labels, list[float]]] = defaultdict(dict)

    def count(self, name: str, **labels: str) -> None:
        with self._lock:
            self._counters[name][tuple(sorted(labels.items()))] += 1

    def observe(self, name: str, seconds: float, **labels: str) -> None:
        key = tuple(sorted(labels.items()))
        with self._lock:
            # One slot per bucket, then the total count and the sum.
            values = self._histograms[name].setdefault(key, [0.0] * (len(BUCKETS) + 2))
            for index, bound in enumerate(BUCKETS):
                if seconds <= bound:
                    values[index] += 1
            values[-2] += 1
            values[-1] += seconds

    def render(self) -> str:
        lines: list[str] = []
        with self._lock:
            for name, series in sorted(self._counters.items()):
                lines.append(f"# TYPE {name} counter")
                lines.extend(f"{name}{_render(key)} {value}" for key, value in series.items())
            for name, histograms in sorted(self._histograms.items()):
                lines.append(f"# TYPE {name} histogram")
                for key, values in histograms.items():
                    for bound, value in zip(BUCKETS, values, strict=False):
                        bucket = _render((*key, ("le", str(bound))))
                        lines.append(f"{name}_bucket{bucket} {int(value)}")
                    infinite = _render((*key, ("le", "+Inf")))
                    lines.append(f"{name}_bucket{infinite} {int(values[-2])}")
                    lines.append(f"{name}_sum{_render(key)} {values[-1]:.6f}")
                    lines.append(f"{name}_count{_render(key)} {int(values[-2])}")
        return "\n".join(lines) + "\n"


metrics = Metrics()
