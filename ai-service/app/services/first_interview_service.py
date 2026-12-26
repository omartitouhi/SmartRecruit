"""Premier entretien mené par l'IA pour une entreprise (AI-INT-05) : relances et notes par critère.

À ne pas confondre avec l'entraînement, qui reste privé. L'entreprise écrit les questions, les mêmes pour tous ; l'IA relance
sur une réponse incomplète, puis relève ce que les réponses contiennent. Elle ne lit que le texte : ni voix, ni image, ni
émotion, ni personnalité, et elle ne reçoit ni le nom ni le CV du candidat. Le niveau d'un critère vient toujours des règles,
les mêmes pour tous ; le modèle ne fait que choisir des passages, gardés seulement s'ils sont mot pour mot dans la réponse.
Seul le modèle hébergé avec la plateforme est utilisé : aucune réponse n'est envoyée à un service extérieur.
"""

from __future__ import annotations

import re
from enum import Enum

from pydantic import Field

from app.schemas.common import CamelModel
from app.services.coaching_service import PracticeAnswer, answer_checks
from app.services.interview_dialogue_service import (
    Difficulty, Exchange, asks_for_a_story, by_question, follow_up_gap, tried, worded_follow_up,
)
from app.services.interview_questions_service import QuestionCategory
from app.services.local_models import VisionClient
from app.services.practice_report_service import speaks_for_self
from app.services.video_practice_service import quoted_strengths, review_content

MAX_EVIDENCE, MAX_QUOTE_CHARS = 3, 240


class Turn(CamelModel):
    question: str = Field(min_length=1, max_length=600)
    answer: str = Field("", max_length=3000)
    follow_up: bool = False


class Topic(CamelModel):
    """Question de l'entreprise, puis ses relances."""

    criterion: str = Field(min_length=1, max_length=60)
    turns: list[Turn] = Field([], max_length=3)


class Level(str, Enum):
    SOLID = "SOLID"
    PARTIAL = "PARTIAL"
    WEAK = "WEAK"
    # Hors sujet en apparence, ou autre langue : les règles ne savent pas, une personne doit lire.
    TO_CHECK = "TO_CHECK"
    NONE = "NONE"


class Shown(str, Enum):
    SITUATION = "SITUATION"
    ROLE = "ROLE"
    ACTION = "ACTION"
    RESULT = "RESULT"
    EXPLANATION = "EXPLANATION"
    LINK_TO_JOB = "LINK_TO_JOB"
    DETAIL = "DETAIL"


class Evidence(CamelModel):
    quote: str
    shows: Shown


class CriterionNote(CamelModel):
    criterion: str
    level: Level
    evidence: list[Evidence]
    missing: list[Shown]


class InterviewNotes(CamelModel):
    criteria: list[CriterionNote]
    engine: str


def _exchanges(turns: list[Turn]) -> list[Exchange]:
    # La catégorie ne sert qu'à la simulation.
    return [Exchange(category=QuestionCategory.COMPORTEMENTAL, question=t.question, answer=t.answer, follow_up=t.follow_up) for t in turns]


async def follow_up_question(turns: list[Turn], others: list[str], title: str | None, vlm: VisionClient) -> str | None:
    """Relance sur la dernière réponse, None si elle suffit. `others` : questions de l'entreprise à ne pas poser en avance."""
    history = _exchanges(turns)
    if not history[-1].answer.strip():
        return None
    found = follow_up_gap(history, Difficulty.STANDARD)
    if found is None:
        return None
    gap, ready_made = found
    worded = await tried(worded_follow_up(gap, history, others, title, Difficulty.STANDARD, vlm)) if vlm.configured else None
    return worded or ready_made


# ───── Notes ─────

_FRENCH = {"le", "la", "les", "de", "des", "du", "un", "une", "et", "en", "je", "que", "qui", "dans", "pour", "avec", "sur", "est", "nous",
           "mon", "ma", "mes", "ce", "on", "pas", "plus", "au", "par", "il", "ai", "été"}
_PASSAGES = [
    (Shown.RESULT, re.compile(r"\d|\b(résultat|gagn|réduit|augment|amélior|livré|permis)", re.I)),
    (Shown.ACTION, re.compile(r"\bj['’](ai|avais|étais)\b", re.I)),
    (Shown.SITUATION, re.compile(r"\b(par exemple|chez|lors d|mon projet|un projet)\b", re.I)),
]


def _in_french(text: str) -> bool:
    words = re.findall(r"[^\W\d_]+", text.casefold())
    return len(words) < 8 or sum(w in _FRENCH for w in words) >= 0.12 * len(words)


def telling_passages(answer: str) -> list[Evidence]:
    """Phrases de la réponse qui contiennent un résultat, une action ou une situation, une par aspect."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?…])\s+|\n+", answer) if len(s.split()) >= 4]
    found: list[Evidence] = []
    for shown, pattern in _PASSAGES:
        quote = next((s for s in sentences if pattern.search(s) and s not in {e.quote for e in found}), None)
        if quote:
            # Une longue phrase est coupée entre deux mots : le début reste mot pour mot.
            cut = quote if len(quote) <= MAX_QUOTE_CHARS else quote[:MAX_QUOTE_CHARS].rsplit(" ", 1)[0]
            found.append(Evidence(quote=cut, shows=shown))
    return found


def _level(item: PracticeAnswer) -> tuple[Level, list[Shown]]:
    checks = answer_checks(item)
    if checks is None:
        return Level.NONE, []
    if not checks["relevant"] or not _in_french(item.answer):
        return Level.TO_CHECK, []
    developed, example, result = checks["long_enough"], checks["example"], checks["result"]
    if asks_for_a_story(item.question):
        gaps = {Shown.SITUATION: example, Shown.ROLE: speaks_for_self(item.answer), Shown.RESULT: result, Shown.DETAIL: developed}
        score = example + result
    else:
        gaps = {Shown.SITUATION: example or result, Shown.DETAIL: developed}
        score = (example or result) + developed
    return [Level.WEAK, Level.PARTIAL, Level.SOLID][score], [shown for shown, ok in gaps.items() if not ok]


async def _note(topic: Topic, title: str | None, vlm: VisionClient) -> tuple[CriterionNote, bool]:
    """(note, passages choisis par le modèle)"""
    merged = by_question(_exchanges(topic.turns))
    if not merged:
        return CriterionNote(criterion=topic.criterion, level=Level.NONE, evidence=[], missing=[]), False
    item = merged[0][1]
    level, missing = _level(item)
    evidence, by_model = [], False
    if level != Level.NONE:
        review = await review_content(item, title, vlm) if vlm.configured else None
        chosen = quoted_strengths(review.strengths, item.answer) if review else {}
        by_model = bool(chosen)
        evidence = [Evidence(quote=quote, shows=Shown(aspect.value)) for aspect, quote in chosen.items()] or telling_passages(item.answer)
    return CriterionNote(criterion=topic.criterion, level=level, evidence=evidence[:MAX_EVIDENCE], missing=missing), by_model


async def interview_notes(topics: list[Topic], title: str | None, vlm: VisionClient) -> InterviewNotes:
    """Une note par critère, dans l'ordre des questions. Un appel du modèle à la fois : il sert aussi les entretiens en cours."""
    noted = [await _note(topic, title, vlm) for topic in topics]
    return InterviewNotes(criteria=[note for note, _ in noted], engine=vlm.model if any(by_model for _, by_model in noted) else "rules")
