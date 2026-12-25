"""Bilan d'une simulation d'entretien (AI-INT-04) : ce qui est acquis, ce qu'il faut corriger d'abord, et les progrès.

Les critères sont comptés par règles, sur les mêmes points à chaque fois : c'est ce qui permet de comparer deux
simulations, là où la note d'un modèle varie. Le bilan n'est enregistré que si le candidat l'a choisi ; il n'est lisible
que par lui, il peut le supprimer, et il part avec son compte. Le recruteur n'y a jamais accès.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from enum import Enum

from pydantic import Field
from sqlalchemy.orm import Session

from app.models import PracticeReportRow
from app.schemas.common import CamelModel
from app.services.coaching_service import answer_checks
from app.services.interview_dialogue_service import MAX_EXCHANGES, Difficulty, Exchange, InterviewType, asks_for_a_story, by_question
from app.services.job_analysis_service import AnalyzedJob
from app.services.skills_catalog import skill_key
from app.services.video_practice_service import Presence

# Au-delà, le plus ancien bilan du candidat est supprimé.
MAX_REPORTS = 50
MAX_PRIORITIES = 3
# Sous cette note, la réponse ne montre pas que la compétence visée est maîtrisée.
SKILL_PASS = 50


class PracticeMode(str, Enum):
    VIDEO = "VIDEO"
    WRITTEN = "WRITTEN"


class Criterion(str, Enum):
    """Du plus au moins important à égalité de résultat."""

    RELEVANCE = "RELEVANCE"
    EXAMPLE = "EXAMPLE"
    RESULT = "RESULT"
    OWNERSHIP = "OWNERSHIP"
    SKILLS = "SKILLS"
    DEVELOPMENT = "DEVELOPMENT"


class ReviewedExchange(Exchange):
    """Question, réponse et retour déjà donné par le service pendant la simulation."""

    score: int = Field(ge=0, le=100)
    strengths: list[str] = Field([], max_length=10)
    improvements: list[str] = Field([], max_length=10)
    # Durée parlée ; None pour une réponse écrite.
    seconds: float | None = Field(None, ge=0, le=600)
    presence: Presence | None = None


class PracticeSession(CamelModel):
    # Offre d'un autre site suivie par le candidat (AI-TRACK-02) ; faux dans les bilans antérieurs.
    external: bool = False
    type: InterviewType = InterviewType.MIXED
    difficulty: Difficulty = Difficulty.STANDARD
    mode: PracticeMode
    exchanges: list[ReviewedExchange] = Field(min_length=1, max_length=MAX_EXCHANGES)


class CriterionResult(CamelModel):
    """`met` questions sur `total` remplissent le critère. `previous*` : dernier bilan comparable."""

    criterion: Criterion
    met: int
    total: int
    previous_met: int | None = None
    previous_total: int | None = None


class Priority(CamelModel):
    criterion: Criterion
    # Rang, dans `exchanges`, de la question à retravailler.
    exchange: int
    # Déjà une priorité dans le dernier bilan comparable.
    recurring: bool = False


class PracticeReport(PracticeSession):
    # None : bilan non enregistré.
    id: uuid.UUID | None = None
    job_id: uuid.UUID
    job_title: str | None
    created_at: datetime
    score: int
    # Note du dernier bilan enregistré avec le même type et la même difficulté.
    previous_score: int | None = None
    criteria: list[CriterionResult]
    priorities: list[Priority]
    skills_to_review: list[str]


class PracticeReportSummary(CamelModel):
    id: uuid.UUID
    job_id: uuid.UUID
    external: bool
    job_title: str | None
    type: InterviewType
    difficulty: Difficulty
    mode: PracticeMode
    score: int
    created_at: datetime
    main_priority: Criterion | None


_I = re.compile(r"\b(je|moi|mon|ma|mes)\b|\bj['’]", re.I)
_WE = re.compile(r"\b(on|nous|notre|nos)\b", re.I)


def speaks_for_self(answer: str) -> bool:
    """« Je » plutôt que « on » : la part du candidat est claire."""
    return len(_I.findall(answer)) > len(_WE.findall(answer))


def _checks(item: ReviewedExchange) -> dict[Criterion, bool]:
    checks = answer_checks(item)
    if checks is None or not checks["relevant"]:
        return {Criterion.RELEVANCE: False}
    found = {Criterion.RELEVANCE: True, Criterion.DEVELOPMENT: checks["long_enough"]}
    if asks_for_a_story(item.question):
        found |= {
            Criterion.EXAMPLE: checks["example"],
            Criterion.RESULT: checks["result"],
            Criterion.OWNERSHIP: speaks_for_self(item.answer),
        }
    if "skills" in checks:
        found[Criterion.SKILLS] = checks["skills"]
    return found


def build_report(session: PracticeSession, job: AnalyzedJob, previous: PracticeReport | None) -> PracticeReport:
    checked = [(at, _checks(item)) for at, item in by_question(session.exchanges)]
    before = {c.criterion: c for c in previous.criteria} if previous else {}
    criteria, priorities = [], []
    for criterion in Criterion.__members__.values():
        results = [found[criterion] for _, found in checked if criterion in found]
        if not results:
            continue
        old = before.get(criterion)
        criteria.append(CriterionResult(criterion=criterion, met=sum(results), total=len(results),
                                        previous_met=old.met if old else None, previous_total=old.total if old else None))
        failed = [at for at, found in checked if found.get(criterion) is False]
        if failed:
            worst = min(failed, key=lambda at: session.exchanges[at].score)
            recurring = previous is not None and criterion in {p.criterion for p in previous.priorities}
            priorities.append((sum(results) / len(results), Priority(criterion=criterion, exchange=worst, recurring=recurring)))
    weak = {skill_key(s): s for item in session.exchanges if not item.follow_up and item.score < SKILL_PASS for s in item.skills}
    return PracticeReport(
        **{name: getattr(session, name) for name in PracticeSession.model_fields},
        job_id=job.job_id,
        job_title=job.title,
        created_at=datetime.now(timezone.utc),
        score=round(sum(item.score for item in session.exchanges) / len(session.exchanges)),
        previous_score=previous.score if previous else None,
        criteria=criteria,
        priorities=[p for _, p in sorted(priorities, key=lambda found: found[0])[:MAX_PRIORITIES]],
        skills_to_review=list(weak.values()),
    )


# ───── Bilans enregistrés ─────


def _rows(session: Session, candidate_id: uuid.UUID):
    return (session.query(PracticeReportRow).filter(PracticeReportRow.candidate_id == candidate_id)
            .order_by(PracticeReportRow.created_at.desc()))


def _report(row: PracticeReportRow) -> PracticeReport:
    return PracticeReport.model_validate({**row.report, "id": row.id})


def list_reports(session: Session, candidate_id: uuid.UUID) -> list[PracticeReportSummary]:
    """Du plus récent au plus ancien."""
    reports = [_report(row) for row in _rows(session, candidate_id)]
    return [PracticeReportSummary(
        **{name: getattr(r, name) for name in PracticeReportSummary.model_fields if name != "main_priority"},
        main_priority=r.priorities[0].criterion if r.priorities else None) for r in reports]


def find_report(session: Session, candidate_id: uuid.UUID, report_id: uuid.UUID) -> PracticeReport | None:
    row = _rows(session, candidate_id).filter(PracticeReportRow.id == report_id).first()
    return _report(row) if row else None


def finish_session(session: Session, candidate_id: uuid.UUID, practice: PracticeSession, job: AnalyzedJob,
                   save: bool) -> PracticeReport:
    """Bilan, comparé au dernier de même type et de même difficulté, enregistré si le candidat l'a choisi."""
    reports = [_report(row) for row in _rows(session, candidate_id)]
    previous = next((r for r in reports if (r.type, r.difficulty) == (practice.type, practice.difficulty)), None)
    report = build_report(practice, job, previous)
    if not save:
        return report
    report.id = uuid.uuid4()
    session.add(PracticeReportRow(id=report.id, candidate_id=candidate_id, created_at=report.created_at,
                                  report=report.model_dump(mode="json", by_alias=True, exclude={"id"})))
    for row in _rows(session, candidate_id).offset(MAX_REPORTS):
        session.delete(row)
    session.commit()
    return report


def delete_report(session: Session, candidate_id: uuid.UUID, report_id: uuid.UUID) -> None:
    """Idempotent."""
    session.query(PracticeReportRow).filter(
        PracticeReportRow.candidate_id == candidate_id, PracticeReportRow.id == report_id).delete()
    session.commit()
