"""AI-USAGE-01 : consommation des appels à OpenRouter."""

import asyncio
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app.main import app
from app.models import LlmCall
from app.services import llm_usage
from app.services.llm_client import LLMError, OpenRouterClient

client = TestClient(app)
URL = "/api/v1/ai/usage"


def _call(feature: str, days_ago: int, cost: float, failed: bool = False) -> LlmCall:
    return LlmCall(called_at=datetime.now(timezone.utc) - timedelta(days=days_ago), feature=feature, model="test/model", failed=failed,
                   prompt_tokens=0 if failed else 100, completion_tokens=0 if failed else 20, cost=cost)


def _client(response: httpx.Response, seen: list) -> OpenRouterClient:
    return OpenRouterClient("sk-test", "test/model", "https://openrouter.test/api/v1", 1, httpx.MockTransport(lambda _: response),
                            on_call=lambda model, usage: seen.append((model, usage)))


def test_usage_is_added_up_by_day_and_by_feature(db_session):
    db_session.add_all([_call("CV", 0, 0.02), _call("COPILOT", 0, 0.05), _call("CV", 2, 0.01), _call("CV", 2, 0, failed=True), _call("CV", 60, 9)])
    db_session.commit()
    body = client.get(URL).json()
    assert body["llm"] is False and body["model"]
    assert body["total"] == {"calls": 4, "failures": 1, "prompt_tokens": 300, "completion_tokens": 60, "cost": pytest.approx(0.08)}
    assert [(day["calls"], day["failures"]) for day in body["days"]] == [(2, 1), (2, 0)]
    assert body["days"][1]["day"] == datetime.now(timezone.utc).date().isoformat()
    assert [(f["feature"], f["calls"]) for f in body["features"]] == [("COPILOT", 1), ("CV", 3)]
    older = client.get(URL, params={"from": str(date.today() - timedelta(days=90))}).json()
    assert older["total"]["calls"] == 5


def test_an_empty_or_wrong_period():
    empty = client.get(URL).json()
    assert empty["total"]["calls"] == 0 and empty["days"] == [] and empty["features"] == []
    for period in ({"from": "2026-02-01", "to": "2026-01-01"}, {"from": "2020-01-01", "to": "2026-01-01"}):
        assert client.get(URL, params=period).status_code == 400


@pytest.mark.parametrize(("path", "feature"), [
    ("/api/v1/ai/cv-imports", "CV"), ("/api/v1/ai/job-analysis", "MATCHING"), ("/api/v1/ai/job-analysis/draft", "OFFER_WRITING"),
    ("/api/v1/ai/interview/practice/next", "PRACTICE"), ("/api/v1/ai/interview/first/notes", "INTERVIEW"), ("", "OTHER"),
])
def test_each_path_belongs_to_a_feature(path, feature):
    assert llm_usage.feature_of(path) == feature


def test_the_client_reports_every_call():
    seen: list = []
    usage = {"prompt_tokens": 12, "completion_tokens": 3, "cost": 0.0004}
    answer = httpx.Response(200, json={"choices": [{"message": {"content": "Bonjour"}}], "usage": usage})
    asyncio.run(_client(answer, seen).chat_with_tools([], [], 1))
    # Facturée, même si elle ne contient aucun message.
    with pytest.raises(LLMError):
        asyncio.run(_client(httpx.Response(200, json={"choices": [], "usage": usage}), seen).chat_with_tools([], [], 1))
    for broken in (httpx.Response(500), httpx.Response(200, json=[])):
        with pytest.raises(LLMError):
            asyncio.run(_client(broken, seen).chat_with_tools([], [], 1))
    assert seen == [("test/model", usage), ("test/model", usage), ("test/model", None), ("test/model", None)]


def test_a_call_is_recorded_under_the_feature_of_the_request(db_session):
    llm_usage.current_path.set("/api/v1/ai/copilot/chat")
    engine = db_session.get_bind()
    llm_usage.record_call("test/model", {"prompt_tokens": 7, "completion_tokens": None, "cost": 0.001}, engine)
    llm_usage.record_call("test/model", None, engine)
    rows = db_session.query(LlmCall).order_by(LlmCall.failed).all()
    assert [(r.feature, r.prompt_tokens, r.completion_tokens, r.cost, r.failed) for r in rows] == [
        ("COPILOT", 7, 0, 0.001, False), ("COPILOT", 0, 0, 0, True)]


def test_a_broken_counter_never_breaks_the_call(caplog):
    llm_usage.record_call("test/model", {}, create_engine("sqlite://"))  # aucune table
    assert "Consommation du LLM non enregistrée" in caplog.text
