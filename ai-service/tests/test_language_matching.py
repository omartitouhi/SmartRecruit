"""AI-MATCH-06 : critère « Langues » et diplôme minimum de l'offre."""

import asyncio
import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.common import CandidateLanguage, ParsedEducation
from app.schemas.enums import EducationLevel, LanguageLevel
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import find_job, save_job_analysis
from app.services.languages import language_key
from app.services.matching_service import InsufficientDataError, score_match
from app.services.recommendation_service import recommend_jobs
from app.services.rules_match import MANDATORY_CAP, recommend_candidates_rules, recommend_rules
from app.services.scoring import CRITERIA_WEIGHTS, CRITERIA_WEIGHTS_WITH_LANGUAGES
from tests.samples import CV, EVALUATION, job

client = TestClient(app)
LABELS = ["Compétences techniques", "Expérience", "Formation", "Langues"]


@pytest.fixture(autouse=True)
def rules_engine(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


def _score(offer, languages=None, cv=CV, llm=None):
    profile = [CandidateLanguage(language=name, level=level) for name, level in languages or []]
    return asyncio.run(score_match(cv, offer, llm, candidate_languages=profile))


def _languages(required, languages=None, cv=CV):
    """(sous-score, explication) du critère « Langues »."""
    criterion = _score(job(languages=required), languages, cv).criteria[3]
    assert criterion.label == "Langues"
    return round(criterion.contribution / criterion.weight, 1) if criterion.weight else None, criterion.explanation


# ───── Répartition des poids ─────

def test_weight_split_with_and_without_required_languages():
    assert CRITERIA_WEIGHTS == {"skills": 0.5, "experience": 0.3, "education": 0.2}
    assert CRITERIA_WEIGHTS_WITH_LANGUAGES == {
        "skills": 0.45, "experience": 0.25, "education": 0.15, "languages": 0.15}
    assert sum(CRITERIA_WEIGHTS_WITH_LANGUAGES.values()) == pytest.approx(1)


def test_required_languages_add_a_fourth_criterion():
    result = _score(job(languages=[("Anglais", "B2")]), [("Anglais", "C1")])
    assert [c.label for c in result.criteria] == LABELS
    assert [c.weight for c in result.criteria] == [0.45, 0.25, 0.15, 0.15]
    # 3 compétences sur 4, expérience, formation et langues au complet : 0,45 × 75 + 55
    assert result.score == 88.8
    assert sum(c.contribution for c in result.criteria) == pytest.approx(result.score, abs=0.1)


def test_no_required_language_keeps_three_criteria_whatever_the_profile():
    result = _score(job(), [("Anglais", "A1")])
    assert [c.label for c in result.criteria] == LABELS[:3]
    assert result == _score(job())


# ───── Niveaux ─────

@pytest.mark.parametrize("minimum, level, expected", [
    ("B2", "B2", 100.0), ("B2", "NATIVE", 100.0), ("A1", "A1", 100.0), ("C2", "NATIVE", 100.0),
    ("B2", "B1", 75.0), ("C1", "A1", 20.0), ("NATIVE", "C2", 85.7), ("B2", None, 100.0),
])
def test_credit_follows_the_cefr_order(minimum, level, expected):
    assert _languages([("Anglais", minimum)], [("Anglais", level)])[0] == pytest.approx(expected, abs=0.1)


def test_explanation_names_low_unconfirmed_and_missing_languages():
    score, text = _languages([("Anglais", "C1"), ("Français", "NATIVE"), ("Allemand", "B1")], [("Anglais", "B1")])
    assert score == pytest.approx(100 * (3 / 5 + 1 + 0) / 3, abs=0.1)
    assert text == ("2 langues requises sur 3 connues (Anglais, Français) ; niveau inférieur au minimum : "
                    "Anglais (B1, attendu C1) ; niveau à confirmer : Français (attendu langue maternelle) ; "
                    "manquante : Allemand.")


def test_absent_languages_give_zero():
    assert _languages([("Allemand", "A1")]) == (0, "La langue requise n'est pas mentionnée ; manquante : Allemand.")
    score, text = _languages([("Allemand", "A1"), ("Chinois", "A1")])
    assert score == 0
    assert text == "Aucune des 2 langues requises n'est mentionnée ; manquantes : Allemand, Chinois."


def test_same_language_required_twice_counts_once_at_the_highest_level():
    score, text = _languages([("Anglais", "B1"), ("English", "C1"), ("anglais", "A2")], [("Anglais", "B1")])
    assert score == 60.0
    assert "sur 1 connue (Anglais)" in text and "attendu C1" in text


# ───── Noms et sources ─────

@pytest.mark.parametrize("first, second", [
    ("Anglais", "ENGLISH"), ("Français", "francais"), ("Français", "French"), ("Anglais (B2)", "English - fluent"),
    ("Néerlandais", "Dutch"), ("Swahili", "swahili (B1)"), ("Swahili C1", "SWAHILI"), ("العربية", "العربية"),
])
def test_language_names_are_compared_loosely(first, second):
    assert language_key(first) == language_key(second)


@pytest.mark.parametrize("first, second", [
    ("Anglais", "Allemand"), ("Langue des signes française", "Français"), ("العربية", "中文"), ("Swahili", "Wolof"),
])
def test_different_languages_stay_different(first, second):
    assert language_key(first) != language_key(second)


def test_profile_level_wins_and_the_cv_completes_it():
    cv = CV.model_copy(update={"languages": ["English C1", "Arabe (langue maternelle)"]})
    assert _languages([("Anglais", "C1")], cv=cv)[0] == 100
    assert _languages([("Anglais", "C1")], [("Anglais", "B1")], cv)[0] == 60
    assert "à confirmer" not in _languages([("Anglais", "C1")], [("Anglais", None)], cv)[1]
    assert _languages([("Arabe", "NATIVE")], [("Allemand", "B1")], cv)[0] == 100
    assert _languages([("Anglais", "C1")], [("English", "C1"), ("Anglais", "A1")])[0] == 100


def test_no_language_anywhere_is_insufficient_data_not_a_zero():
    cv = CV.model_copy(update={"languages": []})
    score, text = _languages([("Anglais", "B2")], cv=cv)
    assert score is None and text.startswith("Données insuffisantes : aucune langue")
    result = _score(job(languages=[("Anglais", "B2")]), cv=cv)
    assert sum(c.weight for c in result.criteria) == pytest.approx(1, abs=0.001)


def test_languages_alone_never_give_a_score():
    cv = CV.model_copy(update={"skills": [], "experiences": [], "education": []})
    offer = job(languages=[("Anglais", "B2")])
    with pytest.raises(InsufficientDataError):
        _score(offer, [("Anglais", "C2")], cv)
    assert recommend_candidates_rules(offer, {uuid.uuid4(): cv}).recommendations == []


def test_languages_alone_never_give_a_score_with_the_llm_either(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    unknown = {"subScore": None, "explanation": "non évaluable."}
    stub_llm.reply({"skills": unknown, "experience": unknown, "education": unknown})
    with pytest.raises(InsufficientDataError):
        _score(job(languages=[("Anglais", "B2")]), [("Anglais", "C2")], llm=stub_llm)


def test_mandatory_skill_cap_still_applies():
    offer = job(declared=[{"name": "Java", "weight": 5}, {"name": "Kubernetes", "weight": 1}],
                languages=[("Anglais", "B2")])
    result = _score(offer, [("Anglais", "C2")])
    assert result.score == MANDATORY_CAP and result.uncapped_score > MANDATORY_CAP
    assert result.missing_mandatory_skills == ["Kubernetes"] and len(result.criteria) == 4


# ───── Diplôme minimum ─────

def _education(minimum, *degrees, level=None):
    cv = CV.model_copy(update={"education": [ParsedEducation(degree=d, institution="X", year=2020) for d in degrees]})
    criterion = _score(job(min_education=minimum, **({"level": level} if level else {})), cv=cv).criteria[2]
    return round(criterion.contribution / criterion.weight, 1) if criterion.weight else None, criterion.explanation


@pytest.mark.parametrize("minimum, degree, expected", [
    ("BAC", "Baccalauréat", 100.0), ("BAC_2", "BTS Informatique", 100.0), ("BAC_3", "Master", 100.0),
    ("BAC_5", "Diplôme d'ingénieur", 100.0), ("BAC_8", "Doctorat", 100.0), ("BAC_8", "Bac+8", 100.0),
    ("BAC_3", "Bac +4 Gestion", 100.0),
    ("BAC_5", "Licence", 60.0), ("BAC_8", "Master", 62.5), ("BAC_2", "Baccalauréat", 50.0),
])
def test_minimum_education_uses_the_degree_scale(minimum, degree, expected):
    score, text = _education(minimum, degree)
    assert score == expected
    assert ("inférieur au minimum" in text) == (expected < 100)
    assert ("conforme au minimum" in text) == (expected == 100)


def test_candidate_below_the_minimum_is_penalised_and_told_so():
    assert _education("BAC_5", "Baccalauréat", "Licence Informatique") == (
        60.0, "Diplôme le plus élevé identifié : Licence Informatique, inférieur au minimum demandé (bac +5).")


def test_minimum_education_replaces_the_degree_derived_from_the_level():
    # Offre SENIOR : bac +5 attendu par défaut, licence à 60 % ; le minimum bac +3 de l'offre l'emporte.
    assert _education(None, "Licence")[0] == 60.0
    assert _education("BAC_3", "Licence")[0] == 100.0


def test_unknown_degree_is_never_presented_as_below():
    score, text = _education("BAC_5", "Formation interne")
    assert score is None
    assert "à confirmer" in text and "inférieur" not in text
    score, text = _education("BAC_5", "Licence", "Formation interne")
    assert score == 60.0
    assert text.endswith("inférieur au minimum demandé (bac +5) ; niveau non identifié, à confirmer : Formation interne.")


# ───── Moteur LLM ─────

def test_llm_engine_gets_languages_and_minimum_education_from_the_code(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.reply(EVALUATION)
    result = _score(job(languages=[("Anglais", "C1")], min_education="BAC_8"), [("Anglais", "B1")], llm=stub_llm)
    skills, experience, education, languages = result.criteria
    assert skills.explanation == EVALUATION["skills"]["explanation"]
    assert experience.contribution == 0.25 * 80
    assert "inférieur au minimum demandé (bac +8)" in education.explanation
    assert languages.contribution == pytest.approx(0.15 * 60)


# ───── Recommandations ─────

def test_recommendations_in_both_directions_match_the_score():
    offer = job(languages=[("Allemand", "B2"), ("Anglais", "B2")], min_education="BAC_8")
    expected = _score(offer).score
    assert expected < _score(job()).score
    assert recommend_rules(CV, [offer]).recommendations[0].score == expected
    ranked = recommend_candidates_rules(offer, {uuid.uuid4(): CV}).recommendations[0]
    assert ranked.score == expected
    assert "manquante : Allemand" in ranked.explanation
    assert "inférieur au minimum demandé (bac +8)" in ranked.explanation


def test_llm_recommendations_receive_the_requirements_only_when_there_are_some(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    plain, demanding = job(), job(languages=[("Allemand", "B2")], min_education="BAC_5")
    stub_llm.reply({"recommendations": []}, {"recommendations": []})
    asyncio.run(recommend_jobs(CV, [plain], stub_llm))
    asyncio.run(recommend_jobs(CV, [plain, demanding], stub_llm))
    before, after = stub_llm.calls
    assert "requiredLanguages" not in before["system"] + before["user"] and "languages" not in before["user"]
    assert "requiredLanguages" in after["system"]
    assert '"requiredLanguages": [{"language": "Allemand", "minLevel": "B2"}]' in after["user"]
    assert '"minEducation": "BAC_5"' in after["user"] and '"languages": ["Français", "Anglais"]' in after["user"]


# ───── Bout en bout : analyse puis score ─────

DESCRIPTION = "Développeur Java et Spring Boot pour nos microservices."


def _analyze(job_id, **extra):
    return client.post("/api/v1/ai/job-analysis/analyze",
                       json={"jobId": str(job_id), "description": DESCRIPTION, **extra})


def test_requirements_flow_from_the_analysis_to_the_score(db_session):
    job_id, candidate_id = uuid.uuid4(), uuid.uuid4()
    save_parsed_cv(db_session, candidate_id, "0" * 64, CV)
    response = _analyze(job_id, requiredLanguages=[{"language": "Anglais", "minLevel": "C1"}], minEducation="BAC_5")
    assert response.status_code == 200
    assert set(response.json()) == {"requiredSkills", "experienceLevel", "seniority"}
    stored = find_job(db_session, job_id)
    assert stored.required_languages[0].min_level is LanguageLevel.C1
    assert stored.min_education is EducationLevel.BAC_5

    payload = {"cvId": str(candidate_id), "jobId": str(job_id),
               "candidateLanguages": [{"language": "English", "level": "B2"}, {"language": "Arabe", "level": None}]}
    criteria = client.post("/api/v1/ai/matching/score", json=payload).json()["criteria"]
    assert [c["label"] for c in criteria] == LABELS
    assert "Anglais (B2, attendu C1)" in criteria[3]["explanation"]
    assert "conforme au minimum demandé (bac +5)" in criteria[2]["explanation"]

    # Nouvelle analyse sans exigence : retour à trois critères.
    assert _analyze(job_id).status_code == 200
    assert len(client.post("/api/v1/ai/matching/score", json=payload).json()["criteria"]) == 3


def test_analysis_stored_before_the_ticket_has_no_requirement(db_session):
    offer = job()
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    stored = find_job(db_session, offer.job_id)
    assert stored.required_languages == [] and stored.min_education is None


@pytest.mark.parametrize("extra", [
    {"requiredLanguages": [{"language": "Anglais", "minLevel": "B3"}]},
    {"requiredLanguages": [{"language": "Anglais"}]},
    {"minEducation": "BAC_4"},
])
def test_invalid_requirements_are_rejected(extra):
    assert _analyze(uuid.uuid4(), **extra).status_code == 422


def test_unknown_candidate_language_level_is_rejected():
    response = client.post("/api/v1/ai/matching/score", json={
        "cvId": str(uuid.uuid4()), "jobId": str(uuid.uuid4()),
        "candidateLanguages": [{"language": "Anglais", "level": "FLUENT"}]})
    assert response.status_code == 422
