from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.modules.coaching.service import CoachingService, PracticePlan
from app.modules.student.routes import Identity


def coaching(request: Request) -> CoachingService:
    result: CoachingService = request.app.state.coaching
    return result


router = APIRouter(prefix="/coaching", tags=["Coaching"])


@router.get("/plan", response_model=PracticePlan)
async def practice_plan(
    owner: Identity, value: Annotated[CoachingService, Depends(coaching)]
) -> PracticePlan:
    return await value.plan(owner.student_id)
