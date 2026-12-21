"""Cas de non-régression d'AI-MATCH-06 : offres sans langue ni diplôme minimum.

`tests/data/scores_before_ai_match_06.json` a été produit par `run_cases()` sur le code d'avant le ticket
(commit 42a6bed) ; le test compare la réponse actuelle à ce fichier, champ par champ.
"""

import asyncio
import uuid
from datetime import date

from app.schemas.common import CandidateSkill, ParsedEducation, ParsedExperience
from app.schemas.enums import ExperienceLevel, SkillLevel
from app.services.matching_service import InsufficientDataError, score_match
from app.services.rules_match import recommend_candidates_rules, recommend_rules
from tests.samples import CV, job


def _experience(start: int, end: int) -> list[ParsedExperience]:
    return [ParsedExperience(title="Backend Developer", company="Acme", start_date=date(start, 1, 1),
                             end_date=date(end, 7, 1), description="Microservices Spring Boot")]


def _degree(*degrees: str) -> list[ParsedEducation]:
    return [ParsedEducation(degree=d, institution="ESPRIT", year=2019) for d in degrees]


_BASE = CV.model_copy(update={"experiences": _experience(2020, 2022)})
CVS = {
    "master": _BASE,
    "senior": CV.model_copy(update={"experiences": _experience(2010, 2020)}),
    "licence": _BASE.model_copy(update={"education": _degree("Licence Informatique", "Baccalauréat")}),
    "bac8": _BASE.model_copy(update={"education": _degree("Bac+8")}),
    "unknown_degree": _BASE.model_copy(update={"education": _degree("Formation interne")}),
    "no_language": _BASE.model_copy(update={"languages": []}),
    "no_skill": _BASE.model_copy(update={"skills": [], "experiences": []}),
    "only_languages": _BASE.model_copy(update={"skills": [], "experiences": [], "education": []}),
}
_DECLARED = [{"name": "Java", "weight": 5, "minLevel": 4}, {"name": "Docker", "mandatory": False, "weight": 2}]
OFFERS = {
    **{level.value: {"level": level} for level in (ExperienceLevel.JUNIOR, ExperienceLevel.SENIOR)},
    "declared": {"declared": _DECLARED},
    "capped": {"declared": [*_DECLARED, {"name": "Kubernetes", "weight": 1}]},
    "no_skill_required": {"required_skills": ()},
}
SKILLS = [CandidateSkill(name="Java", level=SkillLevel.INTERMEDIATE)]


def _score(cv, offer, skills, llm) -> dict:
    try:
        result = asyncio.run(score_match(cv, offer, llm, skills))
    except InsufficientDataError as exc:
        return {"error": str(exc)}
    return result.model_dump(mode="json", by_alias=True, exclude_none=True)


def run_cases(llm=None) -> dict:
    """Score de chaque couple CV/offre, sans puis avec niveaux du profil, et recommandations dans les deux sens."""
    offers = {name: job(job_id=uuid.uuid5(uuid.NAMESPACE_URL, name), **kwargs) for name, kwargs in OFFERS.items()}
    candidates = {uuid.uuid5(uuid.NAMESPACE_DNS, name): cv for name, cv in CVS.items()}
    result = {
        f"{cv_name}/{offer_name}/{'levels' if skills else 'cv'}": _score(cv, offer, skills, llm)
        for cv_name, cv in CVS.items() for offer_name, offer in offers.items() for skills in (None, SKILLS)
    }
    for name, cv in CVS.items():
        result[f"jobs/{name}"] = recommend_rules(cv, list(offers.values())).model_dump(mode="json", by_alias=True)
    for name, offer in offers.items():
        result[f"candidates/{name}"] = recommend_candidates_rules(offer, candidates).model_dump(mode="json", by_alias=True)
    return result
