"""Résumé d'une candidature en 3 phrases pour le recruteur (AI-APP-02) : profil, points forts, points de vigilance.

Règles par défaut ; en mode LLM, une phrase citant une compétence du catalogue ou un nombre absent du CV et de
l'offre fait rejeter toute la sortie, remplacée par celle des règles (aucune information inventée).
Le CV structuré ne contient ni nom ni coordonnées : le résumé convient aussi au recrutement anonyme (BE-APP-09).
"""

from __future__ import annotations

import json
import logging
import re

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings
from app.schemas.common import CamelModel, CVParsingResult
from app.services.grounding import invents_a_career
from app.services.job_analysis_service import AnalyzedJob
from app.services.llm_client import LLMError, OpenRouterClient
from app.services.rules_job import years_expected
from app.services.rules_match import LEVEL_LABELS, cv_skill_keys, experience_years
from app.services.skill_gap_service import analyze_skill_gap
from app.services.skills_catalog import extract_skills, skill_key

log = logging.getLogger(__name__)

MAX_LISTED = 4


class ApplicationSummary(CamelModel):
    """Réponse de POST /api/v1/ai/applications/summary."""

    profile: str
    strengths: str
    concerns: str
    engine: str


class _LLMSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: str = Field(min_length=10, max_length=300)
    strengths: str = Field(min_length=10, max_length=300)
    concerns: str = Field(min_length=10, max_length=300)


SYSTEM_PROMPT = """Tu résumes une candidature en français pour un recruteur. Tu réponds UNIQUEMENT par un objet JSON :
{"profile": string, "strengths": string, "concerns": string}
- Une seule phrase par champ : profil du candidat, points forts pour cette offre, points de vigilance.
- N'utilise que les informations fournies ; n'invente aucun fait, aucun chiffre, aucune compétence.
- Aucune remarque sur l'âge, le genre, l'origine, la santé ou toute donnée sensible."""


def _listed(items: list[str]) -> str:
    shown = items[:MAX_LISTED]
    rest = len(items) - len(shown)
    if rest:
        return f"{', '.join(shown)} et {rest} autre{'s' if rest > 1 else ''}"
    return shown[0] if len(shown) == 1 else f"{', '.join(shown[:-1])} et {shown[-1]}"


def _years(cv: CVParsingResult) -> str:
    years = int(experience_years(cv))
    return "moins d'un an" if years < 1 else f"{years} an{'s' if years > 1 else ''}"


def summary_rules(cv: CVParsingResult, job: AnalyzedJob, missing: list[str]) -> ApplicationSummary:
    if cv.experiences:
        last = max(cv.experiences, key=lambda e: (e.end_date is None, e.end_date or e.start_date, e.start_date))
        profile = f"{last.title} chez {last.company}, avec {_years(cv)} d'expérience au total."
    elif cv.education:
        latest = max(cv.education, key=lambda e: e.year)
        profile = f"Profil sans expérience professionnelle indiquée, formation : {latest.degree} ({latest.institution})."
    else:
        profile = "Le CV n'indique ni expérience professionnelle ni formation."

    missing_keys = {skill_key(s) for s in missing}
    owned = cv_skill_keys(cv)
    matched = [s for s in dict.fromkeys(job.analysis.required_skills)
               if skill_key(s) in owned and skill_key(s) not in missing_keys]
    strengths = (f"Maîtrise {_listed(matched)}, demandé{'s' if len(matched) > 1 else ''} par l'offre." if matched
                 else "Aucune compétence demandée par l'offre n'apparaît dans le CV.")

    concerns = []
    if missing:
        concerns.append(f"{_listed(missing)} n'apparai{'ssent' if len(missing) > 1 else 't'} pas dans le CV")
    level = job.analysis.experience_level
    expected = years_expected(level)
    if expected and experience_years(cv) < expected:
        concerns.append(f"l'expérience est inférieure au niveau {LEVEL_LABELS[level]} attendu")
    text = " ; ".join(concerns)
    return ApplicationSummary(profile=profile, strengths=strengths, engine="rules",
                              concerns=f"{text[0].upper()}{text[1:]}." if text
                              else "Aucun écart relevé entre le CV et les critères de l'offre.")


def is_grounded(output: _LLMSummary, source: str) -> bool:
    """Chaque compétence du catalogue et chaque nombre du résumé doivent figurer dans la source."""
    text = f"{output.profile} {output.strengths} {output.concerns}"
    known = {skill_key(s) for s in extract_skills(source)}
    if any(skill_key(s) not in known for s in extract_skills(text)):
        return False
    if invents_a_career(text, source):
        return False
    numbers = set(re.findall(r"\d+", source))
    return all(n in numbers for n in re.findall(r"\d+", text))


async def summarize_application(cv: CVParsingResult, job: AnalyzedJob, llm: OpenRouterClient) -> ApplicationSummary:
    missing = (await analyze_skill_gap(cv, job, llm)).missing_skills
    if settings.ai_engine != "rules":
        prompt = (
            f"Poste : {job.title or 'non précisé'} (niveau {job.analysis.experience_level.value})\n"
            f"Compétences de l'offre : {json.dumps(job.analysis.required_skills, ensure_ascii=False)}\n"
            f"Compétences absentes du CV : {json.dumps(missing, ensure_ascii=False)}\n"
            f"Compétences du CV : {json.dumps(cv.skills, ensure_ascii=False)}\n"
            f"Expérience totale : {_years(cv)}\n"
            "Expériences : "
            + json.dumps([f"{e.title} chez {e.company} : {e.description}"[:300] for e in cv.experiences],
                         ensure_ascii=False)
            + "\nFormation : "
            + json.dumps([f"{e.degree}, {e.institution}, {e.year}" for e in cv.education], ensure_ascii=False)
        )
        try:
            output = await llm.complete_json(SYSTEM_PROMPT, prompt, _LLMSummary)
        except LLMError as exc:
            log.warning("Résumé de candidature : sortie du LLM rejetée (%s), résumé par règles", exc)
        else:
            if is_grounded(output, prompt):
                return ApplicationSummary(**output.model_dump(), engine="llm")
            log.warning("Résumé de candidature du LLM non fondé sur le CV et l'offre %s, résumé par règles", job.job_id)
    return summary_rules(cv, job, missing)
