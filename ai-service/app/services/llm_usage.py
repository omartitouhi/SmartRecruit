"""AI-USAGE-01 : ce que consomment les appels à OpenRouter, une ligne par appel, sans texte ni identifiant de personne."""

import logging
from contextvars import ContextVar
from datetime import date, datetime, time, timedelta, timezone

from pydantic import BaseModel
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_engine
from app.models import LlmCall

logger = logging.getLogger(__name__)

# Chemin de la requête en cours, posé par UsageMiddleware ou par la file de messages.
current_path: ContextVar[str] = ContextVar("llm_usage_path", default="")

# Du plus précis au plus général : le premier préfixe trouvé l'emporte.
_FEATURES = (
    ("/cv-parsing", "CV"),
    ("/cv-imports", "CV"),
    ("/job-analysis/", "OFFER_WRITING"),
    ("/salary", "OFFER_WRITING"),
    ("/job-analysis", "MATCHING"),
    ("/matching", "MATCHING"),
    ("/recommendation", "MATCHING"),
    ("/skill-gap", "MATCHING"),
    ("/interview/practice", "PRACTICE"),
    ("/interview", "INTERVIEW"),
    ("/external-jobs", "TRACKER"),
    ("/assistant", "ASSISTANT"),
    ("/copilot", "COPILOT"),
    ("/talent-search", "SEARCH"),
    ("/applications", "APPLICATION"),
    ("/cover-letter", "APPLICATION"),
)


class Usage(BaseModel):
    calls: int
    failures: int
    prompt_tokens: int
    completion_tokens: int
    # En crédits OpenRouter, soit des dollars.
    cost: float


class DayUsage(Usage):
    day: date


class FeatureUsage(Usage):
    feature: str


class UsageReport(BaseModel):
    llm: bool
    model: str
    total: Usage
    days: list[DayUsage]
    features: list[FeatureUsage]


def feature_of(path: str) -> str:
    path = path.removeprefix("/api/v1/ai")
    return next((feature for prefix, feature in _FEATURES if path.startswith(prefix)), "OTHER")


class UsageMiddleware:
    """ASGI pur : le contexte posé ici est celui de l'appel au LLM."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            current_path.set(scope["path"])
        await self.app(scope, receive, send)


def record_call(model: str, usage: dict | None, engine=None) -> None:
    """`usage` : celui de la réponse, `None` pour un appel en échec. Un compteur en panne ne fait jamais échouer l'appel."""
    counts = usage or {}
    try:
        with Session(engine or get_engine()) as session:
            session.add(LlmCall(called_at=datetime.now(timezone.utc), feature=feature_of(current_path.get()), model=model,
                                failed=usage is None, prompt_tokens=int(counts.get("prompt_tokens") or 0),
                                completion_tokens=int(counts.get("completion_tokens") or 0), cost=float(counts.get("cost") or 0)))
            session.commit()
    except (SQLAlchemyError, TypeError, ValueError) as exc:
        logger.warning("Consommation du LLM non enregistrée : %s", type(exc).__name__)


def report(session: Session, first: date, last: date) -> tuple[Usage, list[DayUsage], list[FeatureUsage]]:
    start = datetime.combine(first, time.min, timezone.utc)
    end = datetime.combine(last + timedelta(days=1), time.min, timezone.utc)
    figures = (func.count(), func.coalesce(func.sum(cast(LlmCall.failed, Integer)), 0), func.coalesce(func.sum(LlmCall.prompt_tokens), 0),
               func.coalesce(func.sum(LlmCall.completion_tokens), 0), func.coalesce(func.sum(LlmCall.cost), 0.0))
    period = (LlmCall.called_at >= start, LlmCall.called_at < end)

    def usage(row) -> dict:
        return dict(zip(("calls", "failures", "prompt_tokens", "completion_tokens", "cost"), row))

    total = Usage(**usage(session.execute(select(*figures).where(*period)).one()))
    day = func.date(LlmCall.called_at)
    days = [DayUsage(day=row[0], **usage(row[1:]))
            for row in session.execute(select(day, *figures).where(*period).group_by(day).order_by(day))]
    features = [FeatureUsage(feature=row[0], **usage(row[1:]))
                for row in session.execute(select(LlmCall.feature, *figures).where(*period).group_by(LlmCall.feature)
                                           .order_by(func.sum(LlmCall.cost).desc(), func.count().desc()))]
    return total, days, features
