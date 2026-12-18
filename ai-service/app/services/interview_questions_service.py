"""Questions d'entretien personnalisées pour un candidat et une offre (AI-INT-01).

Deux moteurs, comme le reste du service :
- règles (par défaut, sans clé OpenRouter) : questions en français construites à partir des compétences de
  l'offre, des expériences du CV et des compétences manquantes (skill gap) ;
- LLM : le modèle rédige les questions ; une sortie qui oublie une compétence manquante, sort de 8..10
  questions ou n'est pas conforme au schéma est remplacée par celle des règles (aucune question inventée hors
  de l'offre et du CV n'est gardée).
"""

from __future__ import annotations

import json
import logging
from enum import Enum

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings
from app.schemas.common import CamelModel, CVParsingResult, ParsedExperience
from app.services.grounding import normalize
from app.services.job_analysis_service import AnalyzedJob
from app.services.llm_client import LLMError, OpenRouterClient
from app.services.rules_job import years_expected
from app.services.rules_match import cv_skill_keys, experience_years
from app.services.skill_gap_service import analyze_skill_gap
from app.services.skills_catalog import skill_key

log = logging.getLogger(__name__)

MIN_QUESTIONS = 8
MAX_QUESTIONS = 10
# Au-delà, les compétences manquantes restantes sont regroupées dans une seule question.
MAX_MISSING_QUESTIONS = 6


class QuestionCategory(str, Enum):
    TECHNIQUE = "TECHNIQUE"
    EXPERIENCE = "EXPERIENCE"
    COMPETENCES_MANQUANTES = "COMPETENCES_MANQUANTES"
    COMPORTEMENTAL = "COMPORTEMENTAL"


CATEGORY_ORDER = list(QuestionCategory)


class InterviewQuestion(CamelModel):
    category: QuestionCategory
    question: str
    # Compétences de l'offre visées par la question (toujours renseigné pour COMPETENCES_MANQUANTES).
    skills: list[str] = []
    # Ce que la réponse permet d'évaluer, pour le recruteur.
    purpose: str


class InterviewQuestionsResult(CamelModel):
    """Réponse de POST /api/v1/ai/interview/questions — DATA_MODEL.md §4.9."""

    questions: list[InterviewQuestion]
    missing_skills: list[str]
    engine: str


# ───── Moteur à règles ─────

_TECH_TEMPLATES = [
    ("Décrivez un projet récent où vous avez utilisé {skill} : quel problème résolviez-vous et quels choix "
     "techniques avez-vous faits ?", "Maîtrise concrète de {skill} et capacité à justifier ses choix."),
    ("Quelles bonnes pratiques appliquez-vous avec {skill}, et comment vérifiez-vous la qualité de ce que vous "
     "livrez ?", "Profondeur de la pratique de {skill} (qualité, tests, pièges connus)."),
    ("Quelle est la difficulté la plus marquante que vous avez rencontrée avec {skill}, et comment l'avez-vous "
     "résolue ?", "Autonomie et méthode de résolution de problèmes sur {skill}."),
    ("Comment expliqueriez-vous les concepts clés de {skill} à un collègue qui débute ?",
     "Compréhension des fondamentaux de {skill} et pédagogie."),
]
_TECH_GENERIC = [
    ("Quelle architecture proposeriez-vous pour une première fonctionnalité du poste de {title}, et pourquoi ?",
     "Vision d'ensemble et capacité à structurer une solution."),
    ("Comment vous assurez-vous de la qualité et de la maintenabilité du code que vous écrivez ?",
     "Rigueur technique (tests, revue de code, lisibilité)."),
    ("Comment vous tenez-vous à jour sur les technologies de votre domaine ?",
     "Curiosité et veille technologique."),
    ("Décrivez la façon dont vous diagnostiquez un problème en production.",
     "Méthode de diagnostic et sang-froid."),
]
_EXP_TEMPLATES = [
    ("Chez {company}, en tant que {title}, quelle a été votre réalisation la plus importante et quelle était votre "
     "contribution personnelle ?", "Impact réel et part personnelle dans le poste de {title}."),
    ("Qu'avez-vous appris de votre poste de {title} chez {company} qui vous servirait directement ici ?",
     "Transfert de l'expérience acquise chez {company} vers le poste."),
]
_EXP_GENERIC = [
    ("Racontez un projet, professionnel ou académique, que vous avez porté de bout en bout.",
     "Capacité à mener un projet complet."),
    ("Quelle expérience vous a le plus fait progresser, et pourquoi ?", "Recul sur son parcours."),
    ("Dans quel type d'équipe et d'organisation avez-vous le plus contribué ?", "Contexte de travail idéal."),
]
_MISSING_TEMPLATES = [
    ("L'offre demande {skill}, qui n'apparaît pas dans votre CV : l'avez-vous déjà approché (formation, projet "
     "personnel, veille) ?", "Niveau réel sur {skill}, absent du CV."),
    ("{skill} est attendu sur le poste mais absent de votre CV : comment organiseriez-vous votre montée en "
     "compétence pendant vos premières semaines ?",
     "Capacité à combler l'écart sur {skill}."),
]
_BEHAVIOR = [
    ("Qu'est-ce qui vous attire dans ce poste de {title} ?", "Motivation et compréhension du poste."),
    ("Racontez un désaccord avec un collègue : comment l'avez-vous résolu ?",
     "Communication et gestion des désaccords."),
    ("Comment priorisez-vous quand plusieurs demandes urgentes arrivent en même temps ?",
     "Organisation et gestion des priorités."),
]


def _list(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} et {items[-1]}"


def _question(category: QuestionCategory, template: tuple[str, str], skills: list[str] | None = None,
              **values: str) -> InterviewQuestion:
    text, purpose = template
    return InterviewQuestion(category=category, question=text.format(**values), skills=skills or [],
                             purpose=purpose.format(**values))


def _technique_pool(cv: CVParsingResult, job: AnalyzedJob, missing: list[str], title: str) -> list[InterviewQuestion]:
    """Compétences de l'offre que le candidat possède, dans l'ordre de l'offre, puis questions génériques."""
    owned = cv_skill_keys(cv)
    missing_keys = {skill_key(s) for s in missing}
    skills = [s for s in dict.fromkeys(job.analysis.required_skills)
              if skill_key(s) in owned and skill_key(s) not in missing_keys]
    pool = [_question(QuestionCategory.TECHNIQUE, _TECH_TEMPLATES[i % len(_TECH_TEMPLATES)], [skill], skill=skill)
            for i, skill in enumerate(skills)]
    pool += [_question(QuestionCategory.TECHNIQUE, template, title=title) for template in _TECH_GENERIC]
    return pool


def _experience_pool(cv: CVParsingResult, job: AnalyzedJob, title: str) -> list[InterviewQuestion]:
    """Expériences du CV, de la plus récente à la plus ancienne, puis l'écart d'années, puis du générique."""
    recent: list[ParsedExperience] = sorted(cv.experiences, key=lambda e: e.start_date, reverse=True)
    pool = [_question(QuestionCategory.EXPERIENCE, _EXP_TEMPLATES[i % len(_EXP_TEMPLATES)],
                      title=e.title, company=e.company)
            for i, e in enumerate(recent[:2])]
    expected = years_expected(job.analysis.experience_level)
    if expected and experience_years(cv) < expected:
        level = job.analysis.experience_level.value.lower()
        pool.insert(min(1, len(pool)), InterviewQuestion(
            category=QuestionCategory.EXPERIENCE,
            question=(f"Le poste vise un profil {level} (environ {expected} ans d'expérience) : quelles situations "
                      "vécues montrent que vous êtes prêt pour ce niveau de responsabilité ?"),
            purpose="Écart entre l'expérience du CV et le niveau attendu."))
    pool += [_question(QuestionCategory.EXPERIENCE, template) for template in _EXP_GENERIC]
    return pool


def _missing_questions(missing: list[str]) -> list[InterviewQuestion]:
    """Une question par compétence manquante ; au-delà de 6, les dernières sont regroupées dans la sixième."""
    single = missing if len(missing) <= MAX_MISSING_QUESTIONS else missing[:MAX_MISSING_QUESTIONS - 1]
    questions = [_question(QuestionCategory.COMPETENCES_MANQUANTES, _MISSING_TEMPLATES[i % len(_MISSING_TEMPLATES)],
                           [skill], skill=skill)
                 for i, skill in enumerate(single)]
    rest = missing[len(single):]
    if rest:
        questions.append(InterviewQuestion(
            category=QuestionCategory.COMPETENCES_MANQUANTES,
            question=f"L'offre mentionne aussi {_list(rest)} : lesquelles avez-vous déjà pratiquées, même ponctuellement ?",
            skills=rest, purpose="Niveau sur les autres compétences absentes du CV."))
    return questions


def interview_questions_rules(cv: CVParsingResult, job: AnalyzedJob, missing: list[str]) -> list[InterviewQuestion]:
    """8 à 10 questions : toutes les compétences manquantes, puis technique, expérience et comportemental
    complétés à tour de rôle (2 techniques, 2 d'expérience et 1 comportementale au départ)."""
    title = job.title or "ce poste"
    pools = {
        QuestionCategory.TECHNIQUE: _technique_pool(cv, job, missing, title),
        QuestionCategory.EXPERIENCE: _experience_pool(cv, job, title),
        QuestionCategory.COMPORTEMENTAL: [_question(QuestionCategory.COMPORTEMENTAL, t, title=title) for t in _BEHAVIOR],
    }
    gap = _missing_questions(missing)
    counts = {QuestionCategory.TECHNIQUE: 2, QuestionCategory.EXPERIENCE: 2, QuestionCategory.COMPORTEMENTAL: 1}
    # Trop de questions : on retire d'abord le comportemental, puis on garde au moins 1 technique et 1 expérience.
    for category in (QuestionCategory.COMPORTEMENTAL, QuestionCategory.TECHNIQUE, QuestionCategory.EXPERIENCE):
        floor = 0 if category == QuestionCategory.COMPORTEMENTAL else 1
        while len(gap) + sum(counts.values()) > MAX_QUESTIONS and counts[category] > floor:
            counts[category] -= 1
    limits = {QuestionCategory.TECHNIQUE: 4, QuestionCategory.EXPERIENCE: 3, QuestionCategory.COMPORTEMENTAL: 3}
    cycle = [QuestionCategory.TECHNIQUE, QuestionCategory.EXPERIENCE, QuestionCategory.COMPORTEMENTAL]
    target = max(MIN_QUESTIONS + 1, len(gap) + sum(counts.values()))
    i = 0
    while len(gap) + sum(counts.values()) < min(target, MAX_QUESTIONS):
        category = cycle[i % len(cycle)]
        if counts[category] < limits[category]:
            counts[category] += 1
        i += 1
    selected = gap + [q for category, pool in pools.items() for q in pool[:counts[category]]]
    return sorted(selected, key=lambda q: CATEGORY_ORDER.index(q.category))


# ───── Moteur LLM ─────

SYSTEM_PROMPT = """Tu prépares un entretien de recrutement en français. Tu réponds UNIQUEMENT par un objet JSON :
{"questions": [{"category": "TECHNIQUE"|"EXPERIENCE"|"COMPETENCES_MANQUANTES"|"COMPORTEMENTAL",
"question": string, "skills": [string], "purpose": string}]}
- 8 à 10 questions ouvertes, précises, ancrées dans l'offre et le CV fournis ; n'invente aucun fait.
- TECHNIQUE : compétences de l'offre présentes dans le CV ; EXPERIENCE : expériences du CV ;
  COMPETENCES_MANQUANTES : au moins une question par compétence de missingSkills, la compétence recopiée dans skills ;
  COMPORTEMENTAL : motivation, communication, organisation.
- purpose : en une phrase, ce que la réponse permet d'évaluer.
- Aucune question sur l'âge, la famille, la santé, l'origine, la religion ou toute donnée sensible."""


class _LLMQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: QuestionCategory
    question: str = Field(min_length=10, max_length=500)
    skills: list[str] = []
    purpose: str = Field(min_length=3, max_length=300)


class _LLMQuestions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questions: list[_LLMQuestion]


def accept_llm_questions(output: _LLMQuestions, job: AnalyzedJob, missing: list[str]) -> list[InterviewQuestion] | None:
    """Garde la sortie du LLM si elle a 8..10 questions et couvre chaque compétence manquante, sinon None.

    Les compétences citées hors de l'offre sont retirées (anti-hallucination)."""
    if not MIN_QUESTIONS <= len(output.questions) <= MAX_QUESTIONS:
        return None
    required = {normalize(s): s for s in job.analysis.required_skills}
    questions = []
    for q in output.questions:
        skills = list(dict.fromkeys(required[normalize(s)] for s in q.skills if normalize(s) in required))
        questions.append(InterviewQuestion(category=q.category, question=q.question.strip(), skills=skills,
                                           purpose=q.purpose.strip()))
    covered = {normalize(s) for q in questions if q.category == QuestionCategory.COMPETENCES_MANQUANTES for s in q.skills}
    if any(normalize(s) not in covered for s in missing):
        return None
    return sorted(questions, key=lambda q: CATEGORY_ORDER.index(q.category))


async def generate_interview_questions(cv: CVParsingResult, job: AnalyzedJob,
                                       llm: OpenRouterClient) -> InterviewQuestionsResult:
    missing = (await analyze_skill_gap(cv, job, llm)).missing_skills
    if settings.ai_engine != "rules":
        prompt = (
            f"Poste : {job.title or 'non précisé'} (niveau {job.analysis.experience_level.value})\n"
            f"Compétences de l'offre : {json.dumps(job.analysis.required_skills, ensure_ascii=False)}\n"
            f"missingSkills : {json.dumps(missing, ensure_ascii=False)}\n"
            f"Compétences du CV : {json.dumps(cv.skills, ensure_ascii=False)}\n"
            "Expériences du CV : "
            + json.dumps([f"{e.title} chez {e.company} : {e.description}"[:300] for e in cv.experiences],
                         ensure_ascii=False)
        )
        try:
            output = await llm.complete_json(SYSTEM_PROMPT, prompt, _LLMQuestions)
        except LLMError as exc:
            log.warning("Questions d'entretien : sortie du LLM rejetée (%s), questions par règles", exc)
            output = None
        questions = accept_llm_questions(output, job, missing) if output else None
        if questions is not None:
            return InterviewQuestionsResult(questions=questions, missing_skills=missing, engine="llm")
        log.warning("Questions d'entretien du LLM incomplètes pour l'offre %s, questions par règles", job.job_id)
    return InterviewQuestionsResult(questions=interview_questions_rules(cv, job, missing), missing_skills=missing,
                                    engine="rules")
