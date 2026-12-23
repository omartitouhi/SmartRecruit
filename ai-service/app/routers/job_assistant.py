from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.services.job_analysis_service import list_jobs
from app.services.job_assistant_service import (
    AttractivenessRequest, AttractivenessResult, BiasRequest, BiasResult, DraftRequest, JobDraft,
    draft_job, find_bias, score_attractiveness,
)
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.salary_service import SalaryEstimate, SalaryRequest, estimate_salary

# Rédaction réservée aux recruteurs, salaire aussi ouvert aux candidats (filtre du gateway) ; rien n'est stocké.
router = APIRouter(tags=["AI-JOB · Assistant de rédaction"])


@router.post("/job-analysis/draft", response_model=JobDraft)
async def draft(payload: DraftRequest, llm: OpenRouterClient = Depends(get_llm_client)):
    """Missions et profil recherché proposés à partir du titre, des compétences et du niveau (AI-JOB-02)."""
    return await draft_job(payload, llm)


@router.post("/job-analysis/bias", response_model=BiasResult)
def bias(payload: BiasRequest):
    """Formulations discriminatoires ou peu inclusives, avec leur position et une reformulation (AI-JOB-03)."""
    return find_bias(payload.text)


@router.post("/job-analysis/attractiveness", response_model=AttractivenessResult)
def attractiveness(payload: AttractivenessRequest):
    """Score de 0 à 100 et améliorations classées par gain (AI-JOB-04)."""
    return score_attractiveness(payload)


@router.post("/salary/estimate", response_model=SalaryEstimate)
def salary(payload: SalaryRequest, session: Session = Depends(get_session)):
    """Fourchette de salaire des offres comparables de la plateforme (AI-JOB-05)."""
    # ponytail: parcours de toutes les offres analysées ; filtrer en SQL si elles se comptent en dizaines de milliers.
    return estimate_salary(payload, list_jobs(session))
