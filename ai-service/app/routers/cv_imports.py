"""Import de CV en masse. Le gateway réserve ces routes aux recruteurs ; l'entreprise est lue avec leur identité signée."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import Field, field_validator
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.routers.cv_parsing import extract_text, read_cv
from app.schemas.common import CamelModel
from app.services import cv_import_service as imports
from app.services.cv_store import file_fingerprint
from app.services.cv_structuring_service import parse_cv_text
from app.services.job_analysis_service import AnalyzedJob, find_job
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.platform_client import PlatformClient, PlatformError, get_platform_client

router = APIRouter(prefix="/cv-imports", tags=["AI-IMPORT · Import de CV"])


class ImportResult(CamelModel):
    outcome: imports.ImportOutcome
    profile: imports.ImportedProfile


class ContactUpdate(CamelModel):
    full_name: str = Field(min_length=1, max_length=150)
    email: str | None = Field(None, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str | None = Field(None, max_length=40)

    @field_validator("full_name", "email", "phone", mode="before")
    @classmethod
    def strip(cls, value):
        return value.strip() or None if isinstance(value, str) else value


async def _read(call):
    try:
        return await call
    except PlatformError as exc:
        code = exc.status if exc.status and exc.status < 500 else status.HTTP_503_SERVICE_UNAVAILABLE
        raise HTTPException(code, str(exc)) from exc


async def my_company(platform: PlatformClient = Depends(get_platform_client)) -> uuid.UUID:
    return uuid.UUID((await _read(platform.users("/companies/me")))["id"])


def _found(row):
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ce CV importé n'existe plus.")
    return row


@router.post("", response_model=ImportResult, responses={409: {"description": "2 000 CV importés"}, 422: {"description": "Fichier illisible"}})
async def import_cv(
    file: UploadFile,
    company_id: uuid.UUID = Depends(my_company),
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Un CV (PDF, DOCX ou photo) -> un profil de l'entreprise. L'interface envoie un dossier fichier par fichier."""
    data = await read_cv(file)
    fingerprint = file_fingerprint(data)
    known = await run_in_threadpool(imports.find_same_file, session, company_id, fingerprint)
    if known:
        return ImportResult(outcome=imports.ImportOutcome.DUPLICATE, profile=imports.present(known))
    text = await extract_text(file, data)
    cv = await parse_cv_text(text, llm)
    name = file.filename or "cv"
    try:
        outcome, row = await run_in_threadpool(
            imports.save_import, session, company_id, name, fingerprint, imports.read_contact(text, name), cv)
    except imports.ImportFullError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"{imports.MAX_PER_COMPANY} CV importés au plus : supprimez ceux qui ne servent plus.") from exc
    return ImportResult(outcome=outcome, profile=imports.present(row))


async def _my_job(platform: PlatformClient, session: Session, company_id: uuid.UUID, job_id: uuid.UUID) -> AnalyzedJob:
    offer = await _read(platform.jobs(f"/{job_id}"))
    if offer.get("companyId") != str(company_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Cette offre n'appartient pas à votre entreprise.")
    job = await run_in_threadpool(find_job, session, job_id)
    if job is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "L'offre n'est pas encore analysée : réessayez dans un instant.")
    return job


@router.get("", response_model=list[imports.ImportedProfile])
async def list_all(
    jobId: uuid.UUID | None = None,  # noqa: N803
    company_id: uuid.UUID = Depends(my_company),
    platform: PlatformClient = Depends(get_platform_client),
    session: Session = Depends(get_session),
):
    """CV importés par l'entreprise ; avec `jobId`, classés pour cette offre par les règles du matching."""
    job = await _my_job(platform, session, company_id, jobId) if jobId else None
    return await run_in_threadpool(imports.list_imports, session, company_id, job)


@router.put("/{import_id}", response_model=imports.ImportedProfile)
def correct(import_id: uuid.UUID, payload: ContactUpdate, company_id: uuid.UUID = Depends(my_company),
            session: Session = Depends(get_session)):
    """Corrige le nom et les coordonnées lus dans le CV."""
    row = _found(imports.find_import(session, company_id, import_id))
    imports.update_contact(session, row, imports.Contact(**payload.model_dump()))
    return imports.present(row)


@router.delete("/{import_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(import_id: uuid.UUID, company_id: uuid.UUID = Depends(my_company), session: Session = Depends(get_session)):
    imports.delete_import(session, company_id, import_id)
