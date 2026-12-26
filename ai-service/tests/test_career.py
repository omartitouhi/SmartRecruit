"""AI-CAREER-01 — parcours de carrière."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.career_service import matching_jobs, suggest_targets, title_words
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import save_job_analysis
from tests.samples import CV, job

URL = "/api/v1/ai/career-path"
client = TestClient(app)


@pytest.fixture
def candidate(db_session):
    candidate_id = uuid.uuid4()
    save_parsed_cv(db_session, candidate_id, "sha", CV)
    for title, skills in (("Data Engineer Senior", ["Python", "Docker", "Kafka"]), ("Data engineer (H/F)", ["Python", "docker"]),
                          ("Data Engineer", ["Python"]), ("Comptable", ["Sage"])):
        offer = job(tuple(skills), title=title)
        save_job_analysis(db_session, offer.job_id, title, offer.description, offer.analysis)
    return candidate_id


def headers(candidate_id):
    return {"X-Auth-User-Id": str(candidate_id)}


@pytest.mark.parametrize(("title", "words"), [
    ("Développeur·se Java Senior", {"developpeur", "java"}),
    ("Développeur(euse) Java - Stage", {"developpeur", "java"}),
    ("Ingénieur C++ (H/F)", {"ingenieur", "c++"}),
    ("Stage", set()),
])
def test_a_title_keeps_only_the_words_of_the_job(title, words):
    assert title_words(title) == words


def test_an_offer_matches_when_it_has_every_word():
    offers = [job(title="Développeur Java senior"), job(title="Développeur PHP"), job(title=None)]
    assert matching_jobs(offers, "développeur java") == offers[:1]
    assert matching_jobs(offers, "développeur") == offers[:2]
    assert matching_jobs(offers, "senior") == []


def test_targets_are_the_closest_to_the_cv():
    offers = [job(title="Backend"), job(title="Backend senior"), job(("Sage",), title="Comptable"), job((), title="Vide")]
    assert [(t.title, t.offers, t.match) for t in suggest_targets(offers, CV)] == [("Backend", 2, 75), ("Comptable", 1, 0)]


def test_the_path_follows_the_offers_the_cv_and_the_steps_done(candidate):
    me = headers(candidate)
    assert client.get(URL, headers=me).json() == {"path": None}
    best = client.get(f"{URL}/targets", headers=me).json()[0]
    assert (best["offers"], best["match"]) == (3, 33)

    path = client.put(URL, headers=me, json={"title": " data engineer "}).json()
    assert (path["title"], path["offers"], path["readiness"]) == ("data engineer", 3, 33)
    assert [(s["name"].lower(), s["offers"], s["priority"], s["inCv"]) for s in path["skills"]] == [
        ("python", 3, "HIGH", False), ("docker", 2, "HIGH", True), ("kafka", 1, "MEDIUM", False)]
    assert all(len(s["steps"]) == len(s["done"]) == 3 for s in path["skills"])

    for step in range(3):
        path = client.put(f"{URL}/steps", headers=me, json={"skill": path["skills"][0]["name"], "step": step, "done": True}).json()
    assert path["readiness"] == 83
    # Le même métier relu garde les étapes faites ; une étape peut être annulée.
    assert client.put(URL, headers=me, json={"title": "Data engineer"}).json()["readiness"] == 83
    undone = client.put(f"{URL}/steps", headers=me, json={"skill": path["skills"][0]["name"], "step": 1, "done": False}).json()
    assert undone["skills"][0]["done"] == [True, False, True] and undone["readiness"] == 33
    assert client.get(URL, headers=me).json()["path"]["readiness"] == 33
    assert client.get(URL, headers=headers(uuid.uuid4())).json() == {"path": None}


def test_unknown_job_skill_and_step(candidate):
    me = headers(candidate)
    assert client.put(URL, headers=me, json={"title": "Astronaute"}).status_code == 404
    assert client.put(f"{URL}/steps", headers=me, json={"skill": "Python", "step": 0, "done": True}).status_code == 404
    client.put(URL, headers=me, json={"title": "Data engineer"})
    assert client.put(f"{URL}/steps", headers=me, json={"skill": "Cobol", "step": 0, "done": True}).status_code == 404
    assert client.put(f"{URL}/steps", headers=me, json={"skill": "Python", "step": 3, "done": True}).status_code == 422
    assert client.get(f"{URL}/targets", headers=headers(uuid.uuid4())).json() == []


def test_the_path_is_exported_and_erased(candidate):
    me = headers(candidate)
    client.put(URL, headers=me, json={"title": "Data engineer"})
    data = f"/api/v1/ai/candidates/{candidate}/data"
    assert client.get(data).json()["careerPath"]["title"] == "Data engineer"
    # Twice: forgetting is idempotent.
    statuses = [client.delete(URL, headers=me).status_code for _ in range(2)]
    assert statuses == [204, 204]
    assert client.get(URL, headers=me).json() == {"path": None}
    client.put(URL, headers=me, json={"title": "Data engineer"})
    client.delete(data)
    assert client.get(data).json()["careerPath"] is None
