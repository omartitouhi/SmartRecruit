"""Offres trouvées sur d'autres sites. Le gateway réserve cette route aux candidats."""

import uuid
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import Field, model_validator

from app.schemas.common import CamelModel
from app.services.assistant_service import allow_message
from app.services.external_job_service import ExternalJob, read_page, read_text, site_name
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.web_page import PageError, fetch_page

router = APIRouter(prefix="/external-jobs", tags=["AI-TRACK · Offres externes"])


class ReadRequest(CamelModel):
    """`text` passe avant `url` : quand la page ne se lit pas, le candidat colle l'offre et garde son lien."""

    url: str | None = Field(None, max_length=2000, pattern=r"^[hH][tT][tT][pP][sS]?://\S+$")
    text: str | None = Field(None, min_length=30, max_length=30_000)

    @model_validator(mode="after")
    def one_source(self):
        if not self.url and not self.text:
            raise ValueError("donnez un lien ou le texte de l'offre")
        return self


def page_transport() -> httpx.AsyncBaseTransport | None:
    """Dépendance FastAPI (surchargée dans les tests)."""
    return None


@router.post("/read", response_model=ExternalJob, responses={
    422: {"description": "Page illisible : demander le texte au candidat"}, 429: {"description": "Plus de 20 offres par minute"}})
async def read(
    payload: ReadRequest,
    candidate_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    llm: OpenRouterClient = Depends(get_llm_client),
    transport: httpx.AsyncBaseTransport | None = Depends(page_transport),
):
    """Lien ou texte d'une offre -> champs à relire (AI-TRACK-01). Rien n'est enregistré."""
    if not allow_message(f"external-job:{candidate_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop d'offres en peu de temps : attendez une minute.")
    if payload.text:
        found = await read_text(payload.text, llm)
        return found.model_copy(update={"url": payload.url, "source": site_name(payload.url)})
    try:
        found = await read_page(await fetch_page(payload.url, transport), llm)
    except PageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{exc} Copiez le texte de l'offre et collez-le ici.") from exc
    return found.model_copy(update={"url": payload.url})
