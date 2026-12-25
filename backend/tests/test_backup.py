"""A backup only counts once a different, empty installation has been running from it."""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import uuid4
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from pymongo import MongoClient

from app.backup import BackupError, create, restore, verify
from app.core.config import Settings
from app.main import create_app
from tests.test_student import synthetic_pdf
from tests.test_student_integration import (
    authorization,
    phase3_settings,
    pytestmark,  # noqa: F401  # Same opt-in rule: these tests need the isolated databases.
    register,
    seed_graph,
)

PASSWORD = "synthetic-test-password"


@pytest.fixture
def places(tmp_path: Path) -> Iterator[tuple[Settings, Settings]]:
    """An installation to back up, and an empty one to restore into."""
    made = [
        phase3_settings().model_copy(
            update={
                "mongodb_database": f"careerpilot_test_{uuid4().hex[:12]}",
                "resume_storage_root": tmp_path / name,
            }
        )
        for name in ("old", "new")
    ]
    yield made[0], made[1]
    with MongoClient[dict[str, Any]](made[0].mongodb_uri.get_secret_value()) as client:
        for settings in made:
            client.drop_database(settings.mongodb_database)


def add_student(settings: Settings, email: str) -> tuple[Any, Any]:
    with TestClient(create_app(settings)) as client:
        owner = authorization(register(client, email, "Asha Rao"))
        uploaded = client.post(
            "/api/v1/student/resumes",
            headers=owner,
            files={"file": ("resume.pdf", synthetic_pdf(), "application/pdf")},
        )
        assert uploaded.status_code == 200, uploaded.text
        path = f"/api/v1/student/resumes/{uploaded.json()['resume_id']}/evidence"
        return uploaded.json(), client.get(path, headers=owner).json()


@pytest.mark.parametrize("storage", ["local", "mongodb"])
def test_a_restored_installation_works(
    storage: str, places: tuple[Settings, Settings], tmp_path: Path
) -> None:
    asyncio.run(seed_graph())
    old, new = (item.model_copy(update={"resume_storage_backend": storage}) for item in places)
    email = f"{uuid4().hex}@example.test"
    resume, evidence = add_student(old, email)
    assert evidence
    manifest = restore(new, create(old, tmp_path / "backups"))
    assert manifest["collections"]["student_accounts"]["count"] == 1

    with TestClient(create_app(new)) as client:
        signed_in = client.post("/api/v1/auth/token", json={"email": email, "password": PASSWORD})
        assert signed_in.status_code == 200, signed_in.text
        owner = authorization(signed_in.json()["access_token"])
        client.cookies.clear()
        path = f"/api/v1/student/resumes/{resume['resume_id']}"
        assert client.get("/api/v1/student/resumes", headers=owner).json() == [
            {**resume, "duplicate": False}
        ]
        assert client.get(f"{path}/evidence", headers=owner).json() == evidence
        # Processing again reads the file itself, not only its record.
        assert client.post(f"{path}/process", headers=owner).status_code == 200
        # Unique indexes were built again, so the address still cannot be registered twice.
        again = client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "display_name": "Copy"},
        )
        assert again.status_code == 409
    with MongoClient[dict[str, Any]](new.mongodb_uri.get_secret_value()) as client:
        indexes = client[new.mongodb_database].student_accounts.index_information().values()
        assert any(item.get("unique") and item["key"] == [("email", 1)] for item in indexes)


def test_restore_never_touches_existing_data(
    places: tuple[Settings, Settings], tmp_path: Path
) -> None:
    old, new = places
    add_student(old, "first@example.test")
    add_student(new, "second@example.test")
    archive = create(old, tmp_path / "backups")
    with pytest.raises(BackupError, match="empty database"):
        restore(new, archive)
    with MongoClient[dict[str, Any]](new.mongodb_uri.get_secret_value()) as client:
        accounts = client[new.mongodb_database].student_accounts.find()
        assert [item["email"] for item in accounts] == ["second@example.test"]


def test_a_damaged_backup_is_refused_before_anything_is_written(
    places: tuple[Settings, Settings], tmp_path: Path
) -> None:
    old, new = places
    add_student(old, "first@example.test")
    archive = create(old, tmp_path / "backups")
    changed = tmp_path / "changed.zip"
    with ZipFile(archive) as source, ZipFile(changed, "w") as target:
        for name in source.namelist():
            content = source.read(name)
            if name == "collections/student_accounts.bson":
                content = content.replace(b"first@", b"other@")
            target.writestr(name, content)
    cut = tmp_path / "cut.zip"
    cut.write_bytes(archive.read_bytes()[:-200])
    for file in (changed, cut):
        with pytest.raises(BackupError):
            restore(new, file)
    with MongoClient[dict[str, Any]](new.mongodb_uri.get_secret_value()) as client:
        assert client[new.mongodb_database].list_collection_names() == []


def test_only_the_newest_backups_are_kept(
    places: tuple[Settings, Settings], tmp_path: Path
) -> None:
    folder = tmp_path / "backups"
    made = [create(places[0], folder, keep=2) for _ in range(3)]
    assert sorted(folder.iterdir()) == made[1:]
    assert verify(made[2])["resumes"] == {}
