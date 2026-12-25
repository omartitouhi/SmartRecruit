"""Simulation d'entretien en vidéo (AI-INT-03). Mêmes règles d'accès que l'entraînement écrit : candidats seulement."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.routers.coaching import practice_job
from app.schemas.common import CamelModel
from app.services.assistant_service import allow_message
from app.services.local_models import (
    MAX_AUDIO_SECONDS, SAMPLE_RATE, SpeechClient, VisionClient, get_speech_client, get_vision_client, read_wav,
)
from app.services.platform_client import PlatformClient, get_platform_client
from app.services.video_practice_service import VideoAnswer, VideoFeedback, decode_frame, review_answer

router = APIRouter(prefix="/interview/practice/video", tags=["AI-INT · Simulation vidéo"])

CandidateId = Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")]

MAX_WAV_BYTES = MAX_AUDIO_SECONDS * SAMPLE_RATE * 2 + 1024


class VideoStatus(CamelModel):
    # interviewer : le modèle juge les réponses ; speech : les réponses orales sont transcrites.
    interviewer: bool
    speech: bool


class Transcript(CamelModel):
    text: str
    duration_seconds: float


class VideoAnswerRequest(VideoAnswer):
    job_id: uuid.UUID
    external: bool = False


def _limit(kind: str, candidate_id: uuid.UUID) -> None:
    if not allow_message(f"{kind}:{candidate_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de réponses en peu de temps : attendez une minute.")


@router.get("/status", response_model=VideoStatus)
async def video_status(vlm: VisionClient = Depends(get_vision_client), speech: SpeechClient = Depends(get_speech_client)):
    """Ce qui est installé ; sans rien, le candidat garde l'entraînement écrit."""
    return VideoStatus(interviewer=vlm.configured, speech=speech.configured)


@router.post("/transcribe", response_model=Transcript, responses={
    413: {"description": "Plus de 3 minutes"}, 422: {"description": "Autre chose qu'un WAV PCM 16 bits mono 16 kHz"},
    502: {"description": "Transcription injoignable"}, 503: {"description": "Transcription non installée"}})
async def transcribe(request: Request, candidate_id: CandidateId, speech: SpeechClient = Depends(get_speech_client)):
    """Corps : WAV brut. Le son est transcrit puis oublié."""
    if not speech.configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Transcription non installée : écrivez votre réponse.")
    _limit("speech", candidate_id)
    audio = bytearray()
    async for chunk in request.stream():
        audio += chunk
        if len(audio) > MAX_WAV_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Réponse trop longue : 3 minutes au plus.")
    try:
        seconds, audible = await run_in_threadpool(read_wav, bytes(audio))
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Enregistrement illisible.") from exc
    return Transcript(text=await speech.transcribe(bytes(audio)) if audible else "", duration_seconds=round(seconds, 1))


@router.post("/answer", response_model=VideoFeedback)
async def answer(
    payload: VideoAnswerRequest,
    candidate_id: CandidateId,
    vlm: VisionClient = Depends(get_vision_client),
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """Retour sur une réponse. La question suivante vient de `POST /interview/practice/next`, demandée en même temps."""
    _limit("video", candidate_id)
    if payload.frame:
        try:
            decode_frame(payload.frame)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Image illisible.") from exc
    return await review_answer(payload, await practice_job(session, platform, payload.job_id, payload.external), vlm)
