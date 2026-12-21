import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

from pydantic import ConfigDict
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import JobAnalysis
from app.schemas.common import JobAnalysisResult, JobFacts, JobLanguageSpec, JobSkillSpec
from app.schemas.enums import EducationLevel
from app.services.grounding import appears_in, dedupe
from app.services.llm_client import LLMError, OpenRouterClient
from app.services.rules_job import analyze_job_rules

MAX_JOB_TEXT_CHARS = 12_000

SYSTEM_PROMPT = """Tu analyses des offres d'emploi. Tu réponds UNIQUEMENT par un objet JSON :
{"requiredSkills": [string], "experienceLevel": "JUNIOR"|"INTERMEDIATE"|"SENIOR"|"LEAD",
"seniority": "JUNIOR"|"INTERMEDIATE"|"SENIOR"|"LEAD"}
- requiredSkills : compétences techniques et outils demandés, recopiés tels qu'écrits dans l'offre.
  N'ajoute aucune compétence qui n'y figure pas.
- experienceLevel : expérience attendue (JUNIOR 0-2 ans, INTERMEDIATE 2-5 ans, SENIOR 5-8 ans, LEAD 8 ans et +).
- seniority : niveau de responsabilité du poste (LEAD = encadrement d'équipe ou rôle de référent).
- Si l'offre ne précise rien, déduis le niveau des missions décrites."""


class _StrictJobAnalysis(JobAnalysisResult):
    model_config = ConfigDict(extra="forbid")


@dataclass
class JobSections:
    """Offre rédigée en sections (BE-JOB-17) ; seules les missions sont obligatoires."""

    missions: str
    profile: str | None = None
    offer: str | None = None

    def as_prompt(self) -> str:
        parts = [("Missions", self.missions), ("Profil recherché", self.profile), ("Ce que nous offrons", self.offer)]
        return "\n\n".join(f"{label} :\n{text}" for label, text in parts if text and text.strip())


@dataclass
class AnalyzedJob:
    """Offre analysée telle qu'utilisée par le matching, la recommandation et le skill gap."""

    job_id: uuid.UUID
    title: str | None
    description: str
    analysis: JobAnalysisResult
    # Compétences structurées de l'offre (BE-JOB-18) : vides pour une analyse antérieure à AI-MATCH-05,
    # le matching garde alors son calcul historique.
    declared_skills: list[JobSkillSpec] = field(default_factory=list)
    # Contrat, mode de travail, ville, salaire (AI-REC-05) ; None pour une analyse antérieure.
    facts: JobFacts | None = None
    # Langues requises et diplôme minimum (AI-MATCH-06) ; vides : score calculé comme avant.
    required_languages: list[JobLanguageSpec] = field(default_factory=list)
    min_education: EducationLevel | None = None


async def analyze_job_description(
    description: str, llm: OpenRouterClient, title: str | None = None, sections: JobSections | None = None
) -> JobAnalysisResult:
    """Offre en texte libre -> JobAnalysisResult produit par le LLM (AI-JOB-01).

    Sortie validée par schéma strict ; les compétences absentes du texte de l'offre
    sont écartées. LLMError / LLMNotConfiguredError sinon : rien n'est inventé.
    Les sections (BE-JOB-17), si présentes, remplacent la description dans le texte donné au LLM ;
    le moteur à règles et l'ancrage des compétences lisent toujours la description (même résultat).
    """
    if settings.ai_engine == "rules":
        return analyze_job_rules(description, title)
    text = sections.as_prompt() if sections else description
    offer = f"Titre : {title}\n" if title else ""
    offer += f"Description :\n\"\"\"\n{text[:MAX_JOB_TEXT_CHARS]}\n\"\"\""
    output = await llm.complete_json(SYSTEM_PROMPT, offer, _StrictJobAnalysis)
    source = f"{title or ''}\n{description}"
    skills = dedupe([s for s in output.required_skills if appears_in(s, source)])
    if output.required_skills and not skills:
        raise LLMError("Aucune des compétences renvoyées par le LLM ne figure dans l'offre.")
    return JobAnalysisResult(
        required_skills=skills,
        experience_level=output.experience_level,
        seniority=output.seniority,
    )


def with_declared_skills(result: JobAnalysisResult, declared: list[JobSkillSpec] | None) -> JobAnalysisResult:
    """AI-MATCH-05 : les compétences saisies par le recruteur remplacent celles extraites du texte."""
    if not declared:
        return result
    names = dedupe([skill.name for skill in declared])
    return result.model_copy(update={"required_skills": names})


def save_job_analysis(
    session: Session, job_id: uuid.UUID, title: str | None, description: str, result: JobAnalysisResult,
    declared_skills: list[JobSkillSpec] | None = None, facts: JobFacts | None = None,
    required_languages: list[JobLanguageSpec] | None = None, min_education: EducationLevel | None = None,
) -> None:
    """Le résultat stocké garde, à côté de l'analyse, les compétences structurées, les caractéristiques de
    l'offre, ses langues requises et son diplôme minimum (clés `declaredSkills`, `jobFacts`,
    `requiredLanguages` et `minEducation` du JSON, sans migration)."""
    stored = result.model_dump(mode="json", by_alias=True)
    if declared_skills:
        stored["declaredSkills"] = [skill.model_dump(mode="json", by_alias=True) for skill in declared_skills]
    if facts is not None:
        stored["jobFacts"] = facts.model_dump(mode="json", by_alias=True)
    if required_languages:
        stored["requiredLanguages"] = [spec.model_dump(mode="json", by_alias=True) for spec in required_languages]
    if min_education is not None:
        stored["minEducation"] = min_education.value
    session.merge(JobAnalysis(
        job_id=job_id,
        title=title,
        description=description,
        result=stored,
        analyzed_at=datetime.now(timezone.utc),
    ))
    session.commit()


def _to_analyzed_job(stored: JobAnalysis) -> AnalyzedJob:
    facts = stored.result.get("jobFacts")
    min_education = stored.result.get("minEducation")
    return AnalyzedJob(
        job_id=stored.job_id,
        title=stored.title,
        description=stored.description,
        analysis=JobAnalysisResult.model_validate(stored.result),
        declared_skills=[JobSkillSpec.model_validate(s) for s in stored.result.get("declaredSkills") or []],
        facts=JobFacts.model_validate(facts) if facts else None,
        required_languages=[
            JobLanguageSpec.model_validate(s) for s in stored.result.get("requiredLanguages") or []
        ],
        min_education=EducationLevel(min_education) if min_education else None,
    )


def find_job(session: Session, job_id: uuid.UUID) -> AnalyzedJob | None:
    stored = session.get(JobAnalysis, job_id)
    return _to_analyzed_job(stored) if stored else None


def list_jobs(session: Session) -> list[AnalyzedJob]:
    return [_to_analyzed_job(job) for job in session.query(JobAnalysis).order_by(JobAnalysis.analyzed_at.desc())]
