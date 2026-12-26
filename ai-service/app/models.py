import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, LargeBinary, String, Text, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

_JSON = JSON().with_variant(JSONB(), "postgresql")


class ParsedCV(Base):
    """Résultat du parsing du CV d'un candidat (AI-CV-04) — un seul CV courant par candidat.

    Supprimé avec toutes les données du candidat sur demande RGPD (DATA_MODEL.md §4.6).
    """

    __tablename__ = "parsed_cvs"

    candidate_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    # SHA-256 du PDF : un CV identique déjà analysé n'est pas renvoyé au LLM.
    file_sha256: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict] = mapped_column(_JSON)
    parsed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class JobAnalysis(Base):
    """Analyse LLM d'une offre (AI-JOB-01), réutilisée par le matching, la
    recommandation et le skill gap. Remplacée à chaque nouvelle analyse de l'offre."""

    __tablename__ = "job_analyses"

    job_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str] = mapped_column(Text)
    result: Mapped[dict] = mapped_column(_JSON)
    analyzed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PracticeReportRow(Base):
    """Bilan d'une simulation d'entretien que le candidat a choisi de garder (AI-INT-04).

    Lisible par lui seul. Supprimé par lui, ou avec toutes ses données sur demande RGPD.
    """

    __tablename__ = "practice_reports"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    candidate_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    report: Mapped[dict] = mapped_column(_JSON)


class CareerPathRow(Base):
    """Métier visé par le candidat et étapes d'apprentissage faites (AI-CAREER-01). Lisible par lui seul.

    Supprimé par lui, ou avec toutes ses données sur demande RGPD.
    """

    __tablename__ = "career_paths"

    candidate_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    path: Mapped[dict] = mapped_column(_JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ImportedCv(Base):
    """CV importé par un recruteur (AI-IMPORT-01), sans compte sur la plateforme. Visible de son entreprise seulement.

    Le fichier n'est pas gardé. Supprimé par le recruteur, ou au bout de deux ans.
    """

    __tablename__ = "imported_cvs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    file_sha256: Mapped[str] = mapped_column(String(64))
    full_name: Mapped[str] = mapped_column(String(150))
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    result: Mapped[dict] = mapped_column(_JSON)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class CvEmbedding(Base):
    """Sens d'un CV sous forme de vecteur (AI-SEARCH-01), recalculé quand le CV ou le modèle change.

    Supprimé avec toutes les données du candidat sur demande RGPD.
    """

    __tablename__ = "cv_embeddings"

    candidate_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    model: Mapped[str] = mapped_column(String(200))
    text_sha256: Mapped[str] = mapped_column(String(64))
    # Nombres de 4 octets, vecteur de longueur 1.
    vector: Mapped[bytes] = mapped_column(LargeBinary)


class LlmCall(Base):
    """Un appel à OpenRouter (AI-USAGE-01) : combien il a consommé, pour quoi, jamais pour qui."""

    __tablename__ = "llm_calls"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    called_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    feature: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(100))
    failed: Mapped[bool] = mapped_column()
    prompt_tokens: Mapped[int] = mapped_column()
    completion_tokens: Mapped[int] = mapped_column()
    cost: Mapped[float] = mapped_column(Float)
