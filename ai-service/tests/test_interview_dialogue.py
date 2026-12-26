"""AI-INT-04 — simulation adaptative : type, difficulté, question suivante, bilan enregistré et privé."""

import json
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import assistant_service
from app.services.cv_store import save_parsed_cv
from app.services.interview_dialogue_service import FOLLOW_UPS, MAX_EXCHANGES, Difficulty
from app.services.job_analysis_service import save_job_analysis
from app.services.local_models import VisionClient, get_vision_client
from app.services.practice_report_service import MAX_REPORTS
from tests.samples import CV, job

client = TestClient(app)
URL = "/api/v1/ai/interview/practice"
STORY = ("Chez Acme, j'ai migré une API Java vers Spring Boot en trois mois avec deux collègues. J'ai d'abord mesuré les temps "
         "de réponse, puis j'ai découpé le service et j'ai écrit les tests avant de basculer. Le délai a été réduit de 30 %.")
TYPES, LEVELS = ["MIXED", "HR", "TECHNICAL"], ["EASY", "STANDARD", "HARD"]


@pytest.fixture(autouse=True)
def rules(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")
    assistant_service._calls.clear()


@pytest.fixture
def me(db_session):
    return new_candidate(db_session)


def new_candidate(db_session):
    candidate = uuid.uuid4()
    save_parsed_cv(db_session, candidate, "x", CV)
    return {"X-Auth-User-Id": str(candidate)}


@pytest.fixture
def job_id(db_session):
    offer = job()
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    return str(offer.job_id)


@pytest.fixture
def model():
    """Le modèle local répond `state["reply"]` ; None : il est arrêté."""
    state = {"reply": None, "prompts": []}

    def handle(request: httpx.Request) -> httpx.Response:
        state["prompts"].append(json.loads(request.content)["messages"][1]["content"][0]["text"])
        if state["reply"] is None:
            return httpx.Response(500)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(state["reply"])}}]})

    app.dependency_overrides[get_vision_client] = lambda: VisionClient("http://vlm/v1", "m", 5, httpx.MockTransport(handle))
    yield state
    app.dependency_overrides.pop(get_vision_client)


def ask(me, job_id, exchanges=(), **options):
    response = client.post(f"{URL}/next", headers=me, json={"jobId": job_id, "exchanges": list(exchanges), **options})
    assert response.status_code == 200, response.text
    return response.json()["question"]


def interview(me, job_id, answer, **options):
    """Passe l'entretien jusqu'au bout ; `answer` : question -> réponse."""
    exchanges = []
    while question := ask(me, job_id, exchanges, **options):
        exchanges.append({**question, "answer": answer(question)})
        assistant_service._calls.clear()
    return exchanges


def exchange(answer, question="Décrivez un projet récent où vous avez utilisé Java.", skills=("Java",), **extra):
    return {"category": "TECHNIQUE", "question": question, "skills": list(skills), "answer": answer, **extra}


# ───── Programme ─────


@pytest.mark.parametrize("level", LEVELS)
@pytest.mark.parametrize("kind", TYPES)
def test_plan_has_five_different_questions_of_the_chosen_type(me, job_id, kind, level):
    body = client.post(URL, headers=me, json={"jobId": job_id, "type": kind, "difficulty": level}).json()["questions"]
    assert len({q["question"] for q in body}) == 5
    assert not any("{" in q["question"] for q in body)
    categories = {q["category"] for q in body}
    if kind == "HR":
        assert categories == {"EXPERIENCE", "COMPORTEMENTAL"}
    elif kind == "TECHNICAL":
        assert categories == {"TECHNIQUE", "COMPETENCES_MANQUANTES"}
    else:
        assert categories == {"TECHNIQUE", "EXPERIENCE", "COMPETENCES_MANQUANTES", "COMPORTEMENTAL"}
    assert ask(me, job_id, type=kind, difficulty=level)["question"] == body[0]["question"]


def test_difficulty_changes_the_questions(me, job_id):
    plans = [client.post(URL, headers=me, json={"jobId": job_id, "type": "HR", "difficulty": level}).json()["questions"]
             for level in LEVELS]
    assert len({plan[1]["question"] for plan in plans}) == 3


# ───── Question suivante, par règles ─────


@pytest.mark.parametrize("level", LEVELS)
def test_the_interview_ends_and_harder_means_more_follow_ups(me, job_id, level):
    exchanges = interview(me, job_id, lambda q: "Chez Acme, j'ai fait du Java.", difficulty=level)
    follow_ups = [e["followUp"] for e in exchanges]
    assert follow_ups.count(False) == 5
    assert 0 < follow_ups.count(True) <= FOLLOW_UPS[Difficulty(level)]
    assert len(exchanges) <= MAX_EXCHANGES
    assert len({e["question"] for e in exchanges}) == len(exchanges)


def test_follow_up_asks_for_what_the_answer_lacks(me, job_id):
    assert "exemple précis" in ask(me, job_id, [exchange("Java est un langage que je maîtrise bien.")])["question"]
    question = ask(me, job_id, [exchange("Chez Acme, j'ai utilisé Java.")])
    assert "résultat" in question["question"]
    assert (question["followUp"], question["skills"]) == (True, ["Java"])
    # Réponse complète, passée ou hors sujet : on avance.
    for answer in (STORY, "", "Bonjour bonsoir"):
        assert ask(me, job_id, [exchange(answer)])["followUp"] is False
    assert ask(me, job_id, [exchange(STORY)], difficulty="HARD")["followUp"] is True


def test_no_result_is_asked_after_an_introduction(me, job_id):
    first = ask(me, job_id, type="HR")
    follow_up = ask(me, job_id, [{**first, "answer": "J'ai cinq ans d'expérience."}], type="HR")
    assert follow_up["question"] == "Pouvez-vous détailler un peu plus votre réponse ?"


def test_next_topic_uses_what_was_said_earlier(me, job_id):
    said = STORY + " Tout tournait sur Kubernetes, avec Kafka."
    exchanges = interview(me, job_id, lambda q: said, type="TECHNICAL")
    questions = [e["question"] for e in exchanges]
    assert any(q.startswith("Vous avez parlé de Kubernetes tout à l'heure, alors que votre CV") for q in questions)
    assert any(q.startswith("Vous avez cité Kafka tout à l'heure") for q in questions)
    silent = [e["question"] for e in interview(me, job_id, lambda q: "", type="TECHNICAL")]
    assert len(silent) == 5 and not any("tout à l'heure" in q for q in silent)


# ───── Question suivante, par le modèle ─────

SHORT = "Chez Acme, j'ai découpé le service de facturation Java."


def test_the_model_words_the_follow_up_from_the_whole_interview(me, job_id, model):
    model["reply"] = {"question": "Une fois le service de facturation découpé, qu'avez-vous gagné ??"}
    question = ask(me, job_id, [exchange("J'ai commencé en 2020.", "Et votre parcours ?", ()), exchange(SHORT)])
    assert question == {"category": "TECHNIQUE", "skills": ["Java"], "followUp": True,
                        "question": "Une fois le service de facturation découpé, qu'avez-vous gagné ?"}
    # Les règles disent quoi demander.
    assert "J'ai commencé en 2020." in model["prompts"][0] and "À obtenir : le résultat obtenu" in model["prompts"][0]


def test_the_model_only_recalls_the_exact_words_of_the_candidate(me, job_id, model):
    plan = client.post(URL, headers=me, json={"jobId": job_id, "type": "HR"}).json()["questions"]
    said = STORY.replace("Java", "métier").replace("Spring Boot", "la nouvelle version")
    history = [{**plan[0], "answer": said}]
    model["reply"] = {"quote": "le délai a été réduit de 30 %."}
    question = ask(me, job_id, history, type="HR")
    assert question["question"] == f"Je reviens sur ce que vous avez dit : « le délai a été réduit de 30 % ». {plan[1]['question']}"
    assert question["followUp"] is False
    for quote in ("j'ai dirigé dix personnes", "le délai", "", said[:190]):
        model["reply"] = {"quote": quote}
        assert ask(me, job_id, history, type="HR")["question"] == plan[1]["question"]


@pytest.mark.parametrize("reply", [
    None,
    {"question": 12},
    {"question": "Avez-vous des enfants, vous qui avez découpé ce service ?"},
    {"question": "Très bien ?"},
    {"question": "Décrivez-vous un projet récent où vous avez utilisé Java ?"},  # déjà posée
    {"question": "Pourquoi avez-vous choisi Terraform pour ce service de facturation ?"},
    {"question": "Comment avez-vous découpé la facturation avec vos 12 collègues ?"},
    {"question": "Que pensez-vous des vacances au bord de la mer ?"},
])
def test_unsuitable_model_wording_is_replaced_by_the_rules(me, job_id, model, reply):
    model["reply"] = reply
    assert ask(me, job_id, [exchange(SHORT)])["question"].startswith("Et quel a été le résultat ?")


def test_after_a_worded_follow_up_the_next_one_asks_for_something_else(me, job_id, model):
    history = [exchange(SHORT), exchange("Oui, tout à fait.", "Qu'avez-vous gagné avec ce découpage ?", followUp=True)]
    ask(me, job_id, history, difficulty="HARD")
    assert "À obtenir : plus de détails" in model["prompts"][-1]
    assert ask(me, job_id, history)["followUp"] is False


def test_the_paid_model_is_used_only_when_chosen(me, job_id, stub_llm, monkeypatch):
    stub_llm.reply({"question": "Une fois la facturation découpée, qu'avez-vous gagné ?"})
    assert ask(me, job_id, [exchange(SHORT)])["question"].startswith("Et quel a été le résultat ?")
    monkeypatch.setattr(settings, "ai_engine", "llm")
    assert ask(me, job_id, [exchange(SHORT)])["question"].startswith("Une fois la facturation")


def test_next_question_needs_a_cv_a_job_and_a_reasonable_pace(me, job_id):
    body = {"jobId": job_id}
    assert client.post(f"{URL}/next", headers={"X-Auth-User-Id": str(uuid.uuid4())}, json=body).status_code == 422
    assert client.post(f"{URL}/next", headers=me, json={"jobId": str(uuid.uuid4())}).status_code == 404
    assert client.post(f"{URL}/next", headers=me, json={**body, "exchanges": [exchange("a")] * (MAX_EXCHANGES + 1)}).status_code == 422
    codes = [client.post(f"{URL}/next", headers=me, json=body).status_code for _ in range(assistant_service.MAX_PER_MINUTE + 1)]
    assert codes[-1] == 429


# ───── Bilan ─────


def finish(me, job_id, exchanges, save=True, **options):
    response = client.post(f"{URL}/reports", headers=me, json={
        "jobId": job_id, "mode": "WRITTEN", "save": save, "exchanges": exchanges, **options})
    assert response.status_code == 200, response.text
    return response.json()


def criteria(report):
    return {c["criterion"]: (c["met"], c["total"]) for c in report["criteria"]}


def test_report_counts_what_is_acquired_and_what_to_fix_first(me, job_id):
    report = finish(me, job_id, [
        exchange(STORY, score=90),
        exchange("On a utilisé Spring Boot.", "Et Spring Boot ?", ["Spring Boot"], score=30),
        exchange("", "Un désaccord avec un collègue ?", [], score=0),
        exchange("Votre projet me plaît.", "Qu'est-ce qui vous attire dans ce projet ?", [], score=40),
    ])
    assert report["score"] == 40
    # La motivation ne compte ni pour l'exemple, ni pour le résultat ; la question passée non plus.
    assert criteria(report) == {"RELEVANCE": (3, 4), "EXAMPLE": (2, 2), "RESULT": (1, 2), "OWNERSHIP": (1, 2), "SKILLS": (2, 2),
                                "DEVELOPMENT": (1, 3)}
    assert [(p["criterion"], p["exchange"]) for p in report["priorities"]] == [("DEVELOPMENT", 1), ("RESULT", 1), ("OWNERSHIP", 1)]
    assert report["skillsToReview"] == ["Spring Boot"]


def test_a_follow_up_completes_its_question(me, job_id):
    first = exchange("Chez Acme, j'ai migré un service Java.", score=50)
    assert criteria(finish(me, job_id, [first], save=False))["RESULT"] == (0, 1)
    completed = finish(me, job_id, [first, exchange("Le délai a baissé de 30 %.", "Et le résultat ?", followUp=True, score=50)], save=False)
    assert criteria(completed)["RESULT"] == (1, 1)


def test_nothing_is_kept_unless_the_candidate_asks(me, job_id):
    assert finish(me, job_id, [exchange(STORY, score=90)], save=False)["id"] is None
    assert client.get(f"{URL}/reports", headers=me).json() == []


def test_saved_reports_show_progress_and_what_comes_back(me, job_id):
    weak = exchange("Chez Acme, j'ai utilisé Java.", score=50)
    first = finish(me, job_id, [weak], difficulty="HARD")
    assert first["previousScore"] is None and not any(p["recurring"] for p in first["priorities"])
    # Un autre type ou une autre difficulté ne se compare pas.
    assert finish(me, job_id, [weak], save=False)["previousScore"] is None
    second = finish(me, job_id, [exchange(STORY, score=90), weak], difficulty="HARD")
    result = next(c for c in second["criteria"] if c["criterion"] == "RESULT")
    assert second["previousScore"] == 50
    assert result == {"criterion": "RESULT", "met": 1, "total": 2, "previousMet": 0, "previousTotal": 1}
    assert next(p for p in second["priorities"] if p["criterion"] == "RESULT")["recurring"] is True

    listed = client.get(f"{URL}/reports", headers=me).json()
    assert [r["id"] for r in listed] == [second["id"], first["id"]]
    assert listed[0]["jobTitle"] == "Développeur Backend" and listed[0]["mainPriority"] == second["priorities"][0]["criterion"]
    assert client.get(f"{URL}/reports/{second['id']}", headers=me).json() == second


def test_reports_are_private_and_can_be_deleted(me, job_id, db_session):
    report = finish(me, job_id, [exchange(STORY, score=90)])
    url, other = f"{URL}/reports/{report['id']}", new_candidate(db_session)
    assert client.get(url, headers=other).status_code == 404
    assert client.get(f"{URL}/reports", headers=other).json() == []
    deleted = client.delete(url, headers=other)
    assert deleted.status_code == 204
    assert client.get(url, headers=me).status_code == 200
    deleted = client.delete(url, headers=me)
    assert deleted.status_code == 204
    assert client.get(url, headers=me).status_code == 404


def test_only_the_latest_reports_are_kept(me, job_id):
    ids = [finish(me, job_id, [exchange(STORY, score=90)])["id"] for _ in range(MAX_REPORTS + 1)]
    listed = [r["id"] for r in client.get(f"{URL}/reports", headers=me).json()]
    assert listed == ids[:0:-1]


def test_reports_are_exported_and_erased_with_the_account(me, job_id):
    report = finish(me, job_id, [exchange(STORY, score=90)])
    data = f"/api/v1/ai/candidates/{me['X-Auth-User-Id']}/data"
    exported = client.get(data).json()
    assert [r["id"] for r in exported["practiceReports"]] == [report["id"]] and exported["parsedCv"]
    deleted = client.delete(data)
    assert deleted.status_code == 204
    assert client.get(data).json() == {"parsedCv": None, "parsedAt": None, "practiceReports": [], "careerPath": None}


def test_a_follow_up_is_judged_on_what_it_adds(me, job_id):
    def score(answer):
        body = {"jobId": job_id, "answers": [{"question": "Et le résultat ?", "skills": ["Java"], "answer": answer, "followUp": True}]}
        return client.post(f"{URL}/feedback", headers=me, json=body).json()["answers"][0]

    assert score("Le délai a baissé de 30 %.")["score"] == 67
    assert score("Le délai a baissé de 30 % en deux mois, et le support a reçu deux fois moins d'appels.")["score"] == 100
    assert not any("Java" in text for text in score("Je ne sais plus.")["improvements"])
