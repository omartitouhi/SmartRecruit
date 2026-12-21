import uuid

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.core.database import get_session
from app.schemas.enums import ContractType, EducationLevel, WorkMode
from app.schemas.common import CamelModel, JobAnalysisResult, JobFacts, JobLanguageSpec, JobSkillSpec
from app.services.job_analysis_service import (
    JobSections, analyze_job_description, save_job_analysis, with_declared_skills,
)
from app.services.llm_client import OpenRouterClient, get_llm_client

router = APIRouter(prefix="/job-analysis", tags=["IA-02 · Job Analysis"])


class JobAnalysisRequest(CamelModel):
    job_id: uuid.UUID
    title: str | None = Field(None, max_length=255)
    # Concaténation des sections (BE-JOB-17), seule présente pour les offres antérieures.
    description: str = Field(min_length=20, max_length=20_000)
    missions: str | None = Field(None, max_length=20_000)
    profile: str | None = Field(None, max_length=20_000)
    offer: str | None = Field(None, max_length=20_000)
    # Compétences structurées (BE-JOB-18, AI-MATCH-05) : remplacent celles extraites du texte.
    required_skills: list[JobSkillSpec] | None = Field(None, max_length=50)
    # Langues requises et diplôme minimum (AI-MATCH-06) ; absents : score sur trois critères, comme avant.
    required_languages: list[JobLanguageSpec] | None = Field(None, max_length=10)
    min_education: EducationLevel | None = None
    # Caractéristiques de l'offre pour les préférences du candidat (AI-REC-05).
    contract_type: ContractType | None = None
    work_mode: WorkMode | None = None
    location: str | None = Field(None, max_length=255)
    salary_min: int | None = Field(None, ge=0)
    salary_max: int | None = Field(None, ge=0)

    def facts(self) -> JobFacts | None:
        values = {"contract_type": self.contract_type, "work_mode": self.work_mode, "location": self.location,
                  "salary_min": self.salary_min, "salary_max": self.salary_max}
        if all(value is None for value in values.values()):
            return None
        return JobFacts(**values)

    def sections(self) -> JobSections | None:
        if not self.missions:
            return None
        return JobSections(missions=self.missions, profile=self.profile, offer=self.offer)


@router.post(
    "/analyze",
    response_model=JobAnalysisResult,
    responses={
        502: {"description": "Échec du LLM ou réponse non conforme au schéma"},
        503: {"description": "LLM non configuré"},
    },
)
async def analyze_job(
    payload: JobAnalysisRequest,
    llm: OpenRouterClient = Depends(get_llm_client),
    session: Session = Depends(get_session),
):
    """Offre -> compétences requises, expérience, niveau, extraits par le LLM (AI-JOB-01).

    Les sections missions / profil recherché / ce que nous offrons (BE-JOB-17) sont facultatives :
    transmises, elles structurent le texte donné au LLM ; la description reste la référence.
    Les compétences structurées (`requiredSkills`, AI-MATCH-05) remplacent celles extraites du texte et
    portent poids, caractère obligatoire et niveau minimum ; contrat, mode, ville et salaire servent aux
    préférences du candidat (AI-REC-05). Les langues requises (`requiredLanguages`) ajoutent un 4e critère
    au score et `minEducation` fixe le diplôme attendu (AI-MATCH-06).

    Le résultat est stocké pour le matching, la recommandation et le skill gap ;
    une nouvelle analyse de la même offre remplace la précédente.
    """
    result = await analyze_job_description(payload.description, llm, payload.title, payload.sections())
    result = with_declared_skills(result, payload.required_skills)
    await run_in_threadpool(
        save_job_analysis, session, payload.job_id, payload.title, payload.description, result,
        payload.required_skills, payload.facts(), payload.required_languages, payload.min_education,
    )
    return result
