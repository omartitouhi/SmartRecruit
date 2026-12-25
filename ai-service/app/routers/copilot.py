"""Copilote des recruteurs. Le gateway réserve ces routes aux recruteurs et transmet leur identité signée."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel
from app.services.assistant_service import allow_message
from app.services.copilot_service import CopilotAnswer, CopilotStatus, Turn, ask_copilot, copilot_status
from app.services.copilot_tools import Source, Toolbox
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.platform_client import PlatformClient, PlatformError, get_platform_client

router = APIRouter(prefix="/copilot", tags=["AI-COPILOT · Copilote des recruteurs"])


class CopilotRequest(CamelModel):
    message: str = Field(min_length=1, max_length=1000)
    # Offre de la page affichée.
    job_id: uuid.UUID | None = None
    history: list[Turn] = Field([], max_length=10)
    # Sources déjà affichées : elles redonnent un sens aux références des tours précédents. Elles n'ouvrent aucun droit.
    known: list[Source] = Field([], max_length=200)


@router.get("/status", response_model=CopilotStatus)
def read_status():
    """Moteur du copilote ; `limitation` dit ce qui manque pour les conversations libres."""
    return copilot_status()


@router.post("/chat", response_model=CopilotAnswer, responses={429: {"description": "Plus de 20 messages par minute"}})
async def chat(
    payload: CopilotRequest,
    recruiter_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    platform: PlatformClient = Depends(get_platform_client),
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Réponse avec ses sources, et actions à confirmer (AI-COPILOT-01). La conversation n'est pas gardée."""
    if not allow_message(f"copilot:{recruiter_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de messages : attendez une minute.")
    box = Toolbox(platform, session, llm, sources={source.ref: source for source in payload.known})
    try:
        return await ask_copilot(payload.message, payload.history, str(payload.job_id) if payload.job_id else None, box)
    except PlatformError as exc:
        code = exc.status if exc.status and exc.status < 500 else status.HTTP_503_SERVICE_UNAVAILABLE
        raise HTTPException(code, str(exc)) from exc
