"""Attempt limits and token revocation."""

import hashlib
from datetime import UTC, datetime, timedelta
from typing import Protocol

from app.core.errors import ApplicationError
from app.core.metrics import metrics


class SecurityStore(Protocol):
    async def hit(self, key: str, expires_at: datetime) -> int: ...
    async def forget(self, key: str) -> None: ...
    async def revoke(self, token_id: str, expires_at: datetime) -> None: ...
    async def is_revoked(self, token_id: str) -> bool: ...


class MemorySecurityStore:
    """Single-process store for tests and isolated services."""

    def __init__(self) -> None:
        self.hits: dict[str, tuple[int, datetime]] = {}
        self.revoked: dict[str, datetime] = {}

    async def hit(self, key: str, expires_at: datetime) -> int:
        now = datetime.now(UTC)
        self.hits = {name: value for name, value in self.hits.items() if value[1] > now}
        count = self.hits.get(key, (0, expires_at))[0] + 1
        self.hits[key] = (count, expires_at)
        return count

    async def forget(self, key: str) -> None:
        self.hits.pop(key, None)

    async def revoke(self, token_id: str, expires_at: datetime) -> None:
        self.revoked[token_id] = expires_at

    async def is_revoked(self, token_id: str) -> bool:
        return token_id in self.revoked


class AttemptLimiter:
    """Fixed windows, counted before the password check so parallel guesses cannot slip past."""

    def __init__(self, store: SecurityStore, window_minutes: int) -> None:
        self.store = store
        self.window = window_minutes * 60

    def _key(self, scope: str, subject: str) -> tuple[str, datetime]:
        now = int(datetime.now(UTC).timestamp())
        start = now - now % self.window
        # Emails and addresses are hashed so the counters do not become a list of people.
        digest = hashlib.sha256(subject.encode()).hexdigest()
        return f"{scope}:{digest}:{start}", datetime.fromtimestamp(start + self.window, UTC)

    async def check(self, scope: str, subject: str, maximum: int) -> None:
        key, expires_at = self._key(scope, subject)
        if await self.store.hit(key, expires_at) > maximum:
            metrics.count("careerpilot_rate_limited_total", scope=scope)
            remaining = (expires_at - datetime.now(UTC)) / timedelta(seconds=1)
            raise ApplicationError("RATE_LIMITED", retry_after=max(1, int(remaining)))

    async def reset(self, scope: str, subject: str) -> None:
        await self.store.forget(self._key(scope, subject)[0])
