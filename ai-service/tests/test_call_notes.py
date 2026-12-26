"""AI-INT-06 — notes d'un entretien en visio : transcription, résumé et passages vérifiés."""

import io
import json
import math
import struct
import wave

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import call_notes_service
from app.services.local_models import SpeechClient, VisionClient, get_speech_client, get_vision_client

client = TestClient(app)
URL = "/api/v1/ai/interview/live"
GRID = ["Compétences techniques", "Communication", "Motivation", "Adéquation culturelle"]
MIGRATION = "Chez Acme, j'ai migré une API Java vers Spring Boot en trois mois. Le délai de réponse a baissé de 30 %."
WHY = "Votre produit m'attire parce que je l'utilise chaque jour et j'ai envie de travailler sur la qualité."
CALL = [
    ("COMPANY", "Bonjour et bienvenue. Pouvez-vous me parler d'un projet Java récent ?"),
    ("CANDIDATE", MIGRATION),
    ("COMPANY", "D'accord."),
    ("CANDIDATE", "J'ai aussi écrit les tests avant de basculer."),
    ("COMPANY", "Qu'est-ce qui vous attire chez nous ?"),
    ("CANDIDATE", WHY),
    ("COMPANY", "Avez-vous des questions ?"),
    ("CANDIDATE", "Oui. Comment se passe le télétravail dans l'équipe ?"),
]


@pytest.fixture(autouse=True)
def model():
    """Le modèle local répond `reply` ; None : il n'est pas installé."""
    state = {"reply": None, "calls": 0}

    def handle(request: httpx.Request) -> httpx.Response:
        state["calls"] += 1
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(state["reply"])}}]})

    app.dependency_overrides[get_vision_client] = lambda: VisionClient(
        "http://vlm" if state["reply"] else None, "local", 5, httpx.MockTransport(handle))
    yield state
    app.dependency_overrides.pop(get_vision_client, None)


@pytest.fixture
def speech():
    app.dependency_overrides[get_speech_client] = lambda: SpeechClient(
        "http://stt", "fr", 5, httpx.MockTransport(lambda _: httpx.Response(200, json={"text": " J'ai migré  une API. "})))
    yield
    app.dependency_overrides.pop(get_speech_client, None)


def wav(seconds=1.0, volume=8000):
    out = io.BytesIO()
    with wave.open(out, "wb") as audio:
        audio.setparams((1, 2, 16000, 0, "NONE", ""))
        audio.writeframes(b"".join(struct.pack("<h", int(volume * math.sin(i / 10))) for i in range(int(16000 * seconds))))
    return out.getvalue()


def draft(*passages, grid=GRID):
    response = client.post(f"{URL}/draft", json={
        "jobTitle": "Dev Java", "criteria": [{"key": g, "label": g} for g in grid],
        "passages": [{"speaker": speaker, "text": text} for speaker, text in passages]})
    assert response.status_code == 200, response.text
    body = response.json()
    return body, {c["key"]: [q["text"] for q in c["evidence"]] for c in body["criteria"]}


def test_transcription_says_whether_it_is_installed(speech):
    assert client.get(f"{URL}/status").json() == {"speech": True}
    body = client.post(f"{URL}/transcribe", content=wav()).json()
    assert body == {"text": "J'ai migré une API.", "durationSeconds": 1.0}
    assert client.post(f"{URL}/transcribe", content=wav(volume=0)).json()["text"] == ""
    assert client.post(f"{URL}/transcribe", content=b"mp3").status_code == 422
    assert client.post(f"{URL}/transcribe", content=b"0" * 6_000_000).status_code == 413


def test_without_transcription_there_are_no_notes():
    assert client.get(f"{URL}/status").json() == {"speech": False}
    assert client.post(f"{URL}/transcribe", content=wav()).status_code == 503


def test_the_rules_follow_the_conversation_and_quote_it():
    body, evidence = draft(*CALL)
    assert [p["question"] for p in body["points"]] == [
        "Pouvez-vous me parler d'un projet Java récent ?", "Qu'est-ce qui vous attire chez nous ?"]
    assert body["engine"] == "rules" and all(p["summary"] is None for p in body["points"])
    assert body["asked"] == [{"text": "Comment se passe le télétravail dans l'équipe ?", "passage": 7}]
    assert any("30 %" in quote for quote in evidence["Compétences techniques"])
    assert evidence["Motivation"] and not evidence["Communication"]
    quotes = [p["quote"] for p in body["points"]] + [q for c in body["criteria"] for q in c["evidence"]]
    assert all(q["text"] in CALL[q["passage"]][1] and CALL[q["passage"]][0] == "CANDIDATE" for q in quotes)


def test_private_life_stays_out_of_the_draft():
    body, evidence = draft(
        ("COMPANY", "Avez-vous des enfants ? Parlez-moi de votre dernier projet Java."),
        ("CANDIDATE", "Mes enfants sont petits. J'ai trouvé l'origine du bug et j'ai corrigé le projet Java en deux jours."))
    # La question interdite du recruteur, et la réponse.
    assert body["leftOut"] == 2
    assert "enfants" not in json.dumps(body, ensure_ascii=False)
    assert "origine du bug" in evidence["Compétences techniques"][0]


def test_the_model_sums_up_and_files_an_answer(model):
    model["reply"] = {"summary": "Le candidat a migré une API Java vers Spring Boot chez Acme en trois mois.", "criterion": 2,
                      "quote": "le délai de réponse a baissé de 30 %"}
    body, evidence = draft(*CALL[:2])
    assert body["engine"] == "local"
    assert body["points"][0]["summary"] == model["reply"]["summary"]
    assert body["points"][0]["quote"] == {"text": "Le délai de réponse a baissé de 30 %", "passage": 1}
    assert evidence["Communication"][0] == "Le délai de réponse a baissé de 30 %"


@pytest.mark.parametrize("summary", [
    "Le candidat a migré une API Java en 6 mois avec Spring Boot.",
    "Le candidat a migré une API Java chez Google avec Spring Boot.",
    "Le candidat est un excellent profil pour migrer une API Java.",
    "Le candidat aime la randonnée, la cuisine italienne et les voyages lointains.",
    "Le candidat migre.",
])
def test_a_summary_that_adds_something_is_refused(model, summary):
    model["reply"] = {"summary": summary, "criterion": 0, "quote": "une phrase que personne n'a dite"}
    body, _ = draft(*CALL[:2])
    assert body["points"][0]["summary"] is None and body["engine"] == "rules"
    assert body["points"][0]["quote"]["text"] in MIGRATION


def test_a_broken_answer_of_the_model_or_too_little_time_leaves_the_rules(model, monkeypatch):
    model["reply"] = {"unexpected": True}
    assert draft(*CALL)[0]["engine"] == "rules" and model["calls"] == 2
    monkeypatch.setattr(call_notes_service, "MODEL_BUDGET_SECONDS", 0)
    assert draft(*CALL)[0]["engine"] == "rules" and model["calls"] == 2


def test_the_grid_of_the_company_is_used():
    _, evidence = draft(("COMPANY", "Comment gérez-vous un budget ?"),
                        ("CANDIDATE", "J'ai suivi un budget de 40 000 dinars pendant deux ans, avec un point chaque mois."), grid=["Gestion du budget"])
    assert "40 000" in evidence["Gestion du budget"][0]


def test_an_answer_without_a_telling_passage_is_still_quoted_and_long_ones_are_cut():
    said = "Oui " + "vraiment " * 60 + "bien sûr"
    body, evidence = draft(("CANDIDATE", said))
    assert body["points"][0]["question"] is None
    assert len(body["points"][0]["quote"]["text"]) <= 240 and said.startswith(body["points"][0]["quote"]["text"])
    assert not any(evidence.values())
    long_question = "Pouvez-vous " + "encore " * 80 + "détailler ?"
    assert draft(("COMPANY", long_question), ("CANDIDATE", MIGRATION))[0]["points"][0]["question"].endswith("…")


def test_nothing_said_by_the_candidate_gives_an_empty_draft():
    body, evidence = draft(("COMPANY", "Bonjour, vous m'entendez ?"))
    assert body["points"] == [] and body["asked"] == [] and not any(evidence.values())


def test_what_is_said_never_leaves_the_platform(stub_llm, monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    draft(*CALL)
    assert stub_llm.calls == []
