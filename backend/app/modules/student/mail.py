"""Outgoing email. Without an SMTP server, development writes messages to files."""

import asyncio
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path
from typing import Protocol
from uuid import uuid4

from app.core.config import Settings
from app.core.errors import ApplicationError

TIMEOUT_SECONDS = 20


class Mailer(Protocol):
    async def send(self, to: str, subject: str, body: str) -> None: ...


def _message(sender: str, to: str, subject: str, body: str) -> EmailMessage:
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, to, subject
    message.set_content(body)
    return message


class FileMailer:
    def __init__(self, folder: Path, sender: str) -> None:
        self.folder = folder
        self.sender = sender

    async def send(self, to: str, subject: str, body: str) -> None:
        content = _message(self.sender, to, subject, body).as_bytes()

        def write() -> None:
            self.folder.mkdir(parents=True, exist_ok=True)
            (self.folder / f"{uuid4().hex}.eml").write_bytes(content)

        await asyncio.to_thread(write)


class SmtpMailer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    async def send(self, to: str, subject: str, body: str) -> None:
        await asyncio.to_thread(self._send, _message(self.settings.mail_from, to, subject, body))

    def _send(self, message: EmailMessage) -> None:
        config = self.settings
        try:
            with smtplib.SMTP(config.mail_host, config.mail_port, timeout=TIMEOUT_SECONDS) as smtp:
                if config.mail_starttls:
                    smtp.starttls(context=ssl.create_default_context())
                if config.mail_username:
                    smtp.login(config.mail_username, config.mail_password.get_secret_value())
                smtp.send_message(message)
        except (OSError, smtplib.SMTPException) as exc:
            raise ApplicationError() from exc  # The job is retried; details may name a person.


def create_mailer(settings: Settings) -> Mailer | None:
    if settings.mail_host:
        return SmtpMailer(settings)
    if settings.app_env == "production":
        return None
    return FileMailer(settings.mail_folder, settings.mail_from)
