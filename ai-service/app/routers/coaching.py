"""Coaching du candidat. Le gateway réserve ces routes aux candidats et transmet leur identité dans X-Auth-User-Id."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel, CVParsingResult
from app.services.assistant_service import ChatAnswer, allow_message, answer
from app.services.coaching_service import (
    PracticeAnswer, PracticeFeedback, PracticeQuestions, ProgressionPlan, practice_feedback, practice_questions,
    progression_plan,
)
from app.services.cv_store import find_parsed_cv
from app.services.job_analysis_service import AnalyzedJob, find_job
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.skill_gap_service import analyze_skill_gap

router = APIRouter(tags=["AI-COACH · Coaching candidat"])

CandidateId = Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")]


class PracticeRequest(CamelModel):
    job_id: uuid.UUID


class PracticeFeedbackRequest(PracticeRequest):
    answers: list[PracticeAnswer] = Field(min_length=1, max_length=10)


class ChatRequest(CamelModel):
    job_id: uuid.UUID | None = None
    message: str = Field(min_length=1, max_length=1000)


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
async def start_practice(payload: PracticeRequest, candidate_id: CandidateId, session: Session = Depends(get_session)):
    """5 questions adaptées à l'offre et au CV (AI-INT-02) ; le client les pose une par une."""
    return practice_questions(await _cv(session, candidate_id), await _job(session, payload.job_id))


@router.post("/interview/practice/feedback", response_model=PracticeFeedback)
async def finish_practice(
    payload: PracticeFeedbackRequest,
    candidate_id: CandidateId,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Retour par question et note globale. Rien n'est enregistré ni transmis au recruteur."""
    return await practice_feedback(payload.answers, await _job(session, payload.job_id), llm)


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
