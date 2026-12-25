import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import jwt
from pwdlib import PasswordHash

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.modules.student.models import StudentIdentity, TokenResponse
from app.modules.student.repository import StudentRepository
from app.modules.student.security import MemorySecurityStore, SecurityStore

ALGORITHM = "HS256"
ISSUER = "careerpilot"
AUDIENCE = "careerpilot-api"
MAX_PARALLEL_HASHES = 4  # Argon2 is memory-hard by design; bound its total memory use.


@dataclass(frozen=True)
class Session:
    """One sign-in. Renewed tokens share its id, so signing out ends all of them."""

    student_id: str
    session_id: str
    version: int
    started_at: datetime
    expires_at: datetime


class AuthService:
    def __init__(
        self,
        settings: Settings,
        repository: StudentRepository,
        store: SecurityStore | None = None,
    ) -> None:
        self.settings = settings
        self.repository = repository
        self.store = store if store is not None else MemorySecurityStore()
        self.passwords = PasswordHash.recommended()
        self._hashing = asyncio.Semaphore(MAX_PARALLEL_HASHES)
        self._decoy_hash: str | None = None

    def available_secret(self) -> str:
        secret = self.settings.jwt_secret.get_secret_value()
        if len(secret) < 32:
            raise ApplicationError("AUTH_NOT_CONFIGURED")
        return secret

    async def hash_password(self, password: str) -> str:
        async with self._hashing:
            return await asyncio.to_thread(self.passwords.hash, password)

    async def verify_password(self, password: str, password_hash: str | None) -> bool:
        """Unknown accounts still cost one hash check, so timing does not reveal them."""
        if password_hash is None:
            if self._decoy_hash is None:
                self._decoy_hash = await self.hash_password(uuid4().hex)
            password_hash, known = self._decoy_hash, False
        else:
            known = True
        async with self._hashing:
            valid = await asyncio.to_thread(self.passwords.verify, password, password_hash)
        return valid and known

    def token(
        self,
        student_id: str,
        version: int = 0,
        session_id: str | None = None,
        started_at: datetime | None = None,
    ) -> TokenResponse:
        now = datetime.now(UTC)
        started = started_at or now
        expires = min(
            now + timedelta(minutes=self.settings.jwt_ttl_minutes),
            started + timedelta(hours=self.settings.session_max_hours),
        )
        encoded = jwt.encode(
            {
                "sub": student_id,
                "iss": ISSUER,
                "aud": AUDIENCE,
                "iat": now,
                "exp": expires,
                "jti": session_id or uuid4().hex,
                "ver": version,
                "auth_time": int(started.timestamp()),
            },
            self.available_secret(),
            algorithm=ALGORITHM,
        )
        return TokenResponse(
            access_token=encoded, expires_in=max(1, int((expires - now).total_seconds()))
        )

    def _claims(self, token: str) -> dict[str, Any]:
        try:
            claims: dict[str, Any] = jwt.decode(
                token,
                self.available_secret(),
                algorithms=[ALGORITHM],
                audience=AUDIENCE,
                issuer=ISSUER,
                options={"require": ["sub", "exp", "iat", "jti"]},
            )
            return claims
        except jwt.PyJWTError as exc:
            raise ApplicationError("AUTHENTICATION_REQUIRED") from exc

    async def session(self, token: str) -> Session:
        claims = self._claims(token)
        try:
            student = StudentIdentity(student_id=claims["sub"])
            # Tokens issued before renewal existed have neither of the optional claims.
            session = Session(
                student.student_id,
                str(claims["jti"]),
                int(claims.get("ver", 0)),
                datetime.fromtimestamp(int(claims.get("auth_time", claims["iat"])), UTC),
                datetime.fromtimestamp(int(claims["exp"]), UTC),
            )
        except (ValueError, TypeError) as exc:
            raise ApplicationError("AUTHENTICATION_REQUIRED") from exc
        revoked, version = await asyncio.gather(
            self.store.is_revoked(session.session_id),
            self.repository.session_version(session.student_id),
        )
        # A password change raises the version, which ends every earlier sign-in.
        if revoked or version != session.version:
            raise ApplicationError("AUTHENTICATION_REQUIRED")
        return session

    async def identity(self, token: str) -> StudentIdentity:
        return StudentIdentity(student_id=(await self.session(token)).student_id)

    def renew(self, session: Session) -> TokenResponse | None:
        """Extend a session in its second half, up to the maximum age of the sign-in."""
        now = datetime.now(UTC)
        ttl = timedelta(minutes=self.settings.jwt_ttl_minutes)
        limit = session.started_at + timedelta(hours=self.settings.session_max_hours)
        if session.expires_at - now > ttl / 2 or session.expires_at >= limit:
            return None
        return self.token(
            session.student_id, session.version, session.session_id, session.started_at
        )

    async def revoke(self, token: str) -> None:
        try:
            claims = self._claims(token)
        except ApplicationError:
            return  # An invalid or expired token is already unusable.
        # A renewed copy can outlive this token, by at most one full lifetime.
        until = datetime.now(UTC) + timedelta(minutes=self.settings.jwt_ttl_minutes + 1)
        await self.store.revoke(str(claims["jti"]), until)
