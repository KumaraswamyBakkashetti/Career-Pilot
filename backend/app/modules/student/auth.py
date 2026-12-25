import asyncio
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

    def token(self, student_id: str) -> TokenResponse:
        now = datetime.now(UTC)
        ttl = timedelta(minutes=self.settings.jwt_ttl_minutes)
        encoded = jwt.encode(
            {
                "sub": student_id,
                "iss": ISSUER,
                "aud": AUDIENCE,
                "iat": now,
                "exp": now + ttl,
                "jti": uuid4().hex,
            },
            self.available_secret(),
            algorithm=ALGORITHM,
        )
        return TokenResponse(access_token=encoded, expires_in=int(ttl.total_seconds()))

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

    async def identity(self, token: str) -> StudentIdentity:
        claims = self._claims(token)
        try:
            student = StudentIdentity(student_id=claims["sub"])
        except ValueError as exc:
            raise ApplicationError("AUTHENTICATION_REQUIRED") from exc
        if await self.store.is_revoked(str(claims["jti"])):
            raise ApplicationError("AUTHENTICATION_REQUIRED")
        return student

    async def revoke(self, token: str) -> None:
        try:
            claims = self._claims(token)
        except ApplicationError:
            return  # An invalid or expired token is already unusable.
        await self.store.revoke(str(claims["jti"]), datetime.fromtimestamp(claims["exp"], UTC))
