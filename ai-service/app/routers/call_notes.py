"""Notes d'un entretien en visio (AI-INT-06). Réservé à application-service : le gateway n'expose pas ces routes."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field

from app.schemas.common import CamelModel
from app.services.call_notes_service import CallDraft, Criterion, Passage, call_draft
from app.services.local_models import (
    MAX_AUDIO_SECONDS, SAMPLE_RATE, SpeechClient, VisionClient, get_speech_client, get_vision_client, read_wav,
)

router = APIRouter(prefix="/interview/live", tags=["AI-INT · Notes d'entretien"])

MAX_WAV_BYTES = MAX_AUDIO_SECONDS * SAMPLE_RATE * 2 + 1024


class CallNotesStatus(CamelModel):
    # Sans transcription, pas de notes.
    speech: bool


class SpokenPassage(CamelModel):
    text: str
    duration_seconds: float


class DraftRequest(CamelModel):
    job_title: str | None = Field(None, max_length=200)
    criteria: list[Criterion] = Field(min_length=1, max_length=20)
    passages: list[Passage] = Field(min_length=1, max_length=2000)


@router.get("/status", response_model=CallNotesStatus)
async def notes_status(speech: SpeechClient = Depends(get_speech_client)):
    return CallNotesStatus(speech=speech.configured)


@router.post("/transcribe", response_model=SpokenPassage, responses={
    413: {"description": "Plus de 3 minutes"}, 422: {"description": "Autre chose qu'un WAV PCM 16 bits mono 16 kHz"},
    502: {"description": "Transcription injoignable"}, 503: {"description": "Transcription non installée"}})
async def transcribe(request: Request, speech: SpeechClient = Depends(get_speech_client)):
    """Corps : WAV brut d'une seule personne. Le son est transcrit puis oublié."""
    if not speech.configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Transcription non installée.")
    audio = bytearray()
    async for chunk in request.stream():
        audio += chunk
        if len(audio) > MAX_WAV_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Passage trop long.")
    try:
        seconds, audible = await run_in_threadpool(read_wav, bytes(audio))
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Enregistrement illisible.") from exc
    return SpokenPassage(text=await speech.transcribe(bytes(audio)) if audible else "", duration_seconds=round(seconds, 1))


@router.post("/draft", response_model=CallDraft)
async def draft(payload: DraftRequest, vlm: VisionClient = Depends(get_vision_client)):
    """Résumé et passages par critère : ni note, ni recommandation. Rien n'est gardé."""
    return await call_draft(payload.passages, payload.criteria, payload.job_title, vlm)
