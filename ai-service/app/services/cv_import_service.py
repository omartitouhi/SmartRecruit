"""Import de CV en masse (AI-IMPORT-01) : un profil par CV reçu par l'entreprise, sans doublon, classé pour une offre.

Les coordonnées sont lues par règles dans l'en-tête du CV et le recruteur peut les corriger. Le classement suit les règles du
matching, sans LLM : il reste immédiat et gratuit, quel que soit le nombre de CV.
"""

import re
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from enum import StrEnum
from pathlib import PurePath

from sqlalchemy.orm import Session

from app.models import ImportedCv
from app.schemas.common import CamelModel, CVParsingResult
from app.services.grounding import fold
from app.services.job_analysis_service import AnalyzedJob
from app.services.rules_match import rules_scores, skill_gap_rules

KEPT_FOR = timedelta(days=730)
MAX_PER_COMPANY = 2000

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE = re.compile(r"(?<![\w/.-])(?:\+|00)?\d(?:[ .()-]{0,2}\d){7,13}(?![\w/-])")
_NAME = re.compile(r"[^\W\d_][^\W\d_'’.-]*(?: [^\W\d_][^\W\d_'’.-]*){1,3}")
_NOT_A_NAME = re.compile(
    r"\b(?:cv|curriculum|vitae|resume|profil|profile|contact|developpeu\w*|developer|ingenieu\w*|engineer|chef\w*|manager|"
    r"responsable|technicien\w*|consultant\w*|comptable|assistant\w*|stagiaire|etudiant\w*|directeur|directrice|data|analyst\w*|"
    r"commercial\w*|designer|experiences?|professionnel\w*|formations?|competences?|rue|avenue|tunis|tunisie|tunisia|france|paris)\b"
)
_NOISE_IN_FILE_NAME = re.compile(r"\b(?:cv|curriculum|vitae|resume|final|version|copie|copy|scan|fr|en|v?\d+)\b", re.IGNORECASE)


class ImportOutcome(StrEnum):
    CREATED = "CREATED"
    # Même adresse e-mail : le CV le plus récent remplace l'ancien.
    UPDATED = "UPDATED"
    # Fichier identique déjà importé : rien ne change.
    DUPLICATE = "DUPLICATE"


class Contact(CamelModel):
    full_name: str
    email: str | None = None
    phone: str | None = None


class ImportedProfile(Contact):
    id: uuid.UUID
    file_name: str
    imported_at: datetime
    headline: str | None
    # Un autre CV importé porte le même nom : à vérifier par le recruteur.
    same_name: bool = False
    cv: CVParsingResult
    # Pour l'offre demandée ; absents sans offre, ou si rien n'est comparable.
    score: float | None = None
    matched_skills: list[str] = []
    missing_skills: list[str] = []


class ImportFullError(Exception):
    """L'entreprise a atteint MAX_PER_COMPANY."""


def _name_from_file(file_name: str) -> str:
    words = _NOISE_IN_FILE_NAME.sub(" ", re.sub(r"[_\-.()\[\]]+", " ", PurePath(file_name).stem))
    return " ".join(words.split()).title()[:150] or "Nom à compléter"


def read_contact(text: str, file_name: str) -> Contact:
    """Nom, e-mail et téléphone écrits dans le CV ; sans nom lisible en tête, celui du fichier."""
    email = _EMAIL.search(text)
    phones = (m.group(0).strip() for m in _PHONE.finditer(text))
    # « 2019 - 2021 » a la forme d'un numéro.
    phone = next((p for p in phones if not re.fullmatch(r"(?:19|20)\d{2}\D+(?:19|20)\d{2}", p)), None)
    lines = [" ".join(line.split()) for line in text.splitlines() if line.strip()][:8]
    name = next((line for line in lines if _NAME.fullmatch(line) and not _NOT_A_NAME.search(fold(line))), None)
    if name and name.isupper():
        name = name.title()
    return Contact(full_name=(name or _name_from_file(file_name))[:150], email=email.group(0).lower()[:254] if email else None, phone=phone)


def _of_company(session: Session, company_id: uuid.UUID):
    return session.query(ImportedCv).filter(ImportedCv.company_id == company_id)


def find_same_file(session: Session, company_id: uuid.UUID, fingerprint: str) -> ImportedCv | None:
    return _of_company(session, company_id).filter(ImportedCv.file_sha256 == fingerprint).first()


def save_import(
    session: Session, company_id: uuid.UUID, file_name: str, fingerprint: str, contact: Contact, cv: CVParsingResult
) -> tuple[ImportOutcome, ImportedCv]:
    session.query(ImportedCv).filter(ImportedCv.imported_at < datetime.now(timezone.utc) - KEPT_FOR).delete()
    known = _of_company(session, company_id).filter(ImportedCv.email == contact.email).first() if contact.email else None
    if known is None and _of_company(session, company_id).count() >= MAX_PER_COMPANY:
        raise ImportFullError
    row = known or ImportedCv(id=uuid.uuid4(), company_id=company_id, full_name=contact.full_name, email=contact.email)
    row.phone = contact.phone or row.phone
    row.file_name = file_name[-255:]
    row.file_sha256 = fingerprint
    row.result = cv.model_dump(mode="json", by_alias=True)
    row.imported_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    return (ImportOutcome.UPDATED if known else ImportOutcome.CREATED), row


def present(row: ImportedCv, job: AnalyzedJob | None = None, same_name: bool = False) -> ImportedProfile:
    cv = CVParsingResult.model_validate(row.result)
    scores = rules_scores(cv, job) if job else None
    missing = skill_gap_rules(cv, job) if job else []
    latest = max(cv.experiences, key=lambda e: (e.end_date is None, e.end_date or e.start_date, e.start_date), default=None)
    return ImportedProfile(
        id=row.id, full_name=row.full_name, email=row.email, phone=row.phone, file_name=row.file_name, imported_at=row.imported_at,
        headline=latest.title if latest else None, same_name=same_name, cv=cv, score=scores[0] if scores else None,
        matched_skills=[s for s in job.analysis.required_skills if s not in missing] if job else [], missing_skills=missing,
    )


def list_imports(session: Session, company_id: uuid.UUID, job: AnalyzedJob | None) -> list[ImportedProfile]:
    """Les plus récents d'abord ou, pour une offre, les plus proches d'abord."""
    since = datetime.now(timezone.utc) - KEPT_FOR
    rows = _of_company(session, company_id).filter(ImportedCv.imported_at >= since).order_by(ImportedCv.imported_at.desc()).all()
    names = Counter(fold(row.full_name) for row in rows)
    profiles = [present(row, job, names[fold(row.full_name)] > 1) for row in rows]
    return sorted(profiles, key=lambda p: -1.0 if p.score is None else p.score, reverse=True) if job else profiles


def find_import(session: Session, company_id: uuid.UUID, import_id: uuid.UUID) -> ImportedCv | None:
    return _of_company(session, company_id).filter(ImportedCv.id == import_id).first()


def update_contact(session: Session, row: ImportedCv, contact: Contact) -> None:
    row.full_name, row.email, row.phone = contact.full_name, contact.email, contact.phone
    session.commit()


def delete_import(session: Session, company_id: uuid.UUID, import_id: uuid.UUID) -> None:
    _of_company(session, company_id).filter(ImportedCv.id == import_id).delete()
    session.commit()
