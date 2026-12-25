import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_session
from app.core.metrics import MATCH_REQUESTS, MATCH_SCORE
from pydantic import Field

from app.schemas.common import CamelModel, CandidateLanguage, CandidateSkill, MatchScore
from app.services.cv_store import find_parsed_cv
from app.services.job_analysis_service import find_job
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.matching_service import InsufficientDataError, score_match

router = APIRouter(prefix="/matching", tags=["IA-03 · Matching"])


class MatchRequest(CamelModel):
    # Identifiant du candidat dont le CV a été analysé et stocké (AI-CV-04).
    cv_id: uuid.UUID
    job_id: uuid.UUID
    # Compétences déclarées sur le profil avec leur niveau (BE-USER-10), transmises par application-service
    # (AI-MATCH-05). Absentes : seul le CV compte, comme avant.
    candidate_skills: list[CandidateSkill] | None = Field(None, max_length=100)
    # Langues du profil avec leur niveau CECRL (BE-USER-11), pour les offres avec langues requises (AI-MATCH-06).
    # Absentes : seules celles du CV comptent, niveau à confirmer.
    candidate_languages: list[CandidateLanguage] | None = Field(None, max_length=100)


@router.post(
    "/score",
    response_model=MatchScore,
    response_model_exclude_none=True,
    responses={
        404: {"description": "CV ou offre jamais analysé(e)"},
        422: {"description": "Données insuffisantes pour évaluer un seul critère"},
        502: {"description": "Échec du LLM ou réponse non conforme au schéma"},
        503: {"description": "LLM non configuré"},
    },
)
async def compute_match_score(
    payload: MatchRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Score de compatibilité CV/offre toujours accompagné d'une explication par critère (IA-03).

    Le LLM évalue chaque critère (AI-MATCH-01), le code calcule le score pondéré
    (AI-MATCH-02) et sa décomposition (AI-MATCH-03). Réponse sous 15 s
    (MATCHING_TIMEOUT_SECONDS). Offre aux compétences structurées (AI-MATCH-05) : chaque compétence pèse
    selon son poids, le niveau du candidat est comparé au niveau minimum, et une compétence obligatoire
    absente plafonne le score à 49 (`cappedAt`, `missingMandatorySkills`). Offre avec langues
    requises (AI-MATCH-06) : un 4e critère « Langues » est calculé par le code. La réponse nomme le moteur qui a
    produit le score (AI-FAIR-01 : `engine`, `model`, `computedAt`). Aucune décision de recrutement n'est automatisée :
    le score est un outil d'aide à la décision.
    """
    cv = await run_in_threadpool(find_parsed_cv, session, payload.cv_id)
    if cv is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aucun CV analysé pour ce candidat.")
    job = await run_in_threadpool(find_job, session, payload.job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Offre non analysée : appeler d'abord /job-analysis/analyze.")

    engine = settings.ai_engine
    try:
        result = await score_match(cv, job, llm, payload.candidate_skills, payload.candidate_languages)
    except InsufficientDataError as exc:
        MATCH_REQUESTS.labels(engine=engine, outcome="insufficient_data").inc()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except Exception:
        MATCH_REQUESTS.labels(engine=engine, outcome="error").inc()
        raise
    MATCH_REQUESTS.labels(engine=engine, outcome="success").inc()
    MATCH_SCORE.observe(result.score)
    return result.model_copy(update={
        "engine": engine,
        "model": llm.model if engine == "llm" else None,
        "computed_at": datetime.now(timezone.utc),
    })
