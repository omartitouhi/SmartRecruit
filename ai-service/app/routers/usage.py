from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_session
from app.services.llm_usage import UsageReport, report

router = APIRouter(prefix="/usage", tags=["AI-USAGE · Consommation de l'IA"])

MAX_DAYS = 366


@router.get("", response_model=UsageReport, responses={400: {"description": "Période invalide"}})
def usage(
    first: date | None = Query(default=None, alias="from"),
    last: date | None = Query(default=None, alias="to"),
    session: Session = Depends(get_session),
):
    """AI-USAGE-01 : appels, jetons et coût sur la période (les 30 derniers jours par défaut), par jour et par fonctionnalité.

    ADMIN seulement, filtré par la gateway. Les jours sont en UTC.
    """
    last = last or datetime.now(timezone.utc).date()
    first = first or last - timedelta(days=29)
    if not 0 <= (last - first).days < MAX_DAYS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Période invalide : un an au plus, dans l'ordre.")
    total, days, features = report(session, first, last)
    return UsageReport(llm=settings.llm_ready, model=settings.openrouter_model, total=total, days=days, features=features)
