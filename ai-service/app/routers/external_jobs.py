"""Offres trouvées sur d'autres sites. Le gateway réserve cette route aux candidats."""

import uuid
from collections.abc import Awaitable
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
from app.services.cover_letter_service import CoverLetter, matched_skills, write_cover_letter
from app.services.cv_store import find_parsed_cv
from app.services.external_job_service import ExternalJob, as_job, read_page, read_text, site_name, tracked_job
from app.services.job_analysis_service import AnalyzedJob, list_jobs
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.matching_service import InsufficientDataError, score_match
from app.services.offer_warnings import OfferWarning, warnings_of
from app.services.platform_client import PlatformClient, PlatformError, get_platform_client
from app.services.salary_service import SalaryRequest, estimate_salary
from app.services.skill_gap_service import analyze_skill_gap
from app.services.tracked_help_service import (
    AdaptedCV, DraftMessage, MessageKind, Negotiation, adapt_cv, negotiate, signature_of, write_message)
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
        return checked(found.model_copy(update={"url": payload.url, "source": site_name(payload.url)}))
    try:
        found = await read_page(await fetch_page(payload.url, transport), llm)
    except PageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{exc} Copiez le texte de l'offre et collez-le ici.") from exc
    return checked(found.model_copy(update={"url": payload.url}))


def checked(found: ExternalJob) -> ExternalJob:
    return found.model_copy(update={"warnings": warnings_of(found.description, found.salary)})


# ───── CV du candidat et offre suivie (AI-TRACK-03, AI-TRACK-04) ─────


class ExternalMatch(CamelModel):
    """`missingSkills` : compétences de l'offre absentes du CV."""

    match: MatchScore
    missing_skills: list[str]


async def _platform[T](reading: Awaitable[T]) -> T:
    try:
        return await reading
    except PlatformError as exc:
        code = exc.status if exc.status and exc.status < 500 else status.HTTP_503_SERVICE_UNAVAILABLE
        raise HTTPException(code, str(exc)) from exc


async def read_offer(platform: PlatformClient, tracked_id: uuid.UUID) -> AnalyzedJob:
    return await _platform(tracked_job(platform, tracked_id))


def _limit(candidate_id: uuid.UUID) -> None:
    if not allow_message(f"external-cv:{candidate_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de demandes en peu de temps : attendez une minute.")


async def cv_and_offer(
    tracked_id: uuid.UUID,
    candidate_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
) -> tuple[CVParsingResult, AnalyzedJob]:
    _limit(candidate_id)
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


@router.post("/{tracked_id}/cv", response_model=AdaptedCV, responses=_ERRORS)
async def adapted_cv(found: CVAndOffer, platform: PlatformClient = Depends(get_platform_client), llm: OpenRouterClient = Depends(get_llm_client)):
    """Titre, profil et ordre des compétences du CV pour cette offre (AI-TRACK-05), à relire. Rien n'est ajouté au parcours ni enregistré."""
    return await adapt_cv(*found, await _platform(platform.users("/candidates/me")), llm)


# ───── Suivi de l'offre (AI-TRACK-06 à 08) ─────


class MessageRequest(CamelModel):
    """`contactId` : destinataire, parmi les contacts de l'offre ; sans lui, une formule d'appel générale."""

    kind: MessageKind
    contact_id: uuid.UUID | None = None


async def tracked_offer(
    tracked_id: uuid.UUID,
    platform: PlatformClient = Depends(get_platform_client),
) -> dict:
    return await _platform(platform.applications(f"/tracked/{tracked_id}"))


TrackedOffer = Annotated[dict, Depends(tracked_offer)]


async def own_skills(session: Session, candidate_id: uuid.UUID, job: AnalyzedJob) -> list[str]:
    """Compétences de l'offre que le CV contient ; aucune sans CV analysé."""
    cv = await run_in_threadpool(find_parsed_cv, session, candidate_id)
    return matched_skills(cv, job) if cv else []


@router.post("/{tracked_id}/message", response_model=DraftMessage, responses=_ERRORS)
async def message(
    tracked_id: uuid.UUID, payload: MessageRequest, stored: TrackedOffer, candidate_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    platform: PlatformClient = Depends(get_platform_client), session: Session = Depends(get_session), llm: OpenRouterClient = Depends(get_llm_client),
):
    """Brouillon de message au recruteur (AI-TRACK-06). Rien n'est envoyé : le candidat le relit et l'envoie lui-même."""
    _limit(candidate_id)
    contact = next((c["name"] for c in stored.get("contacts") or [] if c["id"] == str(payload.contact_id)), None)
    try:
        signature = signature_of(await platform.users("/candidates/me"))
    except PlatformError:
        signature = ""  # Sans profil, le candidat signe lui-même.
    skills = await own_skills(session, candidate_id, as_job(tracked_id, stored))
    return await write_message(payload.kind, stored, contact, signature, skills, llm)


@router.post("/{tracked_id}/warnings", response_model=list[OfferWarning], responses=_ERRORS)
async def warnings(stored: TrackedOffer):
    """Signes d'une offre douteuse (AI-TRACK-07), avec le passage qui les explique. Une liste vide ne garantit rien."""
    return warnings_of(stored.get("description") or "", stored.get("salary"))


@router.post("/{tracked_id}/negotiation", response_model=Negotiation, responses=_ERRORS)
async def negotiation(
    tracked_id: uuid.UUID, stored: TrackedOffer, candidate_id: Annotated[uuid.UUID, Header(alias="X-Auth-User-Id")],
    platform: PlatformClient = Depends(get_platform_client), session: Session = Depends(get_session),
):
    """Arguments pour négocier une offre reçue (AI-TRACK-08), tirés du suivi, du CV et des salaires de la plateforme."""
    if not stored.get("receivedOffer"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Notez d'abord ce que l'employeur propose.")
    others = [o for o in await _platform(platform.applications("/tracked")) if o["id"] != str(tracked_id) and o["status"] == "OFFER"]
    job = as_job(tracked_id, stored)
    market = None
    if job.analysis.required_skills:
        request = SalaryRequest(skills=job.analysis.required_skills[:50], city=stored.get("location"), experience_level=job.analysis.experience_level)
        market = estimate_salary(request, await run_in_threadpool(list_jobs, session))
    return negotiate(stored, others, await own_skills(session, candidate_id, job), market)
