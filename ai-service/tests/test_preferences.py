"""AI-REC-05 : recommandations d'offres filtrées et pénalisées selon les préférences du candidat."""

import asyncio
import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.common import CandidatePreferences, Recommendation
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import save_job_analysis
from app.services.preferences import PreferenceFilter
from app.services.recommendation_service import recommend_jobs
from tests.samples import CV, job

client = TestClient(app)

CDI_TUNIS = {"contractType": "CDI", "workMode": "HYBRID", "location": "Tunis", "salaryMin": 3000, "salaryMax": 4000}


def _offer(**facts):
    return job(facts={**CDI_TUNIS, **facts})


def _prefs(**values):
    return CandidatePreferences.model_validate(values)


def _ids(result):
    return [r.job_id for r in result.recommendations]


@pytest.fixture(autouse=True)
def rules_engine(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


def _recommend(jobs, preferences=None):
    return asyncio.run(recommend_jobs(CV, jobs, llm=None, preferences=preferences))


def test_without_preferences_the_recommendations_are_unchanged():
    offers = [_offer(), _offer(contractType="STAGE"), job()]
    baseline = _recommend(offers)
    assert _recommend(offers, None) == baseline
    assert _recommend(offers, _prefs(targetTitles=["Dev"], availability="OPEN")) == baseline
    assert all(r.preference_notes is None for r in baseline.recommendations)


def test_unwanted_contract_type_is_excluded():
    cdi, internship = _offer(), _offer(contractType="STAGE")
    result = _recommend([cdi, internship], _prefs(contractTypes=["CDI", "CDD"]))
    assert _ids(result) == [cdi.job_id]
    assert result.recommendations[0].preference_notes == ["Correspond à vos critères : CDI"]


def test_unwanted_work_mode_is_excluded():
    hybrid, on_site = _offer(), _offer(workMode="ON_SITE")
    assert _ids(_recommend([hybrid, on_site], _prefs(remote=["HYBRID", "REMOTE"]))) == [hybrid.job_id]


def test_other_city_is_excluded_unless_the_candidate_can_relocate():
    tunis, sfax, remote_sfax = _offer(), _offer(location="Sfax"), _offer(location="Sfax", workMode="REMOTE")
    staying = _recommend([tunis, sfax, remote_sfax], _prefs(locations=["tunis"]))
    assert set(_ids(staying)) == {tunis.job_id, remote_sfax.job_id}

    moving = _recommend([tunis, sfax], _prefs(locations=["Tunis"], willingToRelocate=True))
    by_id = {r.job_id: r for r in moving.recommendations}
    assert by_id[sfax.job_id].score == round(by_id[tunis.job_id].score * 0.85, 1)
    assert by_id[sfax.job_id].preference_notes == ["Poste à Sfax, hors de vos villes (mobilité acceptée)"]
    assert by_id[tunis.job_id].preference_notes == ["Correspond à vos critères : Tunis"]


def test_salary_below_eighty_percent_of_the_expectation_is_penalised_and_explained():
    fair, low = _offer(), _offer(salaryMin=2000, salaryMax=3000)
    result = _recommend([low, fair], _prefs(expectedSalary=4000))
    assert _ids(result) == [fair.job_id, low.job_id]
    fair_rec, low_rec = result.recommendations
    assert low_rec.score == round(fair_rec.score * 0.6, 1)
    assert low_rec.preference_notes == [
        "Salaire proposé (jusqu'à 3 000 TND) inférieur de plus de 20 % à vos attentes (4 000 TND)"]
    assert fair_rec.preference_notes == ["Correspond à vos critères : salaire attendu"]


def test_salary_exactly_at_eighty_percent_or_unknown_is_not_penalised():
    at_threshold, unknown = _offer(salaryMax=3200), _offer(salaryMin=None, salaryMax=None)
    result = _recommend([at_threshold, unknown], _prefs(expectedSalary=4000))
    assert all(r.score == result.recommendations[0].score for r in result.recommendations)


def test_jobs_analysed_without_facts_are_never_filtered():
    legacy = job()
    result = _recommend([legacy], _prefs(contractTypes=["FREELANCE"], expectedSalary=99_000, locations=["Sousse"]))
    assert _ids(result) == [legacy.job_id] and result.recommendations[0].preference_notes is None


def test_filter_is_off_without_any_preference():
    assert PreferenceFilter.of(None) is None
    assert PreferenceFilter.of(_prefs()) is None
    unknown = Recommendation(job_id=uuid.uuid4(), score=50)
    assert PreferenceFilter(_prefs(expectedSalary=1)).apply([unknown], []) == [unknown]


def test_llm_ranking_is_adjusted_after_exclusion(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    low, fair, internship = _offer(salaryMax=1000), _offer(), _offer(contractType="STAGE")
    stub_llm.reply({"recommendations": [{"jobId": str(low.job_id), "score": 90},
                                        {"jobId": str(fair.job_id), "score": 80}]})
    result = asyncio.run(recommend_jobs(CV, [low, fair, internship], stub_llm,
                                        _prefs(contractTypes=["CDI"], expectedSalary=4000)))
    assert _ids(result) == [fair.job_id, low.job_id]
    assert result.recommendations[1].score == 54.0
    assert str(internship.job_id) not in stub_llm.calls[0]["user"]


def test_post_endpoint_applies_the_preferences(db_session):
    cdi, internship = _offer(), _offer(contractType="STAGE")
    for offer in (cdi, internship):
        save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis,
                          offer.declared_skills, offer.facts)
    candidate = uuid.uuid4()
    save_parsed_cv(db_session, candidate, "0" * 64, CV)
    url = f"/api/v1/ai/recommendation/candidates/{candidate}/jobs"

    body = client.post(url, json={"preferences": {"contractTypes": ["CDI"], "remote": [], "locations": []}}).json()
    assert [r["jobId"] for r in body["recommendations"]] == [str(cdi.job_id)]
    assert body["recommendations"][0]["preferenceNotes"] == ["Correspond à vos critères : CDI"]

    without = client.post(url, json={}).json()
    assert without == client.get(url).json()
    assert len(without["recommendations"]) == 2 and "preferenceNotes" not in without["recommendations"][0]
    assert client.post(f"/api/v1/ai/recommendation/candidates/{uuid.uuid4()}/jobs", json={}).json() == {
        "recommendations": []}
