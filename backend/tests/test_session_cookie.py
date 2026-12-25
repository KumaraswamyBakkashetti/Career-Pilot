from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.errors import ApplicationError, application_error_handler
from app.modules.student.models import StudentIdentity, TokenResponse
from app.modules.student.routes import SESSION_COOKIE, router

STUDENT = "student_" + "a" * 32


def client(app_env: str = "test") -> TestClient:
    revoked: set[str] = set()

    async def identity(token: str) -> StudentIdentity:
        if token != "valid" or token in revoked:
            raise ApplicationError("AUTHENTICATION_REQUIRED")
        return StudentIdentity(student_id=STUDENT)

    async def revoke(token: str) -> None:
        revoked.add(token)

    async def login(_body: Any, _address: str) -> TokenResponse:
        return TokenResponse(access_token="valid", expires_in=3600)

    async def resumes(owner: str, _limit: int) -> list[Any]:
        assert owner == STUDENT
        return []

    async def delete_resume(owner: str, _resume: str) -> None:
        assert owner == STUDENT

    application = FastAPI()
    application.add_exception_handler(ApplicationError, application_error_handler)
    application.include_router(router, prefix="/api/v1")
    application.state.student = SimpleNamespace(
        auth=SimpleNamespace(identity=identity, revoke=revoke),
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
    assert value.post("/api/v1/auth/logout").status_code == 200
    assert value.get("/api/v1/student/resumes").status_code == 401
    # The token itself is dead too, not just forgotten by this browser.
    value.cookies.set(SESSION_COOKIE, "valid")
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
