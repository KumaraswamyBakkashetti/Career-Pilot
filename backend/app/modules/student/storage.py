import asyncio
import os
from pathlib import Path
from typing import Protocol


class ResumeStorage(Protocol):
    async def initialize(self) -> None: ...
    async def save(self, key: str, content: bytes) -> None: ...
    async def read(self, key: str) -> bytes: ...
    async def delete(self, key: str) -> None: ...


class LocalResumeStorage:
    """Private files on one machine. Use the shared backend when running several replicas."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    async def initialize(self) -> None:
        def prepare() -> None:
            self.root.mkdir(parents=True, exist_ok=True)
            if os.name != "nt":
                self.root.chmod(0o700)

        await asyncio.to_thread(prepare)

    def path(self, key: str) -> Path:
        if not key or any(
            character not in "abcdefghijklmnopqrstuvwxyz0123456789_." for character in key
        ):
            raise ValueError("Invalid storage key")
        value = (self.root / key).resolve()
        if not value.is_relative_to(self.root):
            raise ValueError("Storage path escaped private root")
        return value

    async def save(self, key: str, content: bytes) -> None:
        def write() -> None:
            descriptor = os.open(self.path(key), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "wb") as stream:
                stream.write(content)

        await asyncio.to_thread(write)

    async def read(self, key: str) -> bytes:
        return await asyncio.to_thread(lambda: self.path(key).read_bytes())

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(lambda: self.path(key).unlink(missing_ok=True))

    async def exists(self, key: str) -> bool:
        return await asyncio.to_thread(lambda: self.path(key).is_file())
