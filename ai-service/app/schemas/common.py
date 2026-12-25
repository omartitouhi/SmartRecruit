from datetime import date, datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.enums import ContractType, ExperienceLevel, LanguageLevel, SkillLevel, WorkMode


def _to_camel(field: str) -> str:
    head, *tail = field.split("_")
    return head + "".join(word.capitalize() for word in tail)


class CamelModel(BaseModel):
    """Base commune : sérialise en camelCase (DATA_MODEL.md §1) tout en gardant
    des noms de champs Python en snake_case."""

    model_config = ConfigDict(alias_generator=_to_camel, populate_by_name=True)


class MatchCriterion(CamelModel):
    label: str
    weight: float
    contribution: float
    explanation: str


class MatchScore(CamelModel):
    """Réponse de POST /api/v1/ai/matching/score — DATA_MODEL.md §4.1.

    AI-MATCH-05 : quand une compétence obligatoire de l'offre manque, `missingMandatorySkills` la nomme,
    `cappedAt` vaut le plafond appliqué (49) et `uncappedScore` le score avant plafonnement. Ces trois champs
    sont omis de la réponse sans compétence obligatoire manquante : réponse identique à celle d'avant.
    """

    score: float
    criteria: list[MatchCriterion]
    uncapped_score: float | None = None
    capped_at: float | None = None
    missing_mandatory_skills: list[str] | None = None
    # AI-FAIR-01 : moteur qui a produit le score (« rules » ou « llm »), modèle du LLM et date du calcul.
    engine: str | None = None
    model: str | None = None
    computed_at: datetime | None = None


class JobSkillSpec(CamelModel):
    """Compétence structurée d'une offre (BE-JOB-18), transmise par job-service à l'analyse."""

    name: str = Field(min_length=1, max_length=100)
    mandatory: bool = True
    weight: int = Field(3, ge=1, le=5)
    # 1 notions, 2 débutant, 3 intermédiaire, 4 avancé, 5 expert.
    min_level: int | None = Field(None, ge=1, le=5)


class JobLanguageSpec(CamelModel):
    """Langue requise par une offre avec son niveau minimum, transmise par job-service à l'analyse (AI-MATCH-06)."""

    language: str = Field(min_length=1, max_length=100)
    min_level: LanguageLevel


class JobFacts(CamelModel):
    """Caractéristiques de l'offre utiles aux préférences du candidat (AI-REC-05)."""

    contract_type: ContractType | None = None
    work_mode: WorkMode | None = None
    location: str | None = Field(None, max_length=255)
    salary_min: int | None = Field(None, ge=0)
    salary_max: int | None = Field(None, ge=0)


class CandidateSkill(CamelModel):
    """Compétence déclarée sur le profil du candidat, avec son niveau (BE-USER-10)."""

    name: str = Field(min_length=1, max_length=100)
    level: SkillLevel | None = None
    years: int | None = Field(None, ge=0, le=50)


class CandidateLanguage(CamelModel):
    """Langue du profil du candidat (BE-USER-11) ; niveau absent = « à confirmer »."""

    language: str = Field(min_length=1, max_length=255)
    level: LanguageLevel | None = None


class CandidatePreferences(CamelModel):
    """« Ce que je recherche » du candidat (BE-USER-13), utilisé par AI-REC-05."""

    contract_types: list[ContractType] = []
    expected_salary: int | None = Field(None, ge=0)
    remote: list[WorkMode] = []
    locations: list[str] = []
    willing_to_relocate: bool = False

    def is_empty(self) -> bool:
        return not (self.contract_types or self.expected_salary or self.remote or self.locations)


class ParsedExperience(CamelModel):
    title: str
    company: str
    start_date: date
    end_date: date | None = None
    description: str


class ParsedEducation(CamelModel):
    degree: str
    institution: str
    year: int


class CVParsingResult(CamelModel):
    """Réponse de POST /api/v1/ai/cv-parsing/parse — DATA_MODEL.md §4.2."""

    skills: list[str]
    experiences: list[ParsedExperience]
    education: list[ParsedEducation]
    languages: list[str]


class JobAnalysisResult(CamelModel):
    """Réponse de POST /api/v1/ai/job-analysis/analyze — DATA_MODEL.md §4.3."""

    required_skills: list[str]
    experience_level: ExperienceLevel
    seniority: ExperienceLevel


class SkillGapResult(CamelModel):
    """Réponse de GET /api/v1/ai/skill-gap/candidates/{id}/jobs/{jobId} — DATA_MODEL.md §4.4."""

    missing_skills: list[str]


class Recommendation(CamelModel):
    job_id: UUID
    score: float
    # AI-REC-05 : raisons liées aux préférences du candidat (pénalité de salaire, mobilité, critères respectés).
    preference_notes: list[str] | None = None


class RecommendationResult(CamelModel):
    """Réponse de GET /api/v1/ai/recommendation/candidates/{id}/jobs — DATA_MODEL.md §4.7."""

    recommendations: list[Recommendation]


class CandidateRecommendation(CamelModel):
    candidate_id: UUID
    score: float
    matched_skills: list[str]
    explanation: str


class CandidateRecommendationResult(CamelModel):
    """Réponse de POST /api/v1/ai/recommendation/candidates — DATA_MODEL.md §4.8."""

    recommendations: list[CandidateRecommendation]
