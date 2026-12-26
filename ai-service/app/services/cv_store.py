import hashlib
import uuid
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models import CareerPathRow, CvEmbedding, ParsedCV, PracticeReportRow
from app.schemas.common import CVParsingResult


def file_fingerprint(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def find_parsed_cv(session: Session, candidate_id: uuid.UUID) -> CVParsingResult | None:
    stored = session.get(ParsedCV, candidate_id)
    return CVParsingResult.model_validate(stored.result) if stored else None


def export_candidate_data(session: Session, candidate_id: uuid.UUID) -> dict:
    """Données IA du candidat pour l'export RGPD (BE-USER-05) : CV analysé, date d'analyse, bilans de simulation
    et parcours de carrière.

    Le fichier lui-même n'est jamais conservé ici (seule son empreinte, non exportée).
    """
    reports = session.query(PracticeReportRow).filter(PracticeReportRow.candidate_id == candidate_id)
    practice = [{"id": str(row.id), **row.report} for row in reports.order_by(PracticeReportRow.created_at.desc())]
    career = session.get(CareerPathRow, candidate_id)
    private = {"practiceReports": practice, "careerPath": career.path if career else None}
    stored = session.get(ParsedCV, candidate_id)
    if stored is None:
        return {"parsedCv": None, "parsedAt": None, **private}
    parsed = CVParsingResult.model_validate(stored.result).model_dump(mode="json", by_alias=True)
    return {"parsedCv": parsed, "parsedAt": stored.parsed_at.isoformat(), **private}


def find_parsed_cvs(session: Session, candidate_ids: list[uuid.UUID]) -> dict[uuid.UUID, CVParsingResult]:
    """CV analysés des candidats demandés ; ceux sans CV analysé sont absents du résultat."""
    if not candidate_ids:
        return {}
    rows = session.query(ParsedCV).filter(ParsedCV.candidate_id.in_(set(candidate_ids)))
    return {row.candidate_id: CVParsingResult.model_validate(row.result) for row in rows}


def find_cached_result(session: Session, candidate_id: uuid.UUID, fingerprint: str) -> CVParsingResult | None:
    """Résultat déjà stocké pour ce candidat ET ce fichier exact, sinon None."""
    stored = session.get(ParsedCV, candidate_id)
    if stored is None or stored.file_sha256 != fingerprint:
        return None
    return CVParsingResult.model_validate(stored.result)


def save_parsed_cv(
    session: Session, candidate_id: uuid.UUID, fingerprint: str, result: CVParsingResult
) -> None:
    """Enregistre (ou remplace) le CV courant du candidat."""
    session.merge(ParsedCV(
        candidate_id=candidate_id,
        file_sha256=fingerprint,
        result=result.model_dump(mode="json", by_alias=True),
        parsed_at=datetime.now(timezone.utc),
    ))
    session.commit()


def delete_candidate_data(session: Session, candidate_id: uuid.UUID) -> None:
    """Effacement RGPD (DATA_MODEL.md §4.6) — idempotent."""
    session.query(ParsedCV).filter(ParsedCV.candidate_id == candidate_id).delete()
    session.query(CvEmbedding).filter(CvEmbedding.candidate_id == candidate_id).delete()
    session.query(PracticeReportRow).filter(PracticeReportRow.candidate_id == candidate_id).delete()
    session.query(CareerPathRow).filter(CareerPathRow.candidate_id == candidate_id).delete()
    session.commit()
