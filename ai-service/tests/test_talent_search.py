"""Recherche de profils par description libre (AI-SEARCH-01)."""

import asyncio
import json
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.models import CvEmbedding
from app.schemas.common import CVParsingResult, ParsedExperience
from app.services.cv_store import delete_candidate_data, save_parsed_cv
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.talent_search import search_talents

DEV, ACCOUNTANT, SELLER = uuid.UUID(int=1), uuid.UUID(int=2), uuid.UUID(int=3)


def cv(skills, title, description):
    return CVParsingResult(skills=skills, education=[], languages=["Français"], experiences=[
        ParsedExperience(title=title, company="Acme", start_date=date(2020, 1, 1), end_date=None, description=description)])


CVS = {
    DEV: cv(["Java", "Spring Boot", "PostgreSQL"], "Ingénieur logiciel", "Microservices pour une banque"),
    ACCOUNTANT: cv(["Sage", "Paie"], "Comptable", "Paie de 40 salariés et déclarations sociales"),
    SELLER: cv(["Négociation"], "Vendeuse", "Vente en boutique"),
}


def search(session, text, llm=None, cvs=CVS):
    return asyncio.run(search_talents(session, llm, text, cvs, 10))


class Embeddings:
    """Faux OpenRouter : un axe par métier."""

    def __init__(self):
        self.requests = []
        self.status = 200

    def __call__(self, request):
        body = json.loads(request.content)
        self.requests.append((request.url.path, body))
        if self.status != 200:
            return httpx.Response(self.status)
        axes = [("logiciel", "programmation"), ("paie", "bulletins"), ("vente", "boutique")]
        data = [{"index": i, "embedding": [float(any(w in text.lower() for w in axis)) + 0.1 for axis in axes]}
                for i, text in enumerate(body["input"])]
        return httpx.Response(200, json={"data": data[::-1]})

    def client(self):
        return OpenRouterClient("key", "m", "https://llm.test/api/v1", 5, httpx.MockTransport(self))


@pytest.fixture
def words(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


@pytest.fixture
def embeddings(monkeypatch):
    monkeypatch.setattr(settings, "openrouter_api_key", "key")
    return Embeddings()


@pytest.mark.parametrize("text, expected", [
    ("quelqu'un qui fait du back-end", DEV),
    ("développement Postgres", DEV),
    ("profil comptabilité avec de la paie", ACCOUNTANT),
    ("une personne qui a travaillé pour une banque", DEV),
    ("commercial en boutique", SELLER),
])
def test_words_find_synonyms_fields_and_word_families(words, db_session, text, expected):
    found = search(db_session, text)
    assert found.engine == "words"
    assert found.results[0].candidate_id == expected


def test_words_leave_out_unrelated_profiles_and_explain(words, db_session):
    found = search(db_session, "back-end Java")
    assert [r.candidate_id for r in found.results] == [DEV]
    assert found.results[0].reason == "Compétences : Java, Spring Boot, Microservices · Expérience : Ingénieur logiciel"
    assert search(db_session, "soudeur sous-marin").results == []
    assert search(db_session, "j'ai").results == []
    assert search(db_session, "Java", cvs={}).results == []


def test_meaning_finds_what_the_words_miss_and_keeps_the_vectors(embeddings, db_session):
    found = search(db_session, "établir des bulletins", embeddings.client())
    assert found.engine == "semantic"
    assert found.results[0].candidate_id == ACCOUNTANT
    assert found.results[0].reason == "Expérience : Comptable"
    path, first = embeddings.requests[0]
    assert path == "/api/v1/embeddings"
    assert first["provider"] == {"data_collection": "deny"}
    assert len(first["input"]) == 3

    search(db_session, "programmation", embeddings.client())
    assert [len(body["input"]) for _, body in embeddings.requests] == [3, 1, 1]

    changed = {**CVS, SELLER: cv(["Paie"], "Gestionnaire de paie", "Bulletins")}
    assert {r.candidate_id for r in search(db_session, "bulletins", embeddings.client(), changed).results} == {ACCOUNTANT, SELLER}
    assert [len(body["input"]) for _, body in embeddings.requests][3:] == [1, 1]


def test_words_answer_when_the_embeddings_fail(embeddings, db_session):
    embeddings.status = 500
    found = search(db_session, "back-end", embeddings.client())
    assert (found.engine, found.results[0].candidate_id) == ("words", DEV)


def test_endpoint_ranks_known_cvs_and_erasure_removes_the_vector(embeddings, db_session):
    for candidate, parsed in CVS.items():
        save_parsed_cv(db_session, candidate, "0" * 64, parsed)
    app.dependency_overrides[get_llm_client] = embeddings.client
    try:
        client = TestClient(app)
        url = "/api/v1/ai/talent-search/rank"
        body = {"query": "paie", "candidateIds": [str(ACCOUNTANT), str(DEV), str(uuid.uuid4())]}
        answer = client.post(url, json=body).json()
        assert [r["candidateId"] for r in answer["results"]] == [str(ACCOUNTANT)]
        assert client.post(url, json={**body, "query": "p"}).status_code == 422
    finally:
        app.dependency_overrides.pop(get_llm_client, None)
    assert db_session.get(CvEmbedding, ACCOUNTANT) is not None
    delete_candidate_data(db_session, ACCOUNTANT)
    assert db_session.get(CvEmbedding, ACCOUNTANT) is None
