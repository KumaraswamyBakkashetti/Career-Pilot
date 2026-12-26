import re
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        env_file_encoding="utf-8",
        env_prefix="CP_",
        extra="ignore",
        hide_input_in_errors=True,
    )

    app_name: Literal["CareerPilot"] = "CareerPilot"
    app_env: Literal["development", "test", "production"] = "development"
    debug: bool = False
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)
    api_prefix: Literal["/api/v1"] = "/api/v1"
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    mongodb_uri: SecretStr = SecretStr("mongodb://localhost:27017")
    mongodb_database: str = "careerpilot_dev"
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = Field(default="neo4j", min_length=1, max_length=128)
    neo4j_password: SecretStr = SecretStr("")
    neo4j_database: str = "neo4j"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    dependency_timeout_seconds: float = Field(default=3, ge=0.1, le=30)
    jwt_secret: SecretStr = SecretStr("")
    jwt_ttl_minutes: int = Field(default=60, ge=5, le=1440)
    # Activity extends a sign-in, but never beyond this age.
    session_max_hours: int = Field(default=168, ge=1, le=2160)
    password_reset_minutes: int = Field(default=30, ge=5, le=1440)
    # The address students open, used for links in emails.
    public_url: str = "http://127.0.0.1:5173"
    mail_host: str = ""
    mail_port: int = Field(default=587, ge=1, le=65535)
    mail_starttls: bool = True
    mail_username: str = ""
    mail_password: SecretStr = SecretStr("")
    mail_from: str = "CareerPilot <no-reply@careerpilot.invalid>"
    mail_folder: Path = Path(__file__).resolve().parents[3] / "uploads" / "mail"
    resume_max_bytes: int = Field(default=5_242_880, ge=1024, le=20_971_520)
    resume_max_pages: int = Field(default=20, ge=1, le=100)
    resume_max_text_chars: int = Field(default=200_000, ge=1000, le=1_000_000)
    resume_storage_root: Path = Path(__file__).resolve().parents[3] / "uploads" / "resumes"
    resume_storage_backend: Literal["local", "mongodb"] = "local"
    login_window_minutes: int = Field(default=15, ge=1, le=1440)
    login_max_attempts: int = Field(default=10, ge=1, le=1000)
    login_max_attempts_per_address: int = Field(default=300, ge=1, le=100_000)
    register_max_per_address: int = Field(default=100, ge=1, le=100_000)
    metrics_token: SecretStr = SecretStr("")
    # Unset means enabled everywhere except production, where it must be a deliberate choice.
    interview_enabled: bool | None = None
    interview_llm_model: str = Field(default="qwen2.5:1.5b", pattern=r"^[a-zA-Z0-9_.:-]{1,100}$")
    interview_llm_url: str = "http://127.0.0.1:11434"
    interview_llm_concurrency: int = Field(default=2, ge=1, le=64)
    interview_speech_url: str = ""
    interview_speech_model: str = Field(default="whisper-1", min_length=1, max_length=200)
    interview_speech_api_key: SecretStr = SecretStr("")
    interview_speech_concurrency: int = Field(default=2, ge=1, le=64)
    # Company search is off without a key.
    tavily_api_key: SecretStr = SecretStr("")
    tavily_url: str = "https://api.tavily.com"
    # New searches stop here, below the 1,000 of the free plan.
    company_searches_per_month: int = Field(default=950, ge=0)
    # Hints and answers for reported questions are off without a key.
    groq_api_key: SecretStr = SecretStr("")
    groq_url: str = "https://api.groq.com/openai"
    groq_model: str = "openai/gpt-oss-120b"

    @property
    def interviews_available(self) -> bool:
        if self.interview_enabled is None:
            return self.app_env != "production"
        return self.interview_enabled

    @field_validator(
        "interview_llm_url", "interview_speech_url", "public_url", "tavily_url", "groq_url"
    )
    @classmethod
    def service_url(cls, value: str) -> str:
        if not value:
            return value
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Service URLs must be HTTP(S) without credentials")
        return value.rstrip("/")

    @field_validator("cors_origins")
    @classmethod
    def explicit_origins(cls, values: list[str]) -> list[str]:
        for value in values:
            parsed = urlsplit(value)
            _ = parsed.port  # Invalid URL ports are configuration errors.
            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.path
                or parsed.query
                or parsed.fragment
                or "*" in value
            ):
                raise ValueError("CORS origins must be explicit HTTP(S) origins without paths")
        return values

    @field_validator("mongodb_database", "neo4j_database")
    @classmethod
    def database_name(cls, value: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,63}", value):
            raise ValueError(
                "Database name must contain only letters, digits, underscores or dashes"
            )
        return value

    @field_validator("mongodb_uri")
    @classmethod
    def mongo_scheme(cls, value: SecretStr) -> SecretStr:
        parsed = urlsplit(value.get_secret_value())
        if parsed.scheme not in {"mongodb", "mongodb+srv"} or not parsed.netloc:
            raise ValueError("MongoDB URI must use mongodb or mongodb+srv")
        return value

    @field_validator("neo4j_uri")
    @classmethod
    def neo4j_scheme(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"bolt", "bolt+s", "neo4j", "neo4j+s"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.path
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Neo4j URI must use an approved scheme without embedded credentials")
        return value

    @model_validator(mode="after")
    def production_policy(self) -> Self:
        if self.app_env == "production":
            required = {
                "mongodb_uri",
                "mongodb_database",
                "neo4j_uri",
                "neo4j_user",
                "neo4j_password",
                "cors_origins",
                "jwt_secret",
            }
            if self.resume_storage_backend == "local":
                required.add("resume_storage_root")
            if not required.issubset(self.model_fields_set):
                raise ValueError("Production requires explicit database and CORS configuration")
            if not self.neo4j_password.get_secret_value() or self.debug:
                raise ValueError("Production requires a Neo4j password and debug disabled")
            if len(self.jwt_secret.get_secret_value()) < 32:
                raise ValueError("Production requires a JWT secret of at least 32 characters")
            if any(not origin.startswith("https://") for origin in self.cors_origins):
                raise ValueError("Production CORS origins must use HTTPS")
            if self.interview_enabled and not self.interview_speech_url:
                raise ValueError("Production interviews require a speech service URL")
            if self.mail_host and not (
                self.mail_starttls and self.public_url.startswith("https://")
            ):
                raise ValueError("Production email requires STARTTLS and an HTTPS public URL")
            if not self.interview_llm_url:
                raise ValueError("The interview language model URL cannot be empty")
        return self
