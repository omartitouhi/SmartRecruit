"""Estimation de salaire à partir des offres analysées de la plateforme (AI-JOB-05).

Offres comparables : salaire renseigné (AI-REC-05), même niveau, au moins une compétence commune, même ville.
Trop peu d'offres dans la ville : la recherche s'étend à toutes les villes, et la réponse le dit.
"""

from __future__ import annotations

from statistics import quantiles

from pydantic import Field

from app.schemas.common import CamelModel
from app.schemas.enums import ContractType, ExperienceLevel
from app.services.grounding import normalize
from app.services.job_analysis_service import AnalyzedJob
from app.services.skills_catalog import skill_key

MIN_OFFERS = 5
# Une gratification ou un tarif de mission n'est pas comparable au salaire d'un emploi.
_NOT_COMPARABLE = {ContractType.STAGE, ContractType.ALTERNANCE, ContractType.FREELANCE}


class SalaryRequest(CamelModel):
    skills: list[str] = Field(min_length=1, max_length=50)
    city: str | None = Field(None, max_length=255)
    experience_level: ExperienceLevel


class SalaryEstimate(CamelModel):
    """Montants bruts mensuels en TND, null si `sufficient` est faux."""

    sufficient: bool
    offers_used: int
    low: int | None = None
    median: int | None = None
    high: int | None = None
    # Faux quand les offres viennent de toutes les villes.
    same_city: bool


def _salary(job: AnalyzedJob) -> float | None:
    facts = job.facts
    if facts is None or facts.contract_type in _NOT_COMPARABLE:
        return None
    bounds = [value for value in (facts.salary_min, facts.salary_max) if value]
    return sum(bounds) / len(bounds) if bounds else None


def _rounded(value: float) -> int:
    return int(round(value / 10) * 10)


def estimate_salary(request: SalaryRequest, jobs: list[AnalyzedJob]) -> SalaryEstimate:
    wanted = {skill_key(s) for s in request.skills}
    comparable = [(job, salary) for job in jobs
                  if (salary := _salary(job)) is not None
                  and job.analysis.experience_level == request.experience_level
                  and wanted & {skill_key(s) for s in job.analysis.required_skills}]
    city = normalize(request.city or "")
    local = [(job, salary) for job, salary in comparable if city and city in normalize(job.facts.location or "")]
    same_city = len(local) >= MIN_OFFERS
    salaries = sorted(salary for _, salary in (local if same_city else comparable))
    if len(salaries) < MIN_OFFERS:
        return SalaryEstimate(sufficient=False, offers_used=len(salaries), same_city=same_city)
    low, median, high = quantiles(salaries, n=4, method="inclusive")
    return SalaryEstimate(sufficient=True, offers_used=len(salaries), low=_rounded(low), median=_rounded(median),
                          high=_rounded(high), same_city=same_city)
