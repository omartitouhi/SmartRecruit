"""AI-APP-01/02, AI-INT-02, AI-REC-03, AI-CHAT-01, AI-JOB-02 à 05 — routes, et rejet des sorties inventées par le LLM."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import assistant_service
from app.services.assistant_service import NO_JOB, OFF_TOPIC, answer_rules
from app.services.cover_letter_service import is_grounded
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import save_job_analysis
from app.services.llm_client import LLMError
from tests.samples import CV, job

client = TestClient(app)
AI = "/api/v1/ai"


@pytest.fixture
def stored(db_session):
    candidate, offer = uuid.uuid4(), job(("Java", "Kubernetes"))
    save_parsed_cv(db_session, candidate, "0" * 64, CV)
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    return str(candidate), str(offer.job_id)


@pytest.fixture
def rules(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


def _pair(stored):
    return {"candidateId": stored[0], "jobId": stored[1]}


# ───── Résumé de candidature et lettre ─────

SUMMARY = {"profile": "Développeur backend chez Acme.", "strengths": "Maîtrise Java, demandé par l'offre.",
           "concerns": "Kubernetes n'apparaît pas dans le CV."}


def test_summary_of_the_llm_is_kept_when_grounded(stub_llm, stored):
    stub_llm.reply({"missingSkills": ["Kubernetes"]}, SUMMARY)
    assert client.post(f"{AI}/applications/summary", json=_pair(stored)).json() == {**SUMMARY, "engine": "llm"}


@pytest.mark.parametrize("invented", ["Maîtrise Java et Terraform depuis longtemps.", "A dirigé 47 personnes chez Acme.",
                                      "Trois ans de Java chez Globex.", "Titulaire d'un doctorat."])
def test_summary_with_an_invented_fact_is_replaced_by_the_rules(stub_llm, stored, invented):
    stub_llm.reply({"missingSkills": ["Kubernetes"]}, {**SUMMARY, "strengths": invented})
    body = client.post(f"{AI}/applications/summary", json=_pair(stored)).json()
    assert body["engine"] == "rules"
    assert "Java" in body["strengths"] and "Kubernetes" in body["concerns"]
    assert invented not in body.values()


def test_summary_survives_an_invalid_llm_answer(stub_llm, stored):
    stub_llm.reply({"missingSkills": ["Kubernetes"]}, {"profile": "x"})
    assert client.post(f"{AI}/applications/summary", json=_pair(stored)).json()["engine"] == "rules"


def _letter(text):
    return {"letter": f"Madame, Monsieur, {text} " + "Je serais ravi d'échanger avec vous sur ce poste. " * 5}


@pytest.mark.parametrize("claim, engine", [
    ("je pratique Java chez Acme.", "llm"),
    ("j'ai travaillé chez Globex.", "rules"),
    ("je pratique Java depuis 23 ans.", "rules"),
    ("je suis titulaire d'un doctorat.", "rules"),
])
def test_cover_letter_does_not_invent_a_career(stub_llm, stored, claim, engine):
    stub_llm.reply(_letter(claim))
    assert client.post(f"{AI}/cover-letter", json=_pair(stored)).json()["engine"] == engine


def test_years_asked_by_the_offer_are_not_those_of_the_candidate():
    offer = "Développeur Java, 12 ans d'expérience."
    assert not is_grounded("Je pratique Java depuis 12 ans.", "Java", offer, CV)
    assert is_grounded("Je pratique Java depuis 12 ans.", "Java depuis 12 ans", offer, CV)


def test_cover_letter_grounded_or_replaced(stub_llm, stored):
    stub_llm.reply(_letter("je pratique Java."), _letter("je pratique Kubernetes."))
    kept, replaced = (client.post(f"{AI}/cover-letter", json=_pair(stored)).json() for _ in range(2))
    assert (kept["engine"], replaced["engine"]) == ("llm", "rules")
    assert "Kubernetes" not in replaced["letter"] and replaced["matchedSkills"] == ["Java"]
    stub_llm.error = LLMError("indisponible")
    assert client.post(f"{AI}/cover-letter", json=_pair(stored)).json()["engine"] == "rules"


@pytest.mark.parametrize("path", ["applications/summary", "cover-letter"])
def test_unknown_cv_is_422_and_unknown_offer_404(stub_llm, stored, path):
    unknown = str(uuid.uuid4())
    assert client.post(f"{AI}/{path}", json={"candidateId": unknown, "jobId": stored[1]}).status_code == 422
    assert client.post(f"{AI}/{path}", json={"candidateId": stored[0], "jobId": unknown}).status_code == 404


# ───── Entraînement à l'entretien et plan ─────


def test_practice_uses_the_identity_header_and_needs_a_cv(stub_llm, stored):
    url, body = f"{AI}/interview/practice", {"jobId": stored[1]}
    assert len(client.post(url, json=body, headers={"X-Auth-User-Id": stored[0]}).json()["questions"]) == 5
    assert client.post(url, json=body).status_code == 422
    assert client.post(url, json=body, headers={"X-Auth-User-Id": str(uuid.uuid4())}).status_code == 422
    assert client.post(url, json={"jobId": str(uuid.uuid4())}, headers={"X-Auth-User-Id": stored[0]}).status_code == 404


def test_practice_feedback_keeps_the_order_and_refuses_invented_skills(stub_llm, stored):
    def send():
        return client.post(f"{AI}/interview/practice/feedback", headers={"X-Auth-User-Id": stored[0]}, json={
            "jobId": stored[1], "answers": [{"question": "Une expérience Java ?", "skills": ["Java"], "answer": " "},
                                            {"question": "Et chez Acme ?", "skills": [], "answer": "J'ai migré une API Java."}]}).json()

    good = {"score": 80, "strengths": ["Exemple concret."], "improvements": []}
    stub_llm.reply({"answers": [good]})
    kept = send()
    assert kept["engine"] == "llm" and [a["score"] for a in kept["answers"]] == [0, 80] and kept["score"] == 40

    stub_llm.reply({"answers": [{**good, "strengths": ["Belle pratique de Terraform."]}]}, {"answers": [good, good]})
    assert [send()["engine"], send()["engine"]] == ["rules", "rules"]
    stub_llm.error = LLMError("indisponible")
    assert send()["engine"] == "rules"


def test_progression_plan_lists_the_missing_skill(stub_llm, stored):
    stub_llm.reply({"missingSkills": ["Kubernetes"]})
    goals = client.get(f"{AI}/skill-gap/candidates/{stored[0]}/jobs/{stored[1]}/plan").json()["goals"]
    assert [g["skill"] for g in goals] == ["Kubernetes"] and goals[0]["steps"]


# ───── Assistant ─────


def _chat(stored, message, job_id=True):
    return client.post(f"{AI}/assistant/chat", headers={"X-Auth-User-Id": stored[0]},
                       json={"message": message, **({"jobId": stored[1]} if job_id else {})})


def test_chat_replaces_an_invented_answer(stub_llm, stored):
    stub_llm.reply({"reply": "L'offre demande Java.", "answered": True},
                   {"reply": "Le salaire est de 9 500 TND.", "answered": True},
                   {"reply": "Il faut connaître Terraform.", "answered": True})
    assert _chat(stored, "Que demande l'offre ?").json() == {"reply": "L'offre demande Java.", "answered": True, "engine": "llm"}
    salary = _chat(stored, "Quel est le salaire ?").json()
    assert salary["engine"] == "rules" and not salary["answered"] and "9 500" not in salary["reply"]
    assert _chat(stored, "Quelles compétences faut-il ?").json()["engine"] == "rules"
    stub_llm.error = LLMError("indisponible")
    assert _chat(stored, "Quelles compétences faut-il ?").json()["engine"] == "rules"


def test_chat_is_limited_per_candidate(stub_llm, stored, rules, monkeypatch):
    monkeypatch.setattr(assistant_service, "MAX_PER_MINUTE", 2)
    assert [_chat(stored, "Bonjour", job_id=False).status_code for _ in range(3)] == [200, 200, 429]


@pytest.mark.parametrize("question, expected", [
    ("Y a-t-il du télétravail ?", "Mode de travail"),
    ("Quel type de contrat ?", "Type de contrat"),
    ("Où se trouve le poste ?", "Sousse"),
    ("Quelles langues faut-il ?", "Anglais (B2)"),
    ("Que me manque-t-il ?", "Kubernetes"),
    ("Faut-il connaître Kubernetes ?", "Kubernetes fait partie"),
    ("Faut-il connaître Terraform ?", "Terraform ne figure pas"),
    ("Quelles compétences sont demandées ?", "Java, Kubernetes"),
    ("Quel niveau est attendu ?", "senior"),
    ("Quelles sont les missions ?", "Voici ce que dit l'offre"),
    ("Que dit mon CV ?", "Backend Developer chez Acme"),
])
def test_chat_rules_answer_each_topic(question, expected):
    offer = job(("Java", "Kubernetes"), languages=[("Anglais", "B2")],
                facts={"workMode": "HYBRID", "contractType": "CDI", "location": "Sousse"})
    found = answer_rules(question, offer, CV)
    assert found.answered and expected in found.reply


def test_chat_rules_without_offer_or_cv():
    assert answer_rules("Quel est le salaire ?", None, CV).reply == NO_JOB
    assert not answer_rules("Que dit mon CV ?", job(), None).answered
    assert "Déposez votre CV" in answer_rules("Que me manque-t-il ?", job(), None).reply
    assert answer_rules("Quel temps fait-il ?", job(), CV).reply == OFF_TOPIC


# ───── Assistant d'offre ─────

DRAFT = {"title": "Développeur Java", "skills": ["Java"], "experienceLevel": "JUNIOR", "contractType": "CDI"}
PROFILE = "- Pratique de Java sur des projets concrets"


def test_draft_grounded_or_replaced(stub_llm):
    stub_llm.reply({"missions": "- Développer nos services en Java et les faire évoluer avec l'équipe", "profile": PROFILE},
                   {"missions": "- Développer nos services en Java et les déployer avec Terraform", "profile": PROFILE})
    engines = [client.post(f"{AI}/job-analysis/draft", json=DRAFT).json()["engine"] for _ in range(2)]
    assert engines == ["llm", "rules"]
    stub_llm.error = LLMError("indisponible")
    assert client.post(f"{AI}/job-analysis/draft", json=DRAFT).json()["engine"] == "rules"


def test_offer_checks_need_no_llm(stub_llm, stored):
    bias = client.post(f"{AI}/job-analysis/bias", json={"text": "Une équipe jeune et dynamique."}).json()
    assert [f["category"] for f in bias["findings"]] == ["AGE"]
    assert client.post(f"{AI}/job-analysis/attractiveness", json={"title": "Dev", "missions": "Coder"}).json()["score"] < 100
    estimate = client.post(f"{AI}/salary/estimate", json={"skills": ["Java"], "experienceLevel": "SENIOR"}).json()
    assert estimate["sufficient"] is False
    assert stub_llm.calls == []
