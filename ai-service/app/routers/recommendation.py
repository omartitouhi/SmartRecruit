import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import (
    CamelModel, CandidatePreferences, CandidateRecommendationResult, RecommendationResult,
)
from app.services.cv_store import find_parsed_cv, find_parsed_cvs
from app.services.job_analysis_service import find_job, list_jobs
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.recommendation_service import recommend_jobs
from app.services.rules_match import recommend_candidates_rules

router = APIRouter(prefix="/recommendation", tags=["IA-04 · Recommandation"])


@router.get(
    "/candidates/{candidate_id}/jobs",
    response_model=RecommendationResult,
    response_model_exclude_none=True,
    responses={
        502: {"description": "Échec du LLM ou réponse non conforme au schéma"},
        503: {"description": "LLM non configuré"},
    },
)
async def recommend_jobs_for_candidate(
    candidate_id: uuid.UUID,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Offres pertinentes classées par le LLM pour un candidat (AI-REC-01), 10 au plus.

    Contrat DATA_MODEL.md §4.7 (consommé par job-service, BE-REC-01). Candidat sans
    CV analysé ou aucune offre analysée : liste vide. Les offres connues sont celles
    passées par /job-analysis/analyze ; job-service ne garde que les offres PUBLISHED.
    """
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    if cv is None:
        return RecommendationResult(recommendations=[])
    jobs = await run_in_threadpool(list_jobs, session)
    return await recommend_jobs(cv, jobs, llm)


class JobRecommendationRequest(CamelModel):
    # Préférences du candidat (BE-USER-13), lues par job-service sur user-service ; absentes = aucune.
    preferences: CandidatePreferences | None = None


@router.post(
    "/candidates/{candidate_id}/jobs",
    response_model=RecommendationResult,
    response_model_exclude_none=True,
    responses={
        502: {"description": "Échec du LLM ou réponse non conforme au schéma"},
        503: {"description": "LLM non configuré"},
    },
)
async def recommend_jobs_with_preferences(
    candidate_id: uuid.UUID,
    payload: JobRecommendationRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Comme le GET, en tenant compte des préférences du candidat (AI-REC-05).

    Contrat, mode de travail ou ville incompatibles : offre exclue (une autre ville reste proposée,
    pénalisée, si le candidat accepte de déménager) ; salaire sous 80 % du salaire attendu : score
    × 0,6 ; chaque recommandation porte ses raisons dans `preferenceNotes`. Sans préférence : identique au GET.
    """
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    if cv is None:
        return RecommendationResult(recommendations=[])
    jobs = await run_in_threadpool(list_jobs, session)
    return await recommend_jobs(cv, jobs, llm, payload.preferences)


class CandidateRecommendationRequest(CamelModel):
    job_id: uuid.UUID
    # Candidats opt-in de la CVthèque, filtrés en amont par le backend (BE-USER-06).
    candidate_ids: list[uuid.UUID] = Field(max_length=5000)


@router.post(
    "/candidates",
    response_model=CandidateRecommendationResult,
    responses={404: {"description": "Offre jamais analysée"}},
)
def recommend_candidates_for_job(
    payload: CandidateRecommendationRequest,
    session: Session = Depends(get_session),
):
    """Les 20 candidats les plus compatibles avec une offre, score décroissant, avec explication (AI-REC-04).

    Contrat DATA_MODEL.md §4.8 (consommé par job-service, BE-REC-02). Classement déterministe
    par le moteur à règles (même score que le matching), sans appel LLM : rapide et gratuit
    quelle que soit la taille de la CVthèque. Candidats sans CV analysé : ignorés.
    """
    job = find_job(session, payload.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Offre non analysée : appeler d'abord /job-analysis/analyze.")
    return recommend_candidates_rules(job, find_parsed_cvs(session, payload.candidate_ids))
