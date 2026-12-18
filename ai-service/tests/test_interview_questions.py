"""AI-INT-01 — questions d'entretien personnalisées (moteur à règles par défaut, LLM contrôlé)."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.common import CVParsingResult, ParsedExperience
from app.schemas.enums import ExperienceLevel
from app.services.cv_store import save_parsed_cv
from app.services.interview_questions_service import (
    MAX_QUESTIONS, MIN_QUESTIONS, QuestionCategory, interview_questions_rules,
)
from app.services.job_analysis_service import save_job_analysis
from app.services.llm_client import LLMError
from tests.samples import CV, job

client = TestClient(app)
URL = "/api/v1/ai/interview/questions"


@pytest.fixture
def rules_engine(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


def _store(db_session, offer=None, cv=CV):
    candidate_id = uuid.uuid4()
    offer = offer or job(("Java", "Spring Boot", "PostgreSQL", "Kubernetes", "GraphQL"))
    save_parsed_cv(db_session, candidate_id, "0" * 64, cv)
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    return candidate_id, offer.job_id


def _ask(candidate_id, job_id):
    return client.post(URL, json={"candidateId": str(candidate_id), "jobId": str(job_id)})


def _categories(questions):
    return [q["category"] for q in questions]


def test_rules_give_8_to_10_questions_grouped_with_one_per_missing_skill(rules_engine, db_session):
    response = _ask(*_store(db_session))

    assert response.status_code == 200
    body = response.json()
    assert body["missingSkills"] == ["Kubernetes", "GraphQL"]
    assert body["engine"] == "rules"
    questions = body["questions"]
    assert MIN_QUESTIONS <= len(questions) <= MAX_QUESTIONS
    categories = _categories(questions)
    order = [c.value for c in QuestionCategory]
    assert categories == sorted(categories, key=order.index)
    assert set(categories) == set(order)
    missing = [q for q in questions if q["category"] == "COMPETENCES_MANQUANTES"]
    assert [q["skills"] for q in missing] == [["Kubernetes"], ["GraphQL"]]
    assert "Kubernetes" in missing[0]["question"]
    technique = [q for q in questions if q["category"] == "TECHNIQUE"]
    assert technique[0]["skills"] == ["Java"] and "Java" in technique[0]["question"]
    experience = [q for q in questions if q["category"] == "EXPERIENCE"]
    assert "Acme" in experience[0]["question"] and "Backend Developer" in experience[0]["question"]
    assert all(q["purpose"] and q["question"][-1] in "?." for q in questions)


def test_rules_are_deterministic(rules_engine, db_session):
    ids = _store(db_session)
    assert _ask(*ids).json() == _ask(*ids).json()


def test_cv_not_analysed_gives_422_and_unknown_job_404(rules_engine, db_session):
    candidate_id, job_id = _store(db_session)
    response = _ask(uuid.uuid4(), job_id)
    assert response.status_code == 422
    assert "CV du candidat non analysé" in response.json()["message"]
    assert _ask(candidate_id, uuid.uuid4()).status_code == 404


def test_invalid_body_gives_422(rules_engine):
    assert client.post(URL, json={"candidateId": "nope"}).status_code == 422


def test_many_missing_skills_are_all_covered_within_10_questions():
    offer = job(("Java", "Rust", "Go", "Kotlin", "Scala", "Elixir", "Haskell", "Erlang", "OCaml"))
    missing = ["Rust", "Go", "Kotlin", "Scala", "Elixir", "Haskell", "Erlang", "OCaml"]

    questions = interview_questions_rules(CV, offer, missing)

    assert len(questions) == MAX_QUESTIONS
    gap = [q for q in questions if q.category == QuestionCategory.COMPETENCES_MANQUANTES]
    assert len(gap) == 6
    assert [s for q in gap for s in q.skills] == missing
    assert "Haskell, Erlang et OCaml" in gap[-1].question
    assert not [q for q in questions if q.category == QuestionCategory.COMPORTEMENTAL]
    assert {q.category for q in questions} >= {QuestionCategory.TECHNIQUE, QuestionCategory.EXPERIENCE}


def test_no_gap_and_empty_cv_still_give_generic_questions():
    empty = CVParsingResult(skills=[], experiences=[], education=[], languages=[])
    offer = job((), title=None, level=ExperienceLevel.JUNIOR)

    questions = interview_questions_rules(empty, offer, [])

    assert len(questions) == MIN_QUESTIONS + 1
    assert not [q for q in questions if q.category == QuestionCategory.COMPETENCES_MANQUANTES]
    assert any("ce poste" in q.question for q in questions)


def test_junior_profile_for_senior_job_gets_a_level_question():
    junior = CVParsingResult(
        skills=["Java"], education=[], languages=[],
        experiences=[ParsedExperience(title="Stagiaire", company="Beta", start_date=date(2025, 1, 1),
                                      end_date=date(2025, 6, 1), description="Stage Java")],
    )

    questions = interview_questions_rules(junior, job(("Java",), level=ExperienceLevel.SENIOR), [])

    assert any("profil senior" in q.question for q in questions if q.category == QuestionCategory.EXPERIENCE)


def _llm_questions(missing=("Kubernetes", "GraphQL"), count=8):
    questions = [{"category": "COMPETENCES_MANQUANTES", "question": f"Avez-vous déjà utilisé {s} en projet ?",
                  "skills": [s], "purpose": f"Niveau sur {s}."} for s in missing]
    while len(questions) < count:
        questions.append({"category": "TECHNIQUE", "question": "Comment testez-vous un service Spring Boot ?",
                          "skills": ["Spring Boot", "Terraform"], "purpose": "Pratique des tests."})
    questions.append(questions.pop(0))  # désordre : le service retrie par catégorie
    return {"questions": questions}


def test_llm_questions_are_kept_sorted_and_grounded(stub_llm, db_session):
    stub_llm.reply({"missingSkills": ["Kubernetes", "GraphQL"]}, _llm_questions())

    body = _ask(*_store(db_session)).json()

    assert body["engine"] == "llm"
    assert len(body["questions"]) == 8
    assert body["questions"][0]["category"] == "TECHNIQUE"
    assert body["questions"][0]["skills"] == ["Spring Boot"]  # Terraform n'est pas dans l'offre
    assert "Kubernetes" in stub_llm.calls[1]["user"]


@pytest.mark.parametrize("reply", [
    _llm_questions(missing=("Kubernetes",)),  # GraphQL n'est pas couvert
    _llm_questions(count=4),                    # trop peu de questions
    {"questions": "pas une liste"},             # non conforme au schéma
])
def test_incomplete_llm_output_falls_back_to_rules(stub_llm, db_session, reply):
    stub_llm.reply({"missingSkills": ["Kubernetes", "GraphQL"]}, reply)

    body = _ask(*_store(db_session)).json()

    assert body["engine"] == "rules"
    assert MIN_QUESTIONS <= len(body["questions"]) <= MAX_QUESTIONS


def test_llm_failure_on_gap_gives_502(stub_llm, db_session):
    stub_llm.error = LLMError("OpenRouter a répondu 500.")
    assert _ask(*_store(db_session)).status_code == 502
