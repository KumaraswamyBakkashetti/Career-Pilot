from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import ApplicationError, application_error_handler
from app.modules.student.auth import AuthService
from app.modules.student.models import TokenResponse
from app.modules.student.routes import SESSION_COOKIE, router

STUDENT = "student_" + "a" * 32


def client(app_env: str = "test") -> TestClient:
    async def session_version(_student: str) -> int:
        return 0

    settings = Settings(_env_file=None, jwt_secret=SecretStr("x" * 32))
    auth = AuthService(settings, cast(Any, SimpleNamespace(session_version=session_version)))

    async def login(_body: Any, _address: str) -> TokenResponse:
        return auth.token(STUDENT)

    async def resumes(owner: str, _limit: int) -> list[Any]:
        assert owner == STUDENT
        return []

    async def delete_resume(owner: str, _resume: str) -> None:
        assert owner == STUDENT

    application = FastAPI()
    application.add_exception_handler(ApplicationError, application_error_handler)
    application.include_router(router, prefix="/api/v1")
    application.state.student = SimpleNamespace(
        auth=auth,
        settings=SimpleNamespace(app_env=app_env, api_prefix="/api/v1"),
        login=login,
        list_resumes=resumes,
        delete_resume=delete_resume,
    )
    return TestClient(application, base_url="https://testserver")


def sign_in(value: TestClient) -> str:
    response = value.post(
        "/api/v1/auth/token",
        json={"email": "person@example.com", "password": "a-long-password"},
    )
    assert response.status_code == 200
    return response.headers["set-cookie"].lower()


@pytest.mark.parametrize(("app_env", "secure"), [("test", False), ("production", True)])
def test_login_sets_a_hardened_cookie(app_env: str, secure: bool) -> None:
    cookie = sign_in(client(app_env))
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    assert "path=/api/v1" in cookie
    assert "max-age=3600" in cookie
    assert ("; secure" in cookie) is secure


def test_cookie_restores_the_session_until_logout() -> None:
    value = client()
    assert value.get("/api/v1/student/resumes").status_code == 401
    sign_in(value)
    assert value.get("/api/v1/student/resumes").status_code == 200
    issued = value.cookies[SESSION_COOKIE]
    assert value.post("/api/v1/auth/logout").status_code == 200
    assert value.get("/api/v1/student/resumes").status_code == 401
    # The token itself is dead too, not just forgotten by this browser.
    value.cookies.set(SESSION_COOKIE, issued)
    assert value.get("/api/v1/student/resumes").status_code == 401


def test_cookie_writes_require_the_custom_header() -> None:
    value = client()
    sign_in(value)
    path = "/api/v1/student/resumes/resume_" + "b" * 32
    assert value.delete(path).status_code == 401
    assert value.delete(path, headers={"X-Request-ID": "browser"}).status_code == 204


def test_bearer_takes_precedence_and_invalid_cookies_are_rejected() -> None:
    value = client()
    sign_in(value)
    denied = value.get("/api/v1/student/resumes", headers={"Authorization": "Bearer invalid"})
    assert denied.status_code == 401
    value.cookies.clear()
    value.cookies.set(SESSION_COOKIE, "invalid")
    assert value.get("/api/v1/student/resumes").status_code == 401


def aged(value: TestClient, minutes: int, **changes: Any) -> str:
    """A token from the same sign-in service, as if issued some minutes ago."""
    auth = cast(FastAPI, value.app).state.student.auth
    claims = auth._claims(auth.token(STUDENT).access_token)
    now = datetime.now(UTC)
    claims |= {
        "iat": now - timedelta(minutes=minutes),
        "exp": now + timedelta(minutes=60 - minutes),
        "auth_time": int((now - timedelta(minutes=minutes)).timestamp()),
    } | changes
    return jwt.encode(claims, "x" * 32, algorithm="HS256")


def test_activity_renews_a_session_only_in_its_second_half() -> None:
    value = client()
    path = "/api/v1/student/resumes"
    fresh = value.get(path, headers={"Cookie": f"{SESSION_COOKIE}={aged(value, 5)}"})
    assert fresh.status_code == 200 and "set-cookie" not in fresh.headers
    old = aged(value, 40)
    renewed = value.get(path, headers={"Cookie": f"{SESSION_COOKIE}={old}"})
    assert "max-age=3600" in renewed.headers["set-cookie"].lower()

    # Signing out with the renewed cookie also ends the copy it replaced.
    assert value.post("/api/v1/auth/logout").status_code == 200
    again = value.get(path, headers={"Cookie": f"{SESSION_COOKIE}={old}"})
    assert again.status_code == 401


def test_renewal_stops_at_the_maximum_session_age() -> None:
    value = client()
    now = datetime.now(UTC)
    nearly = aged(value, 40, auth_time=int((now - timedelta(hours=167, minutes=30)).timestamp()))
    response = value.get(
        "/api/v1/student/resumes", headers={"Cookie": f"{SESSION_COOKIE}={nearly}"}
    )
    lifetime = int(response.headers["set-cookie"].lower().split("max-age=")[1].split(";")[0])
    assert 1700 < lifetime <= 1800

    limit = aged(
        value,
        40,
        auth_time=int((now - timedelta(hours=168)).timestamp()) + 60,
        exp=now + timedelta(minutes=1),
    )
    final = value.get("/api/v1/student/resumes", headers={"Cookie": f"{SESSION_COOKIE}={limit}"})
    assert final.status_code == 200 and "set-cookie" not in final.headers


def test_tokens_from_before_renewal_existed_still_work() -> None:
    value = client()
    auth = cast(FastAPI, value.app).state.student.auth
    claims = auth._claims(auth.token(STUDENT).access_token)
    del claims["ver"], claims["auth_time"]
    token = jwt.encode(claims, "x" * 32, algorithm="HS256")
    headers = {"Authorization": f"Bearer {token}"}
    assert value.get("/api/v1/student/resumes", headers=headers).status_code == 200
