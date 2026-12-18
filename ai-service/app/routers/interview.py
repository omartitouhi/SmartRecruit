import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel
from app.services.cv_store import find_parsed_cv
from app.services.interview_questions_service import InterviewQuestionsResult, generate_interview_questions
from app.services.job_analysis_service import find_job
from app.services.llm_client import OpenRouterClient, get_llm_client

router = APIRouter(prefix="/interview", tags=["AI-INT · Entretien"])


class InterviewQuestionsRequest(CamelModel):
    candidate_id: uuid.UUID
    job_id: uuid.UUID


@router.post(
    "/questions",
    response_model=InterviewQuestionsResult,
    responses={
        404: {"description": "Offre jamais analysée"},
        422: {"description": "CV du candidat non analysé"},
        502: {"description": "Échec du LLM lors du calcul des compétences manquantes"},
        503: {"description": "LLM non configuré (moteur llm)"},
    },
)
async def interview_questions(
    payload: InterviewQuestionsRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """8 à 10 questions d'entretien personnalisées, groupées par catégorie (AI-INT-01).

    Au moins une question par compétence manquante (skill gap). Réservé aux recruteurs (filtre du gateway).
    Aide à la préparation : le recruteur reste libre de ses questions.
    """
    cv = await run_in_threadpool(find_parsed_cv, session, payload.candidate_id)
    if cv is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "CV du candidat non analysé : impossible de préparer des questions personnalisées.")
    job = await run_in_threadpool(find_job, session, payload.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Offre non analysée : appeler d'abord /job-analysis/analyze.")
    return await generate_interview_questions(cv, job, llm)
