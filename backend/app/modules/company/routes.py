from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request
from pydantic import BaseModel, StringConstraints

from app.modules.company.service import CompanyGuide, CompanyService
from app.modules.student.routes import Identity


def companies(request: Request) -> CompanyService:
    result: CompanyService = request.app.state.companies
    return result


Companies = Annotated[CompanyService, Depends(companies)]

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
async def request_guide(body: CompanyRequest, owner: Identity, value: Companies) -> CompanyGuide:
    return await value.request(owner.student_id, body.company, body.again)


@router.get("/{guide_id}", response_model=CompanyGuide)
async def guide(
    guide_id: Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")], owner: Identity, value: Companies
) -> CompanyGuide:
    return await value.get(owner.student_id, guide_id)
