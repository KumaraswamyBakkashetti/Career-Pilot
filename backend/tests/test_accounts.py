"""Password changes and resets, without a database or a mail server."""

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.modules.student import mail
from app.modules.student.accounts import AccountService
from app.modules.student.auth import AuthService
from app.modules.student.mail import FileMailer, SmtpMailer, create_mailer
from tests.test_reliability import Accounts

EMAIL = "person@example.com"
STUDENT = "student_" + "a" * 32


class ResetAccounts(Accounts):
    def __init__(self) -> None:
        super().__init__()
        self.resets: dict[str, tuple[str, datetime]] = {}

    async def save_reset(self, token_hash: str, student_id: str, expires_at: datetime) -> None:
        self.resets[token_hash] = (student_id, expires_at)

    async def consume_reset(self, token_hash: str) -> str | None:
        found = self.resets.pop(token_hash, None)
        return found[0] if found and found[1] > datetime.now(UTC) else None


class Queue:
    def __init__(self) -> None:
        self.payloads: list[dict[str, Any]] = []

    async def enqueue(self, _kind: str, _key: str, payload: dict[str, Any]) -> None:
        self.payloads.append(payload)


class Outbox:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    async def send(self, to: str, subject: str, body: str) -> None:
        self.sent.append((to, body))


class Setup:
    def __init__(self, mailer: bool = True, **overrides: Any) -> None:
        settings = Settings(_env_file=None, jwt_secret=SecretStr("x" * 32), **overrides)
        self.accounts, self.queue, self.outbox = ResetAccounts(), Queue(), Outbox()
        self.auth = AuthService(settings, cast(Any, self.accounts))
        self.service = AccountService(
            settings,
            cast(Any, self.accounts),
            self.auth,
            cast(Any, self.queue),
            self.outbox if mailer else None,
        )

    async def with_account(self) -> "Setup":
        self.accounts.accounts[EMAIL] = {
            "student_id": STUDENT,
            "password_hash": await self.auth.hash_password("old-password"),
        }
        return self

    async def matches(self, password: str) -> bool:
        stored = str(self.accounts.accounts[EMAIL]["password_hash"])
        return await self.auth.verify_password(password, stored)

    async def link_token(self) -> str:
        await self.service.request_reset(EMAIL, "home")
        await self.service.send_reset(self.queue.payloads[-1])
        found = re.search(r"#reset=(\S+)", self.outbox.sent[-1][1])
        assert found
        return found[1]


async def test_changing_the_password_ends_other_sessions() -> None:
    setup = await Setup().with_account()
    other_device = setup.auth.token(STUDENT).access_token
    issued = await setup.service.change_password(STUDENT, "old-password", "a-brand-new-password")
    assert await setup.matches("a-brand-new-password")
    with pytest.raises(ApplicationError, match="AUTHENTICATION_REQUIRED"):
        await setup.auth.identity(other_device)
    assert (await setup.auth.identity(issued.access_token)).student_id == STUDENT


async def test_a_stolen_session_cannot_guess_the_current_password() -> None:
    setup = await Setup(login_max_attempts=2).with_account()
    for expected in ("INVALID_CREDENTIALS", "INVALID_CREDENTIALS", "RATE_LIMITED"):
        with pytest.raises(ApplicationError, match=expected):
            await setup.service.change_password(STUDENT, "wrong", "a-brand-new-password")
    assert await setup.matches("old-password")


async def test_reset_link_works_once_and_its_token_is_never_stored() -> None:
    setup = await Setup().with_account()
    session = setup.auth.token(STUDENT).access_token
    token = await setup.link_token()
    assert token not in str(setup.accounts.resets) and token not in str(setup.queue.payloads)
    issued = await setup.service.reset_password(token, "a-brand-new-password", "home")
    assert await setup.matches("a-brand-new-password")
    assert (await setup.auth.identity(issued.access_token)).student_id == STUDENT
    with pytest.raises(ApplicationError, match="AUTHENTICATION_REQUIRED"):
        await setup.auth.identity(session)
    with pytest.raises(ApplicationError, match="RESET_LINK_INVALID"):
        await setup.service.reset_password(token, "another-new-password", "home")


async def test_unknown_addresses_get_the_same_answer_but_no_email() -> None:
    setup = await Setup().with_account()
    await setup.service.request_reset("stranger@example.com", "home")
    assert len(setup.queue.payloads) == 1
    await setup.service.send_reset(setup.queue.payloads[0])
    assert setup.outbox.sent == [] and setup.accounts.resets == {}


async def test_reset_emails_are_limited_per_address() -> None:
    setup = await Setup().with_account()
    for _ in range(3):
        await setup.service.request_reset(EMAIL, "home")
    with pytest.raises(ApplicationError, match="RATE_LIMITED"):
        await setup.service.request_reset(EMAIL, "elsewhere")


async def test_reset_is_refused_when_the_server_cannot_send_email() -> None:
    setup = await Setup(mailer=False).with_account()
    with pytest.raises(ApplicationError, match="MAIL_NOT_CONFIGURED"):
        await setup.service.request_reset(EMAIL, "home")


async def test_development_mail_is_written_to_a_folder(tmp_path: Path) -> None:
    mailer = create_mailer(Settings(_env_file=None, app_env="test", mail_folder=tmp_path / "mail"))
    assert isinstance(mailer, FileMailer)
    await mailer.send(EMAIL, "Hello", "A message")
    [message] = (tmp_path / "mail").glob("*.eml")
    assert EMAIL in message.read_text() and "A message" in message.read_text()


async def test_smtp_uses_tls_before_signing_in(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    class Server:
        def __init__(self, host: str, port: int, timeout: int) -> None:
            calls.append(f"{host}:{port}")

        def __enter__(self) -> "Server":
            return self

        def __exit__(self, *_: object) -> None:
            calls.append("closed")

        def starttls(self, context: object) -> None:
            calls.append("tls")

        def login(self, user: str, password: str) -> None:
            calls.append(f"login {user}")

        def send_message(self, message: Any) -> None:
            calls.append(message["To"])

    monkeypatch.setattr(mail.smtplib, "SMTP", Server)
    settings = Settings(
        _env_file=None, mail_host="smtp.example", mail_username="u", mail_password=SecretStr("p")
    )
    mailer = create_mailer(settings)
    assert isinstance(mailer, SmtpMailer)
    await mailer.send(EMAIL, "Hello", "A message")
    assert calls == ["smtp.example:587", "tls", "login u", EMAIL, "closed"]


async def test_smtp_failures_are_retryable_and_hide_details(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse(*_: object, **__: object) -> None:
        raise ConnectionRefusedError(EMAIL)

    monkeypatch.setattr(mail.smtplib, "SMTP", refuse)
    with pytest.raises(ApplicationError) as raised:
        await SmtpMailer(Settings(_env_file=None, mail_host="smtp.example")).send(EMAIL, "s", "b")
    assert raised.value.code == "DEPENDENCY_UNAVAILABLE" and EMAIL not in str(raised.value)


def test_public_url_cannot_carry_credentials() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, public_url="https://user:secret@example.com")
