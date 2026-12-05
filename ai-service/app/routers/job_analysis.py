import uuid

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel, JobAnalysisResult
from app.services.job_analysis_service import JobSections, analyze_job_description, save_job_analysis
from app.services.llm_client import OpenRouterClient, get_llm_client

router = APIRouter(prefix="/job-analysis", tags=["IA-02 · Job Analysis"])


class JobAnalysisRequest(CamelModel):
    job_id: uuid.UUID
    title: str | None = Field(None, max_length=255)
    # Concaténation des sections (BE-JOB-17), seule présente pour les offres antérieures.
    description: str = Field(min_length=20, max_length=20_000)
    missions: str | None = Field(None, max_length=20_000)
    profile: str | None = Field(None, max_length=20_000)
    offer: str | None = Field(None, max_length=20_000)

    def sections(self) -> JobSections | None:
        if not self.missions:
            return None
        return JobSections(missions=self.missions, profile=self.profile, offer=self.offer)


@router.post(
    "/analyze",
    response_model=JobAnalysisResult,
    responses={
        502: {"description": "Échec du LLM ou réponse non conforme au schéma"},
        503: {"description": "LLM non configuré"},
    },
)
async def analyze_job(
    payload: JobAnalysisRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Offre -> compétences requises, expérience, niveau, extraits par le LLM (AI-JOB-01).

    Les sections missions / profil recherché / ce que nous offrons (BE-JOB-17) sont facultatives :
    transmises, elles structurent le texte donné au LLM ; la description reste la référence.

    Le résultat est stocké pour le matching, la recommandation et le skill gap ;
    une nouvelle analyse de la même offre remplace la précédente.
    """
    result = await analyze_job_description(payload.description, llm, payload.title, payload.sections())
    await run_in_threadpool(
        save_job_analysis, session, payload.job_id, payload.title, payload.description, result
    )
    return result
