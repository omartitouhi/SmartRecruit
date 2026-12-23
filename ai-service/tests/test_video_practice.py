"""AI-INT-03 — simulation d'entretien en vidéo : transcription, retour du modèle, relance, cadrage."""

import base64
import io
import json
import math
import struct
import uuid
import wave

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import assistant_service
from app.services.job_analysis_service import save_job_analysis
from app.services.local_models import SpeechClient, VisionClient, get_speech_client, get_vision_client
from tests.samples import job

client = TestClient(app)
URL = "/api/v1/ai/interview/practice/video"
QUESTION = "Décrivez un projet récent où vous avez utilisé Java."
GOOD_ANSWER = "Chez Acme, j'ai migré une API Java vers Spring Boot. " * 6 + "Le délai a été réduit de 30 %."
FRAME = base64.b64encode(b"\xff\xd8\xff\xe0 jpeg").decode()
QUOTE = {"aspect": "ACTION", "quote": "j'ai migré une API Java"}
REVIEW = {"strengths": [QUOTE], "missing": ["ROLE", "ACTION"], "score": 80,
          "followUp": "Quel était votre rôle exact dans cette migration ?"}
PRESENCE = {"faceVisible": True, "centered": False, "lookingAtCamera": True, "lighting": "DARK", "tidyBackground": True}


def wav(seconds=2.0, volume=8000, rate=16_000):
    out = io.BytesIO()
    with wave.open(out, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(rate)
        audio.writeframes(b"".join(struct.pack("<h", int(volume * math.sin(i / 10))) for i in range(int(seconds * rate))))
    return out.getvalue()


@pytest.fixture
def candidate():
    assistant_service._calls.clear()
    return {"X-Auth-User-Id": str(uuid.uuid4())}


@pytest.fixture
def models():
    """Joue les deux serveurs ; `replies` remplace une réponse par une sortie brute ou un code d'erreur."""
    state = {"calls": [], "text": "Bonjour, j'ai utilisé Java.", "review": REVIEW, "presence": PRESENCE}

    def handle(request: httpx.Request) -> httpx.Response:
        state["calls"].append(request)
        if request.url.path.endswith("/inference"):
            return httpx.Response(500) if state["text"] is None else httpx.Response(200, json={"text": state["text"]})
        body = json.loads(request.content)
        reply = state["presence" if isinstance(body["messages"][1]["content"][0].get("image_url"), dict) else "review"]
        if reply is None:
            return httpx.Response(500)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(reply)}}]})

    transport = httpx.MockTransport(handle)
    app.dependency_overrides[get_vision_client] = lambda: VisionClient("http://vlm/v1", "m", 5, transport)
    app.dependency_overrides[get_speech_client] = lambda: SpeechClient("http://stt", "fr", 5, transport)
    yield state
    app.dependency_overrides.pop(get_vision_client)
    app.dependency_overrides.pop(get_speech_client)


@pytest.fixture
def job_id(db_session):
    offer = job()
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    return str(offer.job_id)


def ask(headers, job_id, answer=GOOD_ANSWER, **extra):
    return client.post(f"{URL}/answer", headers=headers, json={
        "jobId": job_id, "question": QUESTION, "skills": ["Java"], "answer": answer, **extra})


def transcribe(headers, data):
    return client.post(f"{URL}/transcribe", headers=headers, content=data)


def test_status_tells_what_is_installed(models):
    assert client.get(f"{URL}/status").json() == {"interviewer": True, "speech": True}


def test_nothing_installed_leaves_the_rules(candidate, job_id):
    assert client.get(f"{URL}/status").json() == {"interviewer": False, "speech": False}
    assert transcribe(candidate, wav()).status_code == 503
    body = ask(candidate, job_id, frame=FRAME).json()
    assert (body["engine"], body["score"], body["presence"], body["followUp"]) == ("rules", 100, None, None)


def test_transcription(candidate, models):
    body = transcribe(candidate, wav()).json()
    assert body == {"text": "Bonjour, j'ai utilisé Java.", "durationSeconds": 2.0}
    assert b'name="language"\r\n\r\nfr' in models["calls"][0].content


def test_silence_is_not_sent_and_invented_subtitles_are_removed(candidate, models):
    assert transcribe(candidate, wav(volume=5)).json()["text"] == ""
    assert models["calls"] == []
    models["text"] = " Oui. Sous-titres réalisés par la communauté d'Amara.org"
    assert transcribe(candidate, wav()).json()["text"] == "Oui."


@pytest.mark.parametrize("data, code", [(b"abc", 422), (b"", 422), (wav(rate=8000), 422), (b"0" * 5_800_000, 413)])
def test_unusable_recordings(candidate, models, data, code):
    assert transcribe(candidate, data).status_code == code


def test_speech_server_down_gives_502(candidate, models):
    models["text"] = None
    response = transcribe(candidate, wav())
    assert response.status_code == 502 and "écrivez votre réponse" in response.json()["message"]


def test_model_reviews_follows_up_and_reads_the_framing(candidate, models, job_id):
    body = ask(candidate, job_id, frame=FRAME, followUpAllowed=True).json()
    assert body["engine"] == "lfm3-vl"
    assert body["score"] == 90  # moyenne de 80 (modèle) et 100 (règles)
    assert body["strengths"] == ["« j'ai migré une API Java » : on comprend ce que vous avez fait."]
    # Un aspect déjà montré par une citation n'est pas aussi reproché.
    assert body["improvements"] == ["Dites quel était votre rôle à vous, avec « je » plutôt que « on »."]
    assert body["followUp"] == REVIEW["followUp"]
    assert body["presence"] == PRESENCE
    sent = json.loads(models["calls"][0].content)
    assert sent["chat_template_kwargs"] == {"enable_thinking": False}
    assert sent["response_format"]["type"] == "json_schema"
    assert ask(candidate, job_id).json()["followUp"] is None


@pytest.mark.parametrize("follow_up", ["Avez-vous des enfants à charge ?", "Très bien.", "Quoi ?", "Et avec Kafka, qu'avez-vous fait ?"])
def test_unsuitable_follow_up_is_not_asked(candidate, models, job_id, follow_up):
    models["review"] = {**REVIEW, "followUp": follow_up}
    assert ask(candidate, job_id, followUpAllowed=True).json()["followUp"] is None


@pytest.mark.parametrize("review", [None, {"score": 300}, {**REVIEW, "strengths": ["Texte libre."]}])
def test_bad_model_output_falls_back_to_the_rules_and_keeps_the_framing(candidate, models, job_id, review):
    models["review"] = review
    body = ask(candidate, job_id, frame=FRAME).json()
    assert (body["engine"], body["score"], body["presence"]) == ("rules", 100, PRESENCE)


@pytest.mark.parametrize("quote", [
    "j'ai dirigé une équipe de dix personnes",  # inventé
    "chez Acme",  # trop court pour montrer quelque chose
    " ".join(GOOD_ANSWER.split()[:25]),  # la moitié de la réponse
])
def test_strengths_must_quote_the_answer(candidate, models, job_id, quote):
    models["review"] = {**REVIEW, "strengths": [{"aspect": "ROLE", "quote": quote}], "missing": []}
    body = ask(candidate, job_id).json()
    assert body["strengths"] == []
    assert body["score"] == 68  # note du modèle plafonnée à 35 sans rien de vérifiable, moyenne avec 100
    assert body["improvements"]


def test_the_same_passage_is_quoted_once(candidate, models, job_id):
    models["review"] = {**REVIEW, "strengths": [QUOTE, {"aspect": "ROLE", "quote": "j'ai migré une API Java vers Spring Boot"}]}
    assert len(ask(candidate, job_id).json()["strengths"]) == 1


def test_empty_or_off_topic_answer_is_not_left_to_the_model(candidate, models, job_id):
    assert ask(candidate, job_id, answer="").json()["score"] == 0
    assert ask(candidate, job_id, answer="Bonjour bonsoir").json()["score"] == 10
    assert models["calls"] == []


def test_unreadable_frame_unknown_job_and_failed_framing(candidate, models, job_id):
    assert ask(candidate, job_id, frame="pas du base64").status_code == 422
    assert ask(candidate, job_id, frame=base64.b64encode(b"GIF89a").decode()).status_code == 422
    assert ask(candidate, str(uuid.uuid4())).status_code == 404
    models["presence"] = None
    body = ask(candidate, job_id, frame=FRAME).json()
    assert (body["engine"], body["presence"]) == ("lfm3-vl", None)


def test_rate_limit(candidate, models):
    codes = [transcribe(candidate, wav(0.1)).status_code for _ in range(assistant_service.MAX_PER_MINUTE + 1)]
    assert codes[-1] == 429 and set(codes[:-1]) == {200}
