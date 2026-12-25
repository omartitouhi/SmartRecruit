"""Coaching du candidat. Le gateway réserve ces routes aux candidats et transmet leur identité dans X-Auth-User-Id."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel, CVParsingResult
from app.services.assistant_service import ChatAnswer, allow_message, answer
from app.services.coaching_service import (
    PracticeAnswer, PracticeFeedback, PracticeQuestions, ProgressionPlan, practice_feedback, progression_plan,
)
from app.services.cv_store import find_parsed_cv
from app.services.external_job_service import tracked_job
from app.services.interview_dialogue_service import (
    MAX_EXCHANGES, Difficulty, Exchange, InterviewType, NextQuestion, interview_plan, next_question,
)
from app.services.job_analysis_service import AnalyzedJob, find_job
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.local_models import VisionClient, get_vision_client
from app.services.platform_client import PlatformClient, PlatformError, get_platform_client
from app.services.practice_report_service import (
    PracticeReport, PracticeReportSummary, PracticeSession, delete_report, find_report, finish_session, list_reports,
)
from app.services.skill_gap_service import analyze_skill_gap

router = APIRouter(tags=["AI-COACH · Coaching candidat"])

CandidateId = Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")]


class PracticeRequest(CamelModel):
    job_id: uuid.UUID
    # Vrai : `job_id` est une offre d'un autre site, suivie par le candidat (AI-TRACK-02).
    external: bool = False
    type: InterviewType = InterviewType.MIXED
    difficulty: Difficulty = Difficulty.STANDARD


class NextQuestionRequest(PracticeRequest):
    exchanges: list[Exchange] = Field([], max_length=MAX_EXCHANGES)


class NextQuestionResponse(CamelModel):
    # None : l'entretien est fini.
    question: NextQuestion | None


class PracticeReportRequest(PracticeSession):
    job_id: uuid.UUID
    save: bool


class PracticeFeedbackRequest(CamelModel):
    job_id: uuid.UUID
    external: bool = False
    answers: list[PracticeAnswer] = Field(min_length=1, max_length=MAX_EXCHANGES)


class ChatRequest(CamelModel):
    job_id: uuid.UUID | None = None
    message: str = Field(min_length=1, max_length=1000)


async def practice_job(session: Session, platform: PlatformClient, job_id: uuid.UUID, external: bool) -> AnalyzedJob:
    """Offre de la plateforme, ou offre externe du candidat, lue avec son identité."""
    if not external:
        return await _job(session, job_id)
    try:
        return await tracked_job(platform, job_id)
    except PlatformError as exc:
        code = exc.status if exc.status and exc.status < 500 else status.HTTP_503_SERVICE_UNAVAILABLE
        raise HTTPException(code, str(exc)) from exc


async def _job(session: Session, job_id: uuid.UUID) -> AnalyzedJob:
    job = await run_in_threadpool(find_job, session, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cette offre n'est pas encore analysée : réessayez plus tard.")
    return job


async def _cv(session: Session, candidate_id: uuid.UUID) -> CVParsingResult:
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    if cv is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Déposez votre CV pour vous entraîner sur cette offre.")
    return cv


@router.post("/interview/practice", response_model=PracticeQuestions)
async def start_practice(
    payload: PracticeRequest,
    candidate_id: CandidateId,
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """Programme de 5 questions adapté à l'offre, au CV, au type et à la difficulté (AI-INT-02, AI-INT-04).

    Le client pose la première, puis demande chaque suivante à `/interview/practice/next`."""
    cv, job = await _cv(session, candidate_id), await practice_job(session, platform, payload.job_id, payload.external)
    return PracticeQuestions(questions=interview_plan(cv, job, payload.type, payload.difficulty))


@router.post("/interview/practice/next", response_model=NextQuestionResponse,
             responses={429: {"description": "Plus de 20 questions par minute"}})
async def ask_next(
    payload: NextQuestionRequest,
    candidate_id: CandidateId,
    vlm: VisionClient = Depends(get_vision_client),
    llm: OpenRouterClient = Depends(get_llm_client),
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """Question suivante, choisie d'après toutes les réponses données (AI-INT-04). L'échange n'est pas gardé."""
    if not allow_message(f"next:{candidate_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de réponses en peu de temps : attendez une minute.")
    cv, job = await _cv(session, candidate_id), await practice_job(session, platform, payload.job_id, payload.external)
    return NextQuestionResponse(
        question=await next_question(payload.exchanges, cv, job, payload.type, payload.difficulty, vlm, llm))


@router.post("/interview/practice/feedback", response_model=PracticeFeedback)
async def finish_practice(
    payload: PracticeFeedbackRequest,
    candidate_id: CandidateId,
    llm: OpenRouterClient = Depends(get_llm_client),
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """Retour par question et note globale. Rien n'est enregistré ni transmis au recruteur."""
    return await practice_feedback(payload.answers, await practice_job(session, platform, payload.job_id, payload.external), llm)


@router.post("/interview/practice/reports", response_model=PracticeReport)
async def create_report(
    payload: PracticeReportRequest,
    candidate_id: CandidateId,
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """Bilan et plan de correction (AI-INT-04) ; `save` : le candidat veut le garder. Jamais transmis au recruteur."""
    job = await practice_job(session, platform, payload.job_id, payload.external)
    return await run_in_threadpool(finish_session, session, candidate_id, payload, job, payload.save)


@router.get("/interview/practice/reports", response_model=list[PracticeReportSummary])
def reports(candidate_id: CandidateId, session: Session = Depends(get_session)):
    """Bilans enregistrés du candidat connecté, du plus récent au plus ancien."""
    return list_reports(session, candidate_id)


@router.get("/interview/practice/reports/{report_id}", response_model=PracticeReport)
def report(report_id: uuid.UUID, candidate_id: CandidateId, session: Session = Depends(get_session)):
    found = find_report(session, candidate_id, report_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ce bilan n'existe pas ou a été supprimé.")
    return found


@router.delete("/interview/practice/reports/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_report(report_id: uuid.UUID, candidate_id: CandidateId, session: Session = Depends(get_session)):
    delete_report(session, candidate_id, report_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/skill-gap/candidates/{candidate_id}/jobs/{job_id}/plan", response_model=ProgressionPlan)
async def plan(
    candidate_id: uuid.UUID,
    job_id: uuid.UUID,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Compétences manquantes par priorité, avec des pistes d'apprentissage (AI-REC-03)."""
    cv, job = await _cv(session, candidate_id), await _job(session, job_id)
    return progression_plan(job, (await analyze_skill_gap(cv, job, llm)).missing_skills)


@router.post("/assistant/chat", response_model=ChatAnswer, responses={429: {"description": "Plus de 20 messages par minute"}})
async def chat(
    payload: ChatRequest,
    candidate_id: CandidateId,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Réponse fondée sur l'offre affichée et le CV du candidat (AI-CHAT-01)."""
    if not allow_message(str(candidate_id)):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de messages : attendez une minute.")
    job = await run_in_threadpool(find_job, session, payload.job_id) if payload.job_id else None
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    return await answer(payload.message, job, cv, llm)
