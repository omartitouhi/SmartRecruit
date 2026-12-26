"""Parcours de carrière : ce que les offres d'un métier demandent, comparé au CV (AI-CAREER-01). Sans LLM."""

import re
import uuid
from collections import Counter
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models import CareerPathRow
from app.schemas.common import CamelModel, CVParsingResult
from app.services.coaching_service import Priority, learning_steps
from app.services.cv_store import find_parsed_cv
from app.services.grounding import dedupe, fold
from app.services.job_analysis_service import AnalyzedJob, list_jobs
from app.services.rules_match import cv_skill_keys
from app.services.skills_catalog import skill_key

MAX_SKILLS = 12
MAX_TARGETS = 8
STEP_COUNT = len(learning_steps(""))
# Mots d'un intitulé qui ne disent rien du métier.
_IGNORED = set(
    "a au aux chez d de des du en et f h l la le les m ou par pour sur un une "
    "junior confirme confirmee senior lead stage stagiaire alternance alternant alternante cdi cdd freelance".split())


class CareerTarget(CamelModel):
    title: str
    offers: int
    # Part des compétences de ces offres déjà au CV, 0 à 100.
    match: int


class CareerSkill(CamelModel):
    name: str
    # Offres du métier qui la demandent.
    offers: int
    priority: Priority
    in_cv: bool
    steps: list[str]
    done: list[bool]


class CareerPath(CamelModel):
    title: str
    # Offres analysées au moment du choix.
    offers: int
    # Part des demandes couvertes, par le CV ou par des étapes toutes faites, 0 à 100.
    readiness: int
    skills: list[CareerSkill]
    updated_at: datetime


def title_words(title: str) -> set[str]:
    """Mots du métier, sans accent, sans marque de genre ni de niveau : « Développeur·se Java Senior » -> developpeur, java."""
    text = re.sub(r"[·.]\s?(?:e|se|euse|rice|trice|ne)\b|\((?:e|se|euse|rice|trice|ne)\)", "", fold(title))
    return {word for word in re.findall(r"[a-z0-9+#]+", text) if word not in _IGNORED}


def matching_jobs(jobs: list[AnalyzedJob], title: str) -> list[AnalyzedJob]:
    """Offres dont l'intitulé contient tous les mots du métier visé."""
    words = title_words(title)
    return [job for job in jobs if words and words <= title_words(job.title or "")]


def _demand(jobs: list[AnalyzedJob]) -> list[tuple[str, int]]:
    """Compétences demandées, la plus fréquente d'abord ; chaque offre compte une fois par compétence."""
    names: dict[str, str] = {}
    counts: Counter[str] = Counter()
    for job in jobs:
        for name in {skill_key(s): s for s in dedupe(job.analysis.required_skills)}.items():
            names.setdefault(*name)
            counts[name[0]] += 1
    ranked = sorted(counts.items(), key=lambda item: (-item[1], names[item[0]].lower()))
    return [(names[key], count) for key, count in ranked[:MAX_SKILLS]]


def _covered(skills: list[tuple[int, bool]]) -> int:
    total = sum(offers for offers, _ in skills)
    return round(100 * sum(offers for offers, owned in skills if owned) / total) if total else 0


def suggest_targets(jobs: list[AnalyzedJob], cv: CVParsingResult) -> list[CareerTarget]:
    """Métiers des offres les plus proches du CV, un par ensemble de mots."""
    owned = cv_skill_keys(cv)
    groups: dict[frozenset[str], list[AnalyzedJob]] = {}
    for job in jobs:
        words = frozenset(title_words(job.title or ""))
        if words and job.analysis.required_skills:
            groups.setdefault(words, []).append(job)
    targets = [CareerTarget(
        title=group[0].title, offers=len(group),
        match=_covered([(count, skill_key(name) in owned) for name, count in _demand(group)])) for group in groups.values()]
    return sorted(targets, key=lambda t: (-t.match, -t.offers, t.title))[:MAX_TARGETS]


def _view(stored: dict, updated_at: datetime, cv: CVParsingResult | None) -> CareerPath:
    """Le CV est relu à chaque fois : une compétence ajoutée depuis compte tout de suite."""
    owned = cv_skill_keys(cv) if cv else set()
    skills = []
    for skill in stored["skills"]:
        share = skill["offers"] / stored["offers"]
        skills.append(CareerSkill(
            name=skill["name"], offers=skill["offers"], done=skill["done"], steps=learning_steps(skill["name"]),
            priority=Priority.HIGH if share >= 0.5 else Priority.MEDIUM if share >= 0.25 else Priority.LOW,
            in_cv=skill_key(skill["name"]) in owned))
    return CareerPath(title=stored["title"], offers=stored["offers"], updated_at=updated_at, skills=skills,
                      readiness=_covered([(s.offers, s.in_cv or all(s.done)) for s in skills]))


def find_path(session: Session, candidate_id: uuid.UUID) -> CareerPath | None:
    row = session.get(CareerPathRow, candidate_id)
    return _view(row.path, row.updated_at, find_parsed_cv(session, candidate_id)) if row else None


def _save(session: Session, candidate_id: uuid.UUID, path: dict) -> CareerPath:
    session.merge(CareerPathRow(candidate_id=candidate_id, path=path, updated_at=datetime.now(timezone.utc)))
    session.commit()
    return find_path(session, candidate_id)


def choose_target(session: Session, candidate_id: uuid.UUID, title: str) -> CareerPath | None:
    """Nouveau métier, ou le même relu sur les offres du jour ; les étapes faites sont gardées. None : aucune offre."""
    jobs = [job for job in matching_jobs(list_jobs(session), title) if job.analysis.required_skills]
    if not jobs:
        return None
    row = session.get(CareerPathRow, candidate_id)
    done = {skill_key(s["name"]): s["done"] for s in row.path["skills"]} if row else {}
    return _save(session, candidate_id, {"title": title.strip(), "offers": len(jobs), "skills": [
        {"name": name, "offers": count, "done": done.get(skill_key(name), [False] * STEP_COUNT)} for name, count in _demand(jobs)]})


def mark_step(session: Session, candidate_id: uuid.UUID, skill: str, step: int, done: bool) -> CareerPath | None:
    """None : pas de parcours, ou compétence absente du parcours."""
    row = session.get(CareerPathRow, candidate_id)
    if row is None or all(s["name"] != skill for s in row.path["skills"]):
        return None
    skills = [{**s, "done": [done if i == step else d for i, d in enumerate(s["done"])]} if s["name"] == skill else s
              for s in row.path["skills"]]
    return _save(session, candidate_id, {**row.path, "skills": skills})


def delete_path(session: Session, candidate_id: uuid.UUID) -> None:
    """Idempotent."""
    session.query(CareerPathRow).filter(CareerPathRow.candidate_id == candidate_id).delete()
    session.commit()
