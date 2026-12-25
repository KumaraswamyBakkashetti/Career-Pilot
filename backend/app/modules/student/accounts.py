"""Password changes, and password resets by email."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from app.application.jobs import JobQueue
from app.core.config import Settings
from app.core.errors import ApplicationError
from app.modules.student.auth import AuthService
from app.modules.student.mail import Mailer
from app.modules.student.models import TokenResponse
from app.modules.student.repository import StudentRepository
from app.modules.student.security import AttemptLimiter

RESET_JOB = "password_reset"
MAX_RESETS_PER_EMAIL = 3


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class AccountService:
    def __init__(
        self,
        settings: Settings,
        repository: StudentRepository,
        auth: AuthService,
        queue: JobQueue,
        mailer: Mailer | None,
    ) -> None:
        self.settings = settings
        self.repository = repository
        self.auth = auth
        self.queue = queue
        self.mailer = mailer

    def _limiter(self) -> AttemptLimiter:
        return AttemptLimiter(self.auth.store, self.settings.login_window_minutes)

    async def change_password(self, student_id: str, current: str, new: str) -> TokenResponse:
        limiter = self._limiter()
        await limiter.check("password_change", student_id, self.settings.login_max_attempts)
        account = await self.repository.account_by_id(student_id)
        known = str(account["password_hash"]) if account else None
        if not await self.auth.verify_password(current, known):
            raise ApplicationError("INVALID_CREDENTIALS")
        issued = await self._replace(student_id, new)
        await limiter.reset("password_change", student_id)
        return issued

    async def request_reset(self, email: str, address: str) -> None:
        """Do the same work for unknown addresses, so the reply does not reveal accounts."""
        if self.mailer is None:
            raise ApplicationError("MAIL_NOT_CONFIGURED")
        limiter = self._limiter()
        await limiter.check("reset_address", address, self.settings.login_max_attempts_per_address)
        await limiter.check("reset_email", email, MAX_RESETS_PER_EMAIL)
        await self.queue.enqueue(RESET_JOB, f"{RESET_JOB}:{uuid4().hex}", {"email": email})

    async def send_reset(self, payload: dict[str, Any]) -> None:
        account = await self.repository.account_by_email(payload["email"])
        if account is None or self.mailer is None:
            return
        # The token is created here and only its hash is stored, never the job's payload.
        token = secrets.token_urlsafe(32)
        minutes = self.settings.password_reset_minutes
        await self.repository.save_reset(
            _digest(token),
            str(account["student_id"]),
            datetime.now(UTC) + timedelta(minutes=minutes),
        )
        # The part after # is never sent to a server, so it stays out of access logs.
        link = f"{self.settings.public_url}/#reset={token}"
        await self.mailer.send(
            payload["email"],
            "Reset your CareerPilot password",
            "Someone asked to reset the password for this CareerPilot account.\n\n"
            f"To choose a new password, open this link within {minutes} minutes:\n{link}\n\n"
            "If this was not you, ignore this email. Your password has not changed.\n",
        )

    async def reset_failed(self, payload: dict[str, Any], error: str) -> None:
        """The worker logs the failure; the person can ask for another email."""

    async def reset_password(self, token: str, new: str, address: str) -> TokenResponse:
        await self._limiter().check(
            "reset_use", address, self.settings.login_max_attempts_per_address
        )
        student_id = await self.repository.consume_reset(_digest(token))
        if student_id is None:
            raise ApplicationError("RESET_LINK_INVALID")
        return await self._replace(student_id, new)

    async def _replace(self, student_id: str, password: str) -> TokenResponse:
        version = await self.repository.set_password(
            student_id, await self.auth.hash_password(password)
        )
        if version is None:
            raise ApplicationError("AUTHENTICATION_REQUIRED")
        return self.auth.token(student_id, version)
