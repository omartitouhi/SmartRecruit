import uuid

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.common import CamelModel
from app.services.cv_store import find_parsed_cvs
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.talent_search import TalentSearchResult, search_talents

router = APIRouter(prefix="/talent-search", tags=["AI-SEARCH · Recherche dans les CV"])


class TalentSearchRequest(CamelModel):
    query: str = Field(min_length=2, max_length=300)
    # Candidats que l'appelant a le droit de trouver, filtrés par user-service (BE-USER-06, BE-APP-09).
    candidate_ids: list[uuid.UUID] = Field(max_length=5000)
    limit: int = Field(100, ge=1, le=100)


@router.post("/rank", response_model=TalentSearchResult)
async def rank(
    payload: TalentSearchRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Profils les plus proches d'une description libre (AI-SEARCH-01), appelé par user-service ; fermé par le gateway."""
    cvs = await run_in_threadpool(find_parsed_cvs, session, payload.candidate_ids)
    return await search_talents(session, llm, payload.query, cvs, payload.limit)
