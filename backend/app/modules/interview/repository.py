from typing import Any, Protocol


class InterviewRepository(Protocol):
    async def create(self, record: dict[str, Any]) -> None: ...
    async def get(self, student_id: str, session_id: str) -> dict[str, Any] | None: ...
    async def recent(self, student_id: str) -> list[dict[str, Any]]: ...
    async def scored(self, student_id: str) -> list[dict[str, Any]]:
        """Interviews with a finished score that tested a named skill, newest first."""
        ...

    async def replace_if(
        self, record: dict[str, Any], changes: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Apply changes only if the record is still at the version that was read."""
        ...

    async def save_feedback(
        self, student_id: str, session_id: str, request_id: str, feedback: dict[str, Any]
    ) -> bool:
        """Store a result only while it still answers the latest feedback request."""
        ...

    async def delete(self, student_id: str, session_id: str) -> bool: ...
