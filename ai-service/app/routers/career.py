"""Parcours de carrière. Le gateway réserve ces routes aux candidats et transmet leur identité dans X-Auth-User-Id."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.routers.coaching import CandidateId
from app.schemas.common import CamelModel
from app.services.career_service import (
    STEP_COUNT, CareerPath, CareerTarget, choose_target, delete_path, find_path, mark_step, suggest_targets,
)
from app.services.cv_store import find_parsed_cv
from app.services.job_analysis_service import list_jobs

router = APIRouter(prefix="/career-path", tags=["AI-CAREER · Parcours de carrière"])


class TargetRequest(CamelModel):
    title: str = Field(min_length=2, max_length=120)


class StepRequest(CamelModel):
    skill: str = Field(max_length=200)
    step: int = Field(ge=0, lt=STEP_COUNT)
    done: bool


class CareerPathResponse(CamelModel):
    # None : aucun métier choisi.
    path: CareerPath | None


@router.get("", response_model=CareerPathResponse)
def my_path(candidate_id: CandidateId, session: Session = Depends(get_session)):
    """Parcours du candidat connecté, jamais montré à un recruteur."""
    return CareerPathResponse(path=find_path(session, candidate_id))


@router.get("/targets", response_model=list[CareerTarget])
def targets(candidate_id: CandidateId, session: Session = Depends(get_session)):
    """Métiers proches du CV, 8 au plus ; vide sans CV analysé."""
    cv = find_parsed_cv(session, candidate_id)
    return suggest_targets(list_jobs(session), cv) if cv else []


@router.put("", response_model=CareerPath, responses={404: {"description": "Aucune offre pour ce métier"}})
def choose(payload: TargetRequest, candidate_id: CandidateId, session: Session = Depends(get_session)):
    """Compétences demandées par les offres de ce métier. Rejouer la demande relit les offres sans perdre les étapes faites."""
    path = choose_target(session, candidate_id, payload.title)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                            "Aucune offre ne correspond à ce métier. Essayez un intitulé plus court, par exemple « Développeur Java ».")
    return path


@router.put("/steps", response_model=CareerPath, responses={404: {"description": "Compétence absente du parcours"}})
def step(payload: StepRequest, candidate_id: CandidateId, session: Session = Depends(get_session)):
    path = mark_step(session, candidate_id, payload.skill, payload.step, payload.done)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cette compétence ne fait plus partie de votre parcours : rechargez la page.")
    return path


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def remove(candidate_id: CandidateId, session: Session = Depends(get_session)):
    delete_path(session, candidate_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
