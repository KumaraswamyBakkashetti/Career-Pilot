from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request
from pydantic import BaseModel, StringConstraints

from app.modules.company.answers import Answer, AnswerService
from app.modules.company.extract import MAX_QUESTION
from app.modules.company.service import CompanyGuide, CompanyService
from app.modules.student.routes import Identity


def companies(request: Request) -> CompanyService:
    result: CompanyService = request.app.state.companies
    return result


def answers(request: Request) -> AnswerService:
    result: AnswerService = request.app.state.answers
    return result


Companies = Annotated[CompanyService, Depends(companies)]
Answers = Annotated[AnswerService, Depends(answers)]
GuideId = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]

router = APIRouter(prefix="/coaching/companies", tags=["Coaching"])


class CompanyRequest(BaseModel):
    company: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=2, max_length=80, pattern=r"^\w[\w .,&'’+()/!-]*$"
        ),
    ]
    again: bool = False  # Look for newer pages, although the saved guide is still used.


@router.post("", response_model=CompanyGuide, status_code=202)
async def request_guide(
    body: CompanyRequest, owner: Identity, value: Companies, written: Answers
) -> CompanyGuide:
    result = await value.request(owner.student_id, body.company, body.again)
    result.answers = written.writer is not None
    return result


@router.get("/{guide_id}", response_model=CompanyGuide)
async def guide(
    guide_id: GuideId, owner: Identity, value: Companies, written: Answers
) -> CompanyGuide:
    result = await value.get(owner.student_id, guide_id)
    result.answers = written.writer is not None
    return result


class AnswerRequest(BaseModel):
    question: Annotated[str, StringConstraints(min_length=1, max_length=MAX_QUESTION)]


@router.post("/{guide_id}/answers", response_model=Answer)
async def answer(
    guide_id: GuideId, body: AnswerRequest, owner: Identity, written: Answers
) -> Answer:
    return await written.get(owner.student_id, guide_id, body.question)
