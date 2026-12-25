"""Brouillon de lettre de motivation pour une offre (AI-APP-01), que le candidat relit avant de l'envoyer.

Règles par défaut ; en mode LLM, une lettre qui cite une compétence du catalogue, un employeur, un diplôme ou des années
d'expérience absents du CV est remplacée par celle des règles : aucune expérience n'est inventée.
"""

from __future__ import annotations

import json
import logging
import re

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings
from app.schemas.common import CamelModel, CVParsingResult
from app.services.grounding import invents_a_career, years_claimed
from app.services.job_analysis_service import AnalyzedJob
from app.services.llm_client import LLMError, OpenRouterClient
from app.services.rules_match import cv_skill_keys, experience_years
from app.services.skills_catalog import extract_skills, skill_key

log = logging.getLogger(__name__)

MAX_SKILLS = 5


class CoverLetter(CamelModel):
    """Réponse de POST /api/v1/ai/cover-letter ; `matchedSkills` : compétences de l'offre citées par la lettre."""

    letter: str
    matched_skills: list[str]
    engine: str


class _LLMLetter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    letter: str = Field(min_length=200, max_length=4000)


SYSTEM_PROMPT = """Tu rédiges une lettre de motivation en français, à la première personne. Tu réponds UNIQUEMENT par un
objet JSON : {"letter": string}
- 3 à 4 courts paragraphes, 250 mots au plus, commençant par « Madame, Monsieur, », sans signature ni nom.
- Cite les compétences communes au CV et à l'offre, et au plus deux expériences du CV.
- N'utilise que les informations fournies : aucune expérience, compétence, diplôme ou chiffre inventé.
- Évite les accords révélant le genre du candidat."""


def listed(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} et {items[-1]}"


def matched_skills(cv: CVParsingResult, job: AnalyzedJob) -> list[str]:
    owned = cv_skill_keys(cv)
    return [s for s in dict.fromkeys(job.analysis.required_skills) if skill_key(s) in owned][:MAX_SKILLS]


def cover_letter_rules(cv: CVParsingResult, job: AnalyzedJob, matched: list[str]) -> str:
    title = f"au poste de {job.title}" if job.title else "à votre offre"
    paragraphs = ["Madame, Monsieur,", f"Je vous adresse ma candidature {title}."]
    if matched:
        paragraphs.append(f"Votre offre demande {listed(matched)} : ces compétences figurent dans mon parcours et "
                          "je souhaite les mettre au service de votre équipe.")
    if cv.experiences:
        last = max(cv.experiences, key=lambda e: (e.end_date is None, e.end_date or e.start_date, e.start_date))
        paragraphs.append(f"J'ai notamment occupé le poste de {last.title} chez {last.company}.")
    elif cv.education:
        latest = max(cv.education, key=lambda e: e.year)
        paragraphs.append(f"Ma formation ({latest.degree}, {latest.institution}) me donne des bases solides pour ce poste.")
    paragraphs.append("Un entretien me permettrait de vous présenter mon parcours et ma motivation.")
    paragraphs.append("Je vous prie d'agréer, Madame, Monsieur, mes salutations distinguées.")
    return "\n\n".join(paragraphs)


def is_grounded(letter: str, cv_text: str, job_text: str, cv: CVParsingResult) -> bool:
    owned = cv_skill_keys(cv) | {skill_key(s) for s in extract_skills(cv_text)}
    if any(skill_key(s) not in owned for s in extract_skills(letter)):
        return False
    if invents_a_career(letter, f"{cv_text}\n{job_text}"):
        return False
    # Les années demandées par l'offre ne deviennent pas celles du candidat.
    real = years_claimed(cv_text) | {int(experience_years(cv))}
    if not years_claimed(letter) <= real:
        return False
    numbers = set(re.findall(r"\d+", f"{cv_text}\n{job_text}")) | {str(n) for n in real}
    return all(n in numbers for n in re.findall(r"\d+", letter))


async def write_cover_letter(cv: CVParsingResult, job: AnalyzedJob, llm: OpenRouterClient) -> CoverLetter:
    matched = matched_skills(cv, job)
    if settings.ai_engine != "rules":
        cv_text = (f"Compétences du CV : {json.dumps(cv.skills, ensure_ascii=False)}\nExpériences : "
                   + json.dumps([f"{e.title} chez {e.company} : {e.description}"[:300] for e in cv.experiences],
                                ensure_ascii=False)
                   + "\nFormation : "
                   + json.dumps([f"{e.degree}, {e.institution}, {e.year}" for e in cv.education], ensure_ascii=False))
        job_text = (f"Poste : {job.title or 'non précisé'}\n"
                    f"Compétences communes : {json.dumps(matched, ensure_ascii=False)}\n"
                    f"Offre :\n\"\"\"\n{job.description[:4000]}\n\"\"\"")
        try:
            output = await llm.complete_json(SYSTEM_PROMPT, f"{job_text}\n\n{cv_text}", _LLMLetter)
        except LLMError as exc:
            log.warning("Lettre de motivation : sortie du LLM rejetée (%s), lettre par règles", exc)
        else:
            if is_grounded(output.letter, cv_text, job_text, cv):
                return CoverLetter(letter=output.letter.strip(), matched_skills=matched, engine="llm")
            log.warning("Lettre de motivation du LLM non fondée sur le CV pour l'offre %s, lettre par règles", job.job_id)
    return CoverLetter(letter=cover_letter_rules(cv, job, matched), matched_skills=matched, engine="rules")
