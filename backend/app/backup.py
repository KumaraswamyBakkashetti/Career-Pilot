"""Back up and restore all student data: `python -m app.backup create|verify|restore`.

The career graph is not included, because the knowledge CLI rebuilds it from the repository.
"""

import argparse
import asyncio
import hashlib
import json
import os
import sys
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import IO, Any, cast
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from bson import decode_file_iter
from bson.codec_options import CodecOptions
from bson.raw_bson import RawBSONDocument
from pymongo import AsyncMongoClient, MongoClient
from pymongo.collection import Collection

from app.core.config import Settings
from app.infrastructure.migrations import migrate
from app.modules.student.storage import LocalResumeStorage

FORMAT = 1
MANIFEST = "manifest.json"
# Migration records are left out on purpose: a restored database must build its own indexes.
SKIPPED = {"schema_migrations", "rate_limits"}
BATCH = 200
CHUNK = 1 << 20
RAW = CodecOptions(document_class=RawBSONDocument)


class BackupError(Exception):
    """A problem that is safe to show: it never contains student data or credentials."""


class _Hashed:
    """Write to a stream while hashing, so large collections never have to fit in memory."""

    def __init__(self, stream: IO[bytes]) -> None:
        self.stream = stream
        self.digest = hashlib.sha256()

    def write(self, data: bytes) -> None:
        self.stream.write(data)
        self.digest.update(data)


def _copy_order(name: str) -> tuple[bool, bool, str]:
    # Files are written before the record that points to them, so copy the pointer first.
    # Anything uploaded during the backup is then an unused file, never a missing one.
    return name.startswith("resume_files"), name.endswith(".chunks"), name


def create(settings: Settings, folder: Path, keep: int = 0) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    now = datetime.now(UTC)
    target = folder / f"careerpilot-{now:%Y%m%dT%H%M%S%fZ}.zip"
    partial = target.with_suffix(".partial")
    collections: dict[str, dict[str, Any]] = {}
    files: dict[str, str] = {}
    try:
        descriptor = os.open(partial, os.O_RDWR | os.O_CREAT | os.O_EXCL, 0o600)
        with (
            os.fdopen(descriptor, "w+b") as stream,
            ZipFile(stream, "w", ZIP_DEFLATED) as archive,
            MongoClient[dict[str, Any]](settings.mongodb_uri.get_secret_value()) as client,
        ):
            database = client[settings.mongodb_database]
            names = database.list_collection_names(filter={"type": "collection"})
            for name in sorted(names, key=_copy_order):
                if name in SKIPPED or name.startswith("system."):
                    continue
                count = 0
                with archive.open(f"collections/{name}.bson", "w", force_zip64=True) as entry:
                    output = _Hashed(entry)
                    source = database.get_collection(name, RAW)
                    documents = cast(Collection[RawBSONDocument], source)
                    for document in documents.find():
                        output.write(bytes(document.raw))
                        count += 1
                collections[name] = {"count": count, "sha256": output.digest.hexdigest()}
            root = settings.resume_storage_root
            if settings.resume_storage_backend == "local" and root.is_dir():
                for path in sorted(item for item in root.iterdir() if item.is_file()):
                    try:
                        content = path.read_bytes()
                    except FileNotFoundError:
                        continue  # Deleted by its owner during the backup.
                    archive.writestr(f"resumes/{path.name}", content)
                    files[path.name] = hashlib.sha256(content).hexdigest()
            manifest = {
                "format": FORMAT,
                "created_at": now.isoformat(),
                "resume_storage": settings.resume_storage_backend,
                "collections": collections,
                "resumes": files,
            }
            archive.writestr(MANIFEST, json.dumps(manifest, indent=2))
        verify(partial)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)
    if keep:
        for old in sorted(folder.glob("careerpilot-*.zip"))[:-keep]:
            old.unlink()
    return target


def verify(path: Path) -> dict[str, Any]:
    """Read every byte and compare it with the manifest before anything trusts the archive."""
    try:
        with ZipFile(path) as archive:
            manifest: dict[str, Any] = json.loads(archive.read(MANIFEST))
            if manifest["format"] != FORMAT:
                raise BackupError("This backup was made by an incompatible version")
            expected = {
                f"collections/{name}.bson": item["sha256"]
                for name, item in manifest["collections"].items()
            } | {f"resumes/{name}": digest for name, digest in manifest["resumes"].items()}
            if set(archive.namelist()) != {*expected, MANIFEST}:
                raise BackupError("The backup does not contain the files it lists")
            for name, digest in expected.items():
                actual = hashlib.sha256()
                with archive.open(name) as entry:
                    while chunk := entry.read(CHUNK):
                        actual.update(chunk)
                if actual.hexdigest() != digest:
                    raise BackupError("The backup is damaged")
            return manifest
    except (BadZipFile, KeyError, TypeError, ValueError, AttributeError) as exc:
        raise BackupError("The file is not a readable backup") from exc


def _batches(documents: Iterator[RawBSONDocument]) -> Iterator[list[RawBSONDocument]]:
    batch: list[RawBSONDocument] = []
    for document in documents:
        batch.append(document)
        if len(batch) == BATCH:
            yield batch
            batch = []
    if batch:
        yield batch


def restore(settings: Settings, path: Path) -> dict[str, Any]:
    """Fill an empty database. Nothing is written unless the archive and the target are sound."""
    manifest = verify(path)
    if manifest["resume_storage"] != settings.resume_storage_backend:
        raise BackupError("Set CP_RESUME_STORAGE_BACKEND to the value used for this backup")
    storage = LocalResumeStorage(settings.resume_storage_root)
    asyncio.run(storage.initialize())
    if any(storage.path(key).exists() for key in manifest["resumes"]):
        raise BackupError("Restore into an empty resume folder")
    uri = settings.mongodb_uri.get_secret_value()
    with MongoClient[dict[str, Any]](uri) as client, ZipFile(path) as archive:
        database = client[settings.mongodb_database]
        if any(
            name not in SKIPPED and database[name].find_one() is not None
            for name in database.list_collection_names(filter={"type": "collection"})
        ):
            raise BackupError("Restore into an empty database, then switch the application to it")
        for name, expected in manifest["collections"].items():
            collection = database.get_collection(name, RAW)
            with archive.open(f"collections/{name}.bson") as entry:
                for batch in _batches(decode_file_iter(entry, RAW)):
                    collection.insert_many(batch)
            if collection.count_documents({}) != expected["count"]:
                raise BackupError("The restored data is incomplete; drop this database and retry")
        for key in manifest["resumes"]:
            asyncio.run(storage.save(key, archive.read(f"resumes/{key}")))
        # Older data may need steps that this empty database had already recorded as done.
        database.schema_migrations.delete_many({})
    asyncio.run(_migrate(settings))
    return manifest


async def _migrate(settings: Settings) -> None:
    client: AsyncMongoClient[dict[str, Any]] = AsyncMongoClient(
        settings.mongodb_uri.get_secret_value()
    )
    async with client:
        await migrate(client[settings.mongodb_database])


def _summary(manifest: dict[str, Any]) -> dict[str, Any]:
    return {
        "created_at": manifest["created_at"],
        "collections": {name: item["count"] for name, item in manifest["collections"].items()},
        "resume_files": len(manifest["resumes"]),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    making = commands.add_parser("create", help="Write a new backup into a private folder")
    making.add_argument("folder", type=Path)
    making.add_argument("--keep", type=int, default=0, help="Delete all but the newest N backups")
    for name, text in (
        ("verify", "Check that a backup is complete and undamaged"),
        ("restore", "Fill an empty database and resume folder"),
    ):
        commands.add_parser(name, help=text).add_argument("file", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "create":
            if args.keep < 0:
                raise BackupError("--keep cannot be negative")
            file = create(Settings(), args.folder, args.keep)
            result = {"backup": str(file), **_summary(verify(file))}
        elif args.command == "verify":
            result = {"backup": "sound", **_summary(verify(args.file))}
        else:
            result = {"restored": True, **_summary(restore(Settings(), args.file))}
        print(json.dumps(result, indent=2))
    except BackupError as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        raise SystemExit(1) from None
    except Exception as exc:
        # Driver messages can contain addresses, credentials or student data.
        print(json.dumps({"error": "Failed", "category": type(exc).__name__}), file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
