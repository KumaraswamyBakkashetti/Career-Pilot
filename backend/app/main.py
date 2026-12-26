import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware

from app.api.routes import health_router, system_router
from app.application.health import Dependency, HealthService
from app.application.jobs import JobHandler, JobWorker
from app.core.config import Settings
from app.core.errors import (
    ApplicationError,
    ErrorResponse,
    application_error_handler,
    http_error_handler,
    validation_error_handler,
)
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware, SanitizedErrorsMiddleware
from app.infrastructure.bookmarks import MongoBookmarkRepository
from app.infrastructure.company import MongoAnswerRepository, MongoCompanyGuideRepository
from app.infrastructure.interview import MongoInterviewRepository
from app.infrastructure.jobs import MongoJobQueue
from app.infrastructure.knowledge import Neo4jKnowledgeRepository
from app.infrastructure.mongodb import MongoDBAdapter
from app.infrastructure.neo4j import Neo4jAdapter
from app.infrastructure.resume_storage import GridFSResumeStorage
from app.infrastructure.security import MongoSecurityStore
from app.infrastructure.student import MongoStudentRepository
from app.modules.coaching.routes import router as coaching_router
from app.modules.coaching.service import CoachingService
from app.modules.company.answers import AnswerService, AnswerWriter
from app.modules.company.routes import router as company_router
from app.modules.company.search import WebSearch
from app.modules.company.service import COMPANY_JOB, CompanyService
from app.modules.interview.routes import router as interview_router
from app.modules.interview.runtime import InterviewRuntime
from app.modules.interview.sessions import FEEDBACK_JOB
from app.modules.knowledge.repository import KnowledgeRepository
from app.modules.knowledge.routes import router as knowledge_router
from app.modules.knowledge.service import KnowledgeService
from app.modules.student.accounts import RESET_JOB, AccountService
from app.modules.student.mail import create_mailer
from app.modules.student.repository import StudentRepository
from app.modules.student.routes import router as student_router
from app.modules.student.service import StudentService
from app.modules.student.storage import LocalResumeStorage, ResumeStorage


def create_app(
    settings: Settings | None = None,
    dependencies: dict[str, Dependency] | None = None,
    knowledge_repository: KnowledgeRepository | None = None,
    student_repository: StudentRepository | None = None,
    resume_storage: ResumeStorage | None = None,
) -> FastAPI:
    config = settings if settings is not None else Settings()
    configure_logging(config.log_level)
    logger = logging.getLogger("careerpilot.lifecycle")

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        resources: dict[str, Dependency] = (
            dependencies
            if dependencies is not None
            else {"mongodb": MongoDBAdapter(config), "neo4j": Neo4jAdapter(config)}
        )
        if set(resources) != {"mongodb", "neo4j"}:
            raise ValueError("Phase 1 requires MongoDB and Neo4j adapters")

        async def initialize(name: str, dependency: Dependency) -> None:
            try:
                async with asyncio.timeout(config.dependency_timeout_seconds):
                    await dependency.start()
            except Exception as exc:
                logger.warning(
                    "dependency_initialization_failed",
                    extra={"dependency": name, "category": type(exc).__name__},
                )

        async def shutdown(name: str, dependency: Dependency) -> None:
            try:
                async with asyncio.timeout(config.dependency_timeout_seconds):
                    await dependency.close()
            except Exception as exc:
                logger.error(
                    "dependency_close_failed",
                    extra={"dependency": name, "category": type(exc).__name__},
                )

        async with AsyncExitStack() as stack:
            for name, dependency in resources.items():
                stack.push_async_callback(shutdown, name, dependency)
            await asyncio.gather(*(initialize(name, dep) for name, dep in resources.items()))
            neo = resources["neo4j"]
            repository = (
                knowledge_repository
                if knowledge_repository is not None
                else Neo4jKnowledgeRepository(
                    neo if isinstance(neo, Neo4jAdapter) else Neo4jAdapter(config)
                )
            )
            application.state.knowledge = KnowledgeService(repository)
            mongo = resources["mongodb"]
            database = mongo if isinstance(mongo, MongoDBAdapter) else MongoDBAdapter(config)
            storage = resume_storage or (
                GridFSResumeStorage(database)
                if config.resume_storage_backend == "mongodb"
                else LocalResumeStorage(config.resume_storage_root)
            )
            student = StudentService(
                config,
                student_repository or MongoStudentRepository(database),
                repository,
                storage,
                MongoSecurityStore(database) if student_repository is None else None,
            )
            application.state.student = student
            queue = MongoJobQueue(database)
            accounts = AccountService(
                config, student.repository, student.auth, queue, create_mailer(config)
            )
            application.state.accounts = accounts
            interviews = InterviewRuntime(
                config, student, MongoInterviewRepository(database), queue
            )
            application.state.interviews = interviews
            application.state.coaching = CoachingService(
                student, interviews, MongoBookmarkRepository(database)
            )
            search_key = config.tavily_api_key.get_secret_value().strip()
            companies = CompanyService(
                student,
                MongoCompanyGuideRepository(database),
                queue,
                WebSearch(config.tavily_url, search_key) if search_key else None,
                interviews.sessions,
                config.company_searches_per_month,
            )
            application.state.companies = companies
            answers_key = config.groq_api_key.get_secret_value().strip()
            application.state.answers = AnswerService(
                companies,
                MongoAnswerRepository(database),
                AnswerWriter(config.groq_url, answers_key, config.groq_model)
                if answers_key
                else None,
            )
            stack.callback(interviews.close)
            uses_database = isinstance(mongo, MongoDBAdapter)
            application.state.health = HealthService(
                resources,
                config.dependency_timeout_seconds,
                {"mongodb": lambda: student.ready} if uses_database else None,
            )

            async def prepare() -> bool:
                try:
                    await student.initialize()
                except Exception as exc:
                    logger.warning(
                        "student_initialization_failed",
                        extra={"dependency": "mongodb", "category": type(exc).__name__},
                    )
                return student.ready

            async def prepare_until_ready() -> None:
                delay = 1.0
                while not await prepare():
                    await asyncio.sleep(delay)
                    delay = min(delay * 2, 30)
                logger.info("student_initialized")

            if (uses_database or student_repository is not None) and not await prepare():
                # The database can start after this process; keep trying instead of
                # running without unique indexes until someone restarts the service.
                retry = asyncio.create_task(prepare_until_ready())

                async def stop_retry() -> None:
                    retry.cancel()
                    await asyncio.gather(retry, return_exceptions=True)

                stack.push_async_callback(stop_retry)
            if uses_database:
                worker = JobWorker(
                    interviews.sessions.queue,
                    {
                        FEEDBACK_JOB: JobHandler(
                            interviews.sessions.run_feedback, interviews.sessions.feedback_failed
                        )
                    }
                    if interviews.enabled
                    else {},
                    maintenance=student.purge_deleted,
                )
                # Separate, so a reset email never waits behind slow interview scoring.
                mail_worker = JobWorker(
                    queue, {RESET_JOB: JobHandler(accounts.send_reset, accounts.reset_failed)}
                )
                company_worker = JobWorker(
                    queue,
                    {COMPANY_JOB: JobHandler(companies.run, companies.failed)},
                    concurrency=2,
                )
                for active in (worker, mail_worker, company_worker):
                    active.start()
                    stack.push_async_callback(active.stop)
            # Probe at startup, but preserve liveness even during dependency outages.
            await application.state.health.readiness()
            logger.info("application_started")
            try:
                yield
            finally:
                logger.info("application_stopping")
        logger.info("application_stopped")

    application = FastAPI(
        title="CareerPilot",
        version="0.3.0",
        debug=False,  # Never expose traceback pages, even when local DEBUG is enabled.
        description="Private student evidence, career gap analysis and interview practice.",
        lifespan=lifespan,
        responses={
            404: {"model": ErrorResponse},
            422: {"model": ErrorResponse},
            500: {"model": ErrorResponse},
        },
    )
    application.add_exception_handler(ApplicationError, application_error_handler)
    application.add_exception_handler(RequestValidationError, validation_error_handler)
    application.add_exception_handler(HTTPException, http_error_handler)
    application.add_middleware(SanitizedErrorsMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Retry-After"],
    )
    application.add_middleware(RequestContextMiddleware)
    application.state.metrics_token = config.metrics_token
    application.include_router(health_router)
    application.include_router(system_router, prefix=config.api_prefix)
    application.include_router(knowledge_router, prefix=config.api_prefix)
    application.include_router(student_router, prefix=config.api_prefix)
    application.include_router(interview_router, prefix=config.api_prefix)
    application.include_router(coaching_router, prefix=config.api_prefix)
    application.include_router(company_router, prefix=config.api_prefix)
    return application
