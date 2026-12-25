"""AI-INT-05 — premier entretien pour une entreprise : relances, notes par critère, passages vérifiés."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services.local_models import VisionClient, get_vision_client

client = TestClient(app)
URL = "/api/v1/ai/interview/first"
QUESTION = "Racontez un projet proche de ce poste : quel a été le résultat ?"
STORY = ("Chez Acme, j'ai migré un projet Java vers Spring Boot en trois mois avec deux collègues. J'ai mesuré les temps de réponse, "
         "puis j'ai découpé le service et j'ai écrit les tests avant de basculer. Le délai a été réduit de 30 %.")
VAGUE = "Le projet était intéressant, comme ceux que nous menons souvent dans notre équipe."


@pytest.fixture(autouse=True)
def model(monkeypatch):
    """Le modèle local répond `reply` ; None : il n'est pas installé."""
    state = {"reply": None, "calls": 0}

    def handle(request: httpx.Request) -> httpx.Response:
        state["calls"] += 1
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(state["reply"])}}]})

    app.dependency_overrides[get_vision_client] = lambda: VisionClient(
        "http://vlm" if state["reply"] else None, "local", 5, httpx.MockTransport(handle))
    yield state
    app.dependency_overrides.pop(get_vision_client, None)


def follow_up(*turns, others=()):
    response = client.post(f"{URL}/follow-up", json={"jobTitle": "Dev Java", "otherQuestions": list(others), "turns": [
        {"question": q, "answer": a, "followUp": i > 0} for i, (q, a) in enumerate(turns)]})
    assert response.status_code == 200
    return response.json()["question"]


def notes(question, *answers):
    response = client.post(f"{URL}/notes", json={"topics": [{"criterion": "Expérience", "turns": [
        {"question": question, "answer": a, "followUp": i > 0} for i, a in enumerate(answers)]}]})
    assert response.status_code == 200
    body = response.json()
    return body["criteria"][0], body["engine"]


def test_only_an_incomplete_answer_is_followed_up():
    assert follow_up((QUESTION, STORY)) is None
    assert follow_up((QUESTION, "")) is None
    asked = follow_up((QUESTION, VAGUE))
    assert "exemple précis" in asked
    second = follow_up((QUESTION, VAGUE), (asked, "Un site web pour la banque."))
    assert second and second != asked


def test_the_model_words_the_follow_up_from_what_was_said(model):
    model["reply"] = {"question": "Dans votre équipe, quel projet avez-vous mené vous-même ?"}
    assert follow_up((QUESTION, VAGUE)) == "Dans votre équipe, quel projet avez-vous mené vous-même ?"
    for refused in ("Avez-vous des enfants dans votre équipe ?", "Dans votre équipe, utilisez-vous Kubernetes ?"):
        model["reply"] = {"question": refused}
        assert "exemple précis" in follow_up((QUESTION, VAGUE))


def test_a_question_of_the_company_is_not_asked_early(model):
    model["reply"] = {"question": "Dans votre équipe, comment réglez-vous un désaccord ?"}
    assert "exemple précis" in follow_up((QUESTION, VAGUE), others=["Comment réglez-vous un désaccord dans votre équipe ?"])


def test_answers_never_leave_the_platform(stub_llm, monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    follow_up((QUESTION, VAGUE))
    notes(QUESTION, STORY)
    assert stub_llm.calls == []


def test_levels_say_what_the_answers_contain():
    solid, engine = notes(QUESTION, STORY)
    assert (solid["level"], solid["missing"], engine) == ("SOLID", [], "rules")
    assert {e["shows"] for e in solid["evidence"]} == {"RESULT", "ACTION"}
    assert all(e["quote"] in STORY for e in solid["evidence"])
    weak, _ = notes(QUESTION, VAGUE)
    assert weak["level"] == "WEAK" and "RESULT" in weak["missing"]
    assert notes(QUESTION, "")[0] == {"criterion": "Expérience", "level": "NONE", "evidence": [], "missing": []}
    assert notes(QUESTION)[0]["level"] == "NONE"


def test_a_follow_up_completes_the_answer():
    assert notes(QUESTION, VAGUE, STORY)[0]["level"] == "SOLID"


def test_a_question_that_is_not_a_story_does_not_ask_for_a_result():
    note, _ = notes("Qu'est-ce qui vous attire dans ce poste ?", "Votre manière de travailler m'attire.")
    assert note["level"] == "WEAK" and "RESULT" not in note["missing"]


@pytest.mark.parametrize("answer", [
    "Il fait beau aujourd'hui.",
    "At my last company, I led a java projet for the bank and we reduced the response time by forty percent in three months.",
])
def test_a_person_reads_what_the_rules_cannot_judge(answer):
    note, _ = notes(QUESTION, answer)
    assert note["level"] == "TO_CHECK" and note["missing"] == []


def test_a_long_sentence_is_cut_between_two_words():
    answer = "J'ai mené un projet " + "avec soin " * 60
    quote = notes(QUESTION, answer)[0]["evidence"][0]["quote"]
    assert len(quote) <= 240 and answer.startswith(quote + " ")


def test_the_model_only_picks_real_passages(model):
    model["reply"] = {"score": 5, "missing": [], "strengths": [
        {"aspect": "ACTION", "quote": "j'ai découpé le service"}, {"aspect": "ROLE", "quote": "j'ai dirigé dix personnes"}]}
    note, engine = notes(QUESTION, STORY)
    assert note["evidence"] == [{"quote": "j'ai découpé le service", "shows": "ACTION"}]
    # Le niveau reste celui des règles, quoi que le modèle en pense.
    assert (note["level"], engine) == ("SOLID", "local")
    model["reply"] = {"unexpected": True}
    assert notes(QUESTION, STORY)[1] == "rules"
