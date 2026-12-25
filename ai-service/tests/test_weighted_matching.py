"""AI-MATCH-05 : compétences pondérées, niveaux du candidat et plafond des compétences obligatoires."""

import asyncio
import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.common import CandidateSkill, JobSkillSpec
from app.schemas.enums import SkillLevel
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import find_job, save_job_analysis
from app.services.matching_service import score_match
from app.services.rules_match import (
    LEVEL_SCALE, MANDATORY_CAP, missing_mandatory_skills, recommend_candidates_rules, recommend_rules,
)
from tests.samples import CV, EVALUATION, job

client = TestClient(app)

NAMES = ("Java", "Spring Boot", "PostgreSQL", "Kubernetes")
LEVELS = [CandidateSkill(name="Java", level=SkillLevel.BEGINNER, years=1),
          CandidateSkill(name="Docker", level=SkillLevel.EXPERT)]


@pytest.fixture(autouse=True)
def rules_engine(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


def _score(offer, candidate_skills=None, cv=CV):
    return asyncio.run(score_match(cv, offer, llm=None, candidate_skills=candidate_skills))


def _skills(result):
    return result.criteria[0]


def _declared(**overrides):
    return [{"name": name, **overrides} for name in NAMES]


# ───── Non-régression ─────

def test_job_without_structured_skills_ignores_candidate_levels():
    legacy = job()
    baseline = _score(legacy)
    assert _score(legacy, LEVELS) == baseline
    assert baseline.score == 87.5 and baseline.capped_at is None
    assert "3 compétences requises sur 4 présentes" in _skills(baseline).explanation


def test_default_weights_without_levels_give_the_historical_coverage_score():
    # Mêmes compétences, toutes souhaitées, poids par défaut : la couverture historique (3/4).
    weighted = _score(job(declared=_declared(mandatory=False)))
    legacy = _score(job())
    assert weighted.score == legacy.score
    assert [(c.weight, c.contribution) for c in weighted.criteria] == [
        (c.weight, c.contribution) for c in legacy.criteria]
    assert weighted.missing_mandatory_skills is None


def test_candidate_without_levels_is_scored_as_if_the_job_had_no_minimum_level():
    with_minimum = _score(job(declared=_declared(mandatory=False, minLevel=5)))
    without_minimum = _score(job(declared=_declared(mandatory=False)))
    assert with_minimum == without_minimum
    unleveled = [CandidateSkill(name="Java"), CandidateSkill(name="Kubernetes")]
    assert _score(job(declared=_declared(mandatory=False, minLevel=5)), unleveled) == without_minimum


# ───── Pondération et niveaux ─────

def test_each_skill_counts_by_its_weight():
    offer = job(declared=[{"name": "Java", "weight": 5}, {"name": "Kubernetes", "weight": 1, "mandatory": False}])
    skills = _skills(_score(offer))
    assert skills.contribution == pytest.approx(0.5 * round(100 * 5 / 6, 1))
    assert "souhaitée manquante : Kubernetes" in skills.explanation


def test_level_below_the_minimum_gives_partial_credit():
    offer = job(declared=[{"name": "Java", "minLevel": 4}])
    leveled = _score(offer, [CandidateSkill(name="Java", level=SkillLevel.BEGINNER)])
    assert _skills(leveled).contribution == pytest.approx(0.5 * 50.0)  # débutant (2) sur avancé (4)
    assert "niveau inférieur au minimum : Java (débutant, attendu avancé)" in _skills(leveled).explanation
    expert = _score(offer, [CandidateSkill(name="Java", level=SkillLevel.EXPERT)])
    assert _skills(expert).contribution == 50.0


def test_level_mapping_is_documented_on_the_one_to_five_scale():
    assert {level.value: value for level, value in LEVEL_SCALE.items()} == {
        "BEGINNER": 2, "INTERMEDIATE": 3, "ADVANCED": 4, "EXPERT": 5}


def test_a_leveled_profile_skill_counts_even_if_absent_from_the_cv():
    offer = job(declared=[{"name": "Kubernetes"}])
    assert missing_mandatory_skills(CV, offer) == ["Kubernetes"]
    assert missing_mandatory_skills(CV, offer, [CandidateSkill(name="Kubernetes")]) == ["Kubernetes"]
    assert missing_mandatory_skills(CV, offer, [CandidateSkill(name="K8s", level=SkillLevel.ADVANCED)]) == []


def test_leveled_profile_skills_make_the_skills_criterion_evaluable():
    cv = CV.model_copy(update={"skills": [], "experiences": []})
    offer = job(declared=[{"name": "Java"}])
    assert _skills(_score(offer, cv=cv)).weight == 0
    assert _skills(_score(offer, [CandidateSkill(name="Java", level=SkillLevel.EXPERT)], cv=cv)).weight > 0


# ───── Plafond des compétences obligatoires ─────

def test_missing_mandatory_skill_caps_the_score_and_is_named():
    offer = job(declared=[{"name": "Java", "weight": 5}, {"name": "Spring Boot", "weight": 5},
                          {"name": "Kubernetes", "weight": 1}])
    result = _score(offer)
    assert result.score == MANDATORY_CAP == 49.0
    assert result.uncapped_score > MANDATORY_CAP and result.capped_at == MANDATORY_CAP
    assert result.missing_mandatory_skills == ["Kubernetes"]
    assert "obligatoire manquante : Kubernetes" in _skills(result).explanation


def test_score_already_below_the_cap_is_kept():
    offer = job(declared=[{"name": "Kubernetes"}, {"name": "Terraform"}])
    result = _score(offer, cv=CV.model_copy(update={"experiences": [], "education": []}))
    assert result.score == result.uncapped_score == 0
    assert result.missing_mandatory_skills == ["Kubernetes", "Terraform"]
    assert "obligatoires manquantes : Kubernetes, Terraform" in _skills(result).explanation


def test_no_cap_when_the_skills_criterion_cannot_be_evaluated():
    cv = CV.model_copy(update={"skills": [], "experiences": []})
    result = _score(job(declared=[{"name": "Kubernetes"}]), cv=cv)
    assert result.capped_at is None


def test_recommendations_use_the_capped_score():
    capped = job(declared=[{"name": "Java"}, {"name": "Kubernetes"}])
    assert recommend_rules(CV, [capped]).recommendations[0].score == MANDATORY_CAP
    candidate = uuid.uuid4()
    ranked = recommend_candidates_rules(capped, {candidate: CV}).recommendations
    assert ranked[0].score == MANDATORY_CAP


def test_capped_ties_are_ranked_by_the_score_before_the_cap():
    offer = job(declared=[{"name": "Java"}, {"name": "Spring Boot"}, {"name": "Kubernetes"}])
    weaker = CV.model_copy(update={"skills": ["Java"], "experiences": []})
    weak_ids = [uuid.UUID(int=i) for i in range(25)]  # identifiants les plus petits : premiers sans départage
    best = uuid.UUID(int=2**127)
    ranked = recommend_candidates_rules(offer, {**dict.fromkeys(weak_ids, weaker), best: CV}).recommendations
    assert ranked[0].score == ranked[1].score == MANDATORY_CAP
    assert ranked[0].candidate_id == best

    far = [job(declared=[{"name": "Java"}] + [{"name": n} for n in ("Kubernetes", "Terraform", "Go")]) for _ in range(12)]
    jobs = recommend_rules(CV, [*far, offer]).recommendations
    assert jobs[0].score == jobs[1].score == MANDATORY_CAP
    assert jobs[0].job_id == offer.job_id


def test_llm_engine_gets_the_code_computed_skills_criterion_and_the_cap(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.reply(EVALUATION, EVALUATION)
    legacy = asyncio.run(score_match(CV, job(), stub_llm))
    assert _skills(legacy).explanation == EVALUATION["skills"]["explanation"]

    weighted = asyncio.run(score_match(CV, job(declared=[{"name": "Java"}, {"name": "Kubernetes"}]), stub_llm))
    assert "obligatoire manquante : Kubernetes" in _skills(weighted).explanation
    assert weighted.score == MANDATORY_CAP


# ───── Bout en bout : analyse puis score ─────

def test_structured_skills_flow_from_the_analysis_to_the_score(db_session):
    job_id, candidate_id = uuid.uuid4(), uuid.uuid4()
    save_parsed_cv(db_session, candidate_id, "0" * 64, CV)
    response = client.post("/api/v1/ai/job-analysis/analyze", json={
        "jobId": str(job_id), "description": "Développeur Java et Kubernetes pour nos microservices.",
        "requiredSkills": [{"name": "Java", "weight": 5, "minLevel": 4},
                           {"name": "Kafka", "mandatory": False, "weight": 2}, {"name": "Kubernetes"}],
        "contractType": "CDI", "workMode": "HYBRID", "location": "Tunis", "salaryMax": 4000,
    })
    assert response.status_code == 200
    assert response.json()["requiredSkills"] == ["Java", "Kafka", "Kubernetes"]
    stored = find_job(db_session, job_id)
    assert stored.declared_skills[0] == JobSkillSpec(name="Java", weight=5, min_level=4)
    assert stored.facts.location == "Tunis" and stored.facts.salary_max == 4000

    body = client.post("/api/v1/ai/matching/score", json={
        "cvId": str(candidate_id), "jobId": str(job_id),
        "candidateSkills": [{"name": "Java", "level": "INTERMEDIATE", "years": 3}],
    }).json()
    assert body["score"] == 49.0 and body["cappedAt"] == 49.0
    assert body["missingMandatorySkills"] == ["Kubernetes"]
    assert "Java (intermédiaire, attendu avancé)" in body["criteria"][0]["explanation"]


def test_uncapped_score_keeps_the_historical_response_shape(db_session):
    offer, candidate_id = job(), uuid.uuid4()
    save_parsed_cv(db_session, candidate_id, "0" * 64, CV)
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    body = client.post("/api/v1/ai/matching/score", json={
        "cvId": str(candidate_id), "jobId": str(offer.job_id),
        "candidateSkills": [{"name": "Java", "level": "EXPERT"}]}).json()
    assert set(body) == {"score", "criteria", "engine", "computedAt"}
    assert find_job(db_session, offer.job_id).declared_skills == []
    assert find_job(db_session, offer.job_id).facts is None


def test_unknown_candidate_level_is_rejected(db_session):
    response = client.post("/api/v1/ai/matching/score", json={
        "cvId": str(uuid.uuid4()), "jobId": str(uuid.uuid4()),
        "candidateSkills": [{"name": "Java", "level": "GURU"}]})
    assert response.status_code == 422
