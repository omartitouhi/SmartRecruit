import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel
from app.services.application_summary_service import ApplicationSummary, summarize_application
from app.services.cover_letter_service import CoverLetter, write_cover_letter
from app.services.cv_store import find_parsed_cv
from app.services.job_analysis_service import find_job
from app.services.llm_client import OpenRouterClient, get_llm_client

router = APIRouter(tags=["AI-APP · Candidatures"])


class ApplicationSummaryRequest(CamelModel):
    candidate_id: uuid.UUID
    job_id: uuid.UUID


@router.post(
    "/applications/summary",
    response_model=ApplicationSummary,
    responses={
        404: {"description": "Offre jamais analysée"},
        422: {"description": "CV du candidat non analysé"},
        502: {"description": "Échec du LLM lors du calcul des compétences manquantes"},
        503: {"description": "LLM non configuré (moteur llm)"},
    },
)
async def application_summary(
    payload: ApplicationSummaryRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Résumé en 3 phrases : profil, points forts, points de vigilance (AI-APP-02). Réservé aux recruteurs (gateway)."""
    cv = await run_in_threadpool(find_parsed_cv, session, payload.candidate_id)
    if cv is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "CV du candidat non analysé : résumé impossible.")
    job = await run_in_threadpool(find_job, session, payload.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Offre non analysée : appeler d'abord /job-analysis/analyze.")
    return await summarize_application(cv, job, llm)


@router.post(
    "/cover-letter",
    response_model=CoverLetter,
    responses={
        404: {"description": "Offre jamais analysée"},
        422: {"description": "CV du candidat non analysé"},
    },
)
async def cover_letter(
    payload: ApplicationSummaryRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Brouillon de lettre de motivation (AI-APP-01), pour le candidat lui-même (gateway). Rien n'est enregistré."""
    cv = await run_in_threadpool(find_parsed_cv, session, payload.candidate_id)
    if cv is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Ajoutez votre CV pour générer une lettre.")
    job = await run_in_threadpool(find_job, session, payload.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cette offre n'est pas encore analysée : réessayez plus tard.")
    return await write_cover_letter(cv, job, llm)
