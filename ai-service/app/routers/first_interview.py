"""Premier entretien mené par l'IA (AI-INT-05). Réservé à application-service : le gateway n'expose pas ces routes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import Field

from app.schemas.common import CamelModel
from app.services.first_interview_service import InterviewNotes, Topic, Turn, follow_up_question, interview_notes
from app.services.local_models import VisionClient, get_vision_client

router = APIRouter(prefix="/interview/first", tags=["AI-INT · Premier entretien"])


class FollowUpRequest(CamelModel):
    job_title: str | None = Field(None, max_length=200)
    turns: list[Turn] = Field(min_length=1, max_length=3)
    other_questions: list[Annotated[str, Field(max_length=600)]] = Field([], max_length=10)


class FollowUpResponse(CamelModel):
    # None : la réponse suffit.
    question: str | None


class NotesRequest(CamelModel):
    job_title: str | None = Field(None, max_length=200)
    topics: list[Topic] = Field(min_length=1, max_length=10)


@router.post("/follow-up", response_model=FollowUpResponse)
async def follow_up(payload: FollowUpRequest, vlm: VisionClient = Depends(get_vision_client)):
    """Relance sur la dernière réponse. Rien n'est gardé."""
    return FollowUpResponse(question=await follow_up_question(payload.turns, payload.other_questions, payload.job_title, vlm))


@router.post("/notes", response_model=InterviewNotes)
async def notes(payload: NotesRequest, vlm: VisionClient = Depends(get_vision_client)):
    """Ce que les réponses contiennent, critère par critère : ni score, ni recommandation. Rien n'est gardé."""
    return await interview_notes(payload.topics, payload.job_title, vlm)
