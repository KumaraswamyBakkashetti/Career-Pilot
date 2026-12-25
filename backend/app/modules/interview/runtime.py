"""Everything the interview routes need, built once per process."""

from typing import Literal

from app.application.jobs import JobQueue
from app.core.config import Settings
from app.core.tracing import timed
from app.core.workpool import BoundedPool
from app.modules.interview import service
from app.modules.interview.llm import LanguageModel
from app.modules.interview.remote_speech import RemoteSpeech
from app.modules.interview.repository import InterviewRepository
from app.modules.interview.sessions import InterviewSessions
from app.modules.student.service import StudentService


class InterviewRuntime:
    def __init__(
        self,
        settings: Settings,
        student: StudentService,
        repository: InterviewRepository,
        queue: JobQueue,
    ) -> None:
        self.enabled = settings.interviews_available
        self.student = student
        self.model = LanguageModel(settings.interview_llm_model, settings.interview_llm_url)
        workers = settings.interview_llm_concurrency
        self.llm_pool = BoundedPool("interview-llm", workers, waiting=workers * 4)
        self.speech = (
            RemoteSpeech(
                settings.interview_speech_url,
                settings.interview_speech_model,
                settings.interview_speech_api_key.get_secret_value(),
            )
            if settings.interview_speech_url
            else None
        )
        speech_workers = settings.interview_speech_concurrency
        self.speech_pool = BoundedPool("interview-speech", speech_workers, speech_workers * 4)
        self.sessions = InterviewSessions(repository, student, queue, self.model, self.llm_pool)

    async def transcribe(
        self, content: bytes, hints: str, mode: Literal["final", "preview"]
    ) -> dict[str, str]:
        with timed("speech"):  # Includes waiting for a free worker.
            if self.speech is not None:
                return await self.speech_pool.run(self.speech.transcribe, content, hints)
            if mode == "preview":
                return await self.speech_pool.run(service.transcribe, content, hints, "preview")
            return await self.speech_pool.run(service.transcribe, content, hints)

    async def warm_speech(self) -> dict[str, bool]:
        # A speech server loads its own models; its first request reports any failure.
        if self.speech is not None:
            return {"ready": True}
        return await self.speech_pool.run(service.warm_speech)

    def close(self) -> None:
        self.llm_pool.close()
        self.speech_pool.close()
        service.close_speech_worker()
