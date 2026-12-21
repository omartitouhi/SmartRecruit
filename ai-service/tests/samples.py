"""Données d'exemple partagées par les tests de matching, recommandation et skill gap."""

import uuid
from datetime import date

from app.schemas.common import (
    CVParsingResult, JobAnalysisResult, JobFacts, JobLanguageSpec, JobSkillSpec, ParsedEducation, ParsedExperience,
)
from app.schemas.enums import EducationLevel, ExperienceLevel
from app.services.job_analysis_service import AnalyzedJob

CV = CVParsingResult(
    skills=["Java", "Spring Boot", "Postgres", "Docker"],
    experiences=[
        ParsedExperience(title="Backend Developer", company="Acme", start_date=date(2020, 1, 1),
                         end_date=None, description="Microservices Spring Boot"),
    ],
    education=[ParsedEducation(degree="Master Génie Logiciel", institution="ESPRIT", year=2019)],
    languages=["Français", "Anglais"],
)


def job(required_skills=("Java", "Spring Boot", "PostgreSQL", "Kubernetes"), title="Développeur Backend",
        level=ExperienceLevel.SENIOR, job_id=None, declared=None, facts=None, languages=None,
        min_education=None) -> AnalyzedJob:
    """`declared` : compétences structurées (AI-MATCH-05), dicts JobSkillSpec ; elles remplacent alors
    `required_skills`, comme à l'analyse. `facts` : dict JobFacts (AI-REC-05).
    `languages` : couples (langue, niveau minimum) (AI-MATCH-06)."""
    specs = [JobSkillSpec.model_validate(d) for d in declared or []]
    if specs:
        required_skills = tuple(spec.name for spec in specs)
    return AnalyzedJob(
        job_id=job_id or uuid.uuid4(),
        title=title,
        description=f"{title} maîtrisant {', '.join(required_skills)}.",
        analysis=JobAnalysisResult(required_skills=list(required_skills), experience_level=level, seniority=level),
        declared_skills=specs,
        facts=JobFacts.model_validate(facts) if facts else None,
        required_languages=[JobLanguageSpec(language=name, min_level=minimum) for name, minimum in languages or []],
        min_education=EducationLevel(min_education) if min_education else None,
    )


EVALUATION = {
    "skills": {"subScore": 75, "explanation": "3 des 4 compétences requises (Kubernetes manque)."},
    "experience": {"subScore": 80, "explanation": "6 ans d'expérience backend pour un poste SENIOR."},
    "education": {"subScore": 90, "explanation": "Master en génie logiciel adapté au poste."},
}
