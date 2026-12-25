"""Offres trouvées sur d'autres sites. Le gateway réserve cette route aux candidats."""

import uuid
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field, model_validator
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_session
from app.schemas.common import CamelModel, CVParsingResult, MatchScore
from app.services.assistant_service import allow_message
from app.services.cover_letter_service import CoverLetter, write_cover_letter
from app.services.cv_store import find_parsed_cv
from app.services.external_job_service import ExternalJob, read_page, read_text, site_name, tracked_job
from app.services.job_analysis_service import AnalyzedJob
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.matching_service import InsufficientDataError, score_match
from app.services.platform_client import PlatformClient, PlatformError, get_platform_client
from app.services.skill_gap_service import analyze_skill_gap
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


# ───── CV du candidat et offre suivie (AI-TRACK-03, AI-TRACK-04) ─────


class ExternalMatch(CamelModel):
    """`missingSkills` : compétences de l'offre absentes du CV."""

    match: MatchScore
    missing_skills: list[str]


async def read_offer(platform: PlatformClient, tracked_id: uuid.UUID) -> AnalyzedJob:
    try:
        return await tracked_job(platform, tracked_id)
    except PlatformError as exc:
        code = exc.status if exc.status and exc.status < 500 else status.HTTP_503_SERVICE_UNAVAILABLE
        raise HTTPException(code, str(exc)) from exc


async def cv_and_offer(
    tracked_id: uuid.UUID,
    candidate_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
) -> tuple[CVParsingResult, AnalyzedJob]:
    if not allow_message(f"external-cv:{candidate_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de demandes en peu de temps : attendez une minute.")
    # Avant le CV : 404 pour l'offre d'un autre, que le candidat ait un CV ou non.
    job = await read_offer(platform, tracked_id)
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    if cv is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Ajoutez votre CV à votre profil : il n'a pas encore été analysé.")
    return cv, job


CVAndOffer = Annotated[tuple[CVParsingResult, AnalyzedJob], Depends(cv_and_offer)]
_ERRORS = {404: {"description": "Offre suivie par un autre candidat, ou supprimée"}, 422: {"description": "CV non analysé"},
           429: {"description": "Plus de 20 demandes par minute"}}


@router.post("/{tracked_id}/match", response_model=ExternalMatch, response_model_exclude_none=True, responses=_ERRORS)
async def match(found: CVAndOffer, llm: OpenRouterClient = Depends(get_llm_client)):
    """Compatibilité du CV avec une offre d'un autre site (AI-TRACK-03) : le même calcul que pour une offre de la plateforme.
    Pour le candidat seul, rien n'est enregistré."""
    cv, job = found
    try:
        score = await score_match(cv, job, llm)
    except InsufficientDataError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    gap = await analyze_skill_gap(cv, job, llm)
    return ExternalMatch(match=score.model_copy(update={"engine": settings.ai_engine}), missing_skills=gap.missing_skills)


@router.post("/{tracked_id}/cover-letter", response_model=CoverLetter, responses=_ERRORS)
async def cover_letter(found: CVAndOffer, llm: OpenRouterClient = Depends(get_llm_client)):
    """Brouillon de lettre pour une offre d'un autre site (AI-TRACK-04), sans expérience inventée. Rien n'est enregistré."""
    return await write_cover_letter(*found, llm)
