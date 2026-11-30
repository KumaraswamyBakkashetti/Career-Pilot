from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from app.core.errors import ApplicationError
from app.modules.student.models import OnboardingUpdate, StudentProfile
from app.modules.student.service import StudentService


@pytest.mark.asyncio
async def test_onboarding_validates_roles_and_saves_only_to_owner() -> None:
    student_id = "student_" + "a" * 32
    profile = StudentProfile(
        student_id=student_id,
        display_name="Student",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
        version=1,
        onboarding_completed=False,
    )
    repository = SimpleNamespace(complete_onboarding=AsyncMock(return_value=profile))
    knowledge = SimpleNamespace(
        entity=AsyncMock(
            side_effect=lambda identifier, kind: (
                object() if identifier in {"role_backend", "role_data"} else None
            )
        )
    )
    service = StudentService(SimpleNamespace(), repository, knowledge, SimpleNamespace())
    body = OnboardingUpdate(
        interested_role_ids=["role_backend", "role_data"], primary_role_id="role_data"
    )
    result = await service.complete_onboarding(student_id, body)
    assert result.student_id == student_id
    repository.complete_onboarding.assert_awaited_once_with(
        student_id, ["role_backend", "role_data"], "role_data", None
    )
    with pytest.raises(ApplicationError):
        await service.complete_onboarding(
            student_id,
            OnboardingUpdate(interested_role_ids=["role_backend"], primary_role_id="role_data"),
        )
    with pytest.raises(ApplicationError):
        await service.complete_onboarding(
            student_id,
            OnboardingUpdate(interested_role_ids=["role_unknown"], primary_role_id="role_unknown"),
        )
    assert repository.complete_onboarding.await_count == 1


def test_onboarding_requires_unique_roles_and_restricts_photo_format() -> None:
    with pytest.raises(ValidationError):
        OnboardingUpdate(interested_role_ids=[], primary_role_id="role_backend")
    with pytest.raises(ValidationError):
        OnboardingUpdate(
            interested_role_ids=["role_backend", "role_backend"], primary_role_id="role_backend"
        )
    with pytest.raises(ValidationError):
        OnboardingUpdate(
            interested_role_ids=["role_backend"],
            primary_role_id="role_backend",
            avatar_data_url="data:image/svg+xml;base64,PHN2Zz4=",
        )


def test_existing_profile_defaults_to_completed_onboarding() -> None:
    profile = StudentProfile(
        student_id="student_" + "a" * 32,
        display_name="Existing",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
        version=1,
    )
    assert profile.onboarding_completed is True
