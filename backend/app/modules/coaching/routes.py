from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request
from pydantic import BaseModel, Field

from app.modules.coaching.progress import Progress
from app.modules.coaching.service import (
    CoachingService,
    LibraryResource,
    PracticePlan,
    SearchResult,
)
from app.modules.student.routes import Identity


def coaching(request: Request) -> CoachingService:
    result: CoachingService = request.app.state.coaching
    return result


Coaching = Annotated[CoachingService, Depends(coaching)]
ResourceId = Annotated[str, Path(pattern=r"^resource_[a-z0-9_]{1,70}$")]

router = APIRouter(prefix="/coaching", tags=["Coaching"])


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=400, pattern=r"\S")


class Advice(BaseModel):
    answer: str
    model: str


@router.get("/plan", response_model=PracticePlan)
async def practice_plan(owner: Identity, value: Coaching) -> PracticePlan:
    return await value.plan(owner.student_id)


@router.get("/progress", response_model=Progress)
async def progress(owner: Identity, value: Coaching) -> Progress:
    return await value.progress(owner.student_id)


@router.get("/resources", response_model=list[LibraryResource])
async def resources(owner: Identity, value: Coaching) -> list[LibraryResource]:
    return await value.library(owner.student_id)


@router.put("/bookmarks/{resource_id}")
async def save_bookmark(
    resource_id: ResourceId, owner: Identity, value: Coaching
) -> dict[str, bool]:
    await value.bookmark(owner.student_id, resource_id, True)
    return {"saved": True}


@router.delete("/bookmarks/{resource_id}")
async def remove_bookmark(
    resource_id: ResourceId, owner: Identity, value: Coaching
) -> dict[str, bool]:
    await value.bookmark(owner.student_id, resource_id, False)
    return {"saved": False}


@router.get("/search", response_model=list[SearchResult])
async def search(
    owner: Identity, value: Coaching, q: Annotated[str, Query(min_length=2, max_length=80)]
) -> list[SearchResult]:
    return await value.search(q.strip())


@router.post("/assistant", response_model=Advice)
async def assistant(body: Question, owner: Identity, value: Coaching) -> Advice:
    answer = await value.advise(owner.student_id, body.question.strip())
    return Advice(answer=answer, model=value.interviews.model.name)
