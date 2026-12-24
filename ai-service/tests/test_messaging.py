"""BE-OPS-13 : demandes reçues de RabbitMQ. La vraie file est exercée par backend/e2e."""

import json
import uuid
from types import SimpleNamespace

import pytest
from pika.exceptions import AMQPConnectionError

from app import messaging
from app.core.config import settings
from app.messaging import QUEUE, RETRY_DELAYS, Consumer, start_consumer
from app.models import JobAnalysis

JOB = uuid.uuid4()
OFFER = {"jobId": str(JOB), "title": "Développeur Java", "description": "Java et Spring Boot exigés, 3 ans d'expérience.",
         "requiredSkills": [{"name": "Java", "mandatory": True, "weight": 3, "minLevel": None}]}

TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736"


class FakeBroker:
    """Connexion et canal à la fois : livre les messages puis arrête le consommateur."""

    def __init__(self, *messages):
        self.messages = messages
        self.consumer = None
        self.log = []
        self.published = []
        self.slept = []

    def channel(self):
        return self

    def confirm_delivery(self):
        pass

    def basic_qos(self, prefetch_count):
        pass

    def close(self):
        pass

    def sleep(self, seconds):
        self.slept.append(seconds)

    def consume(self, queue, inactivity_timeout):
        assert queue == QUEUE
        yield None, None, None
        for tag, (event, body) in enumerate(self.messages, 1):
            yield (SimpleNamespace(routing_key=event, delivery_tag=tag),
                   SimpleNamespace(headers={"traceparent": f"00-{TRACE_ID}-00f067aa0ba902b7-01"}, message_id="m"), json.dumps(body).encode())
        self.consumer.stop()
        yield None, None, None

    def basic_ack(self, tag):
        self.log.append(("ack", tag))

    def basic_reject(self, tag, requeue):
        self.log.append(("reject", tag, requeue))

    def basic_publish(self, exchange, routing_key, body, properties, mandatory):
        self.published.append((routing_key, json.loads(body), properties))


@pytest.fixture
def run(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")
    monkeypatch.setattr(db_session, "close", lambda: None)

    def _run(*messages, connect=None):
        broker = FakeBroker(*messages)
        broker.consumer = Consumer(new_session=lambda: db_session, connect=connect and (lambda: connect(broker)) or (lambda: broker))
        broker.consumer.run()
        return broker

    return _run


def test_an_offer_is_analysed(run, db_session):
    broker = run(("job.analysis-requested", OFFER))
    assert broker.log == [("ack", 1)]
    assert db_session.get(JobAnalysis, JOB).title == "Développeur Java"


def test_a_score_is_sent_back_with_its_request(run, monkeypatch):
    async def score(payload, llm, session):
        from app.schemas.common import MatchScore
        assert payload.job_id == JOB
        return MatchScore(score=72.5, criteria=[])

    monkeypatch.setattr(messaging, "compute_match_score", score)
    request = {"cvId": str(uuid.uuid4()), "jobId": str(JOB), "cvParsedAt": "2026-12-20T08:00:00Z"}
    broker = run(("match.score-requested", {"applicationId": "a", **request}))
    (event, body, properties), = broker.published
    assert event == "match.scored"
    assert body["applicationId"] == "a" and body["request"] == request and body["score"]["score"] == 72.5
    assert properties.headers["traceparent"].startswith(f"00-{TRACE_ID}-")
    assert broker.log == [("ack", 1)]


def test_after_three_failures_the_request_is_set_aside_and_the_next_one_handled(run):
    unknown_cv = {"applicationId": "a", "cvId": str(uuid.uuid4()), "jobId": str(JOB)}
    broker = run(("match.score-requested", unknown_cv), ("job.analysis-requested", OFFER))
    assert broker.log == [("reject", 1, False), ("ack", 2)]
    assert broker.slept == list(RETRY_DELAYS)
    assert broker.published == []


def test_an_unknown_event_is_set_aside(run):
    assert run(("autre", {})).log == [("reject", 1, False)]


def test_the_connection_is_tried_again(run, monkeypatch):
    monkeypatch.setattr(messaging, "RECONNECT_DELAY", 0)
    attempts = []

    def connect(broker):
        attempts.append(1)
        if len(attempts) == 1:
            raise AMQPConnectionError()
        return broker

    assert run(("job.analysis-requested", OFFER), connect=connect).log == [("ack", 1)]
    assert len(attempts) == 2


def test_nothing_starts_without_broker(monkeypatch):
    assert start_consumer() is None
    monkeypatch.setattr(settings, "rabbitmq_host", "rabbitmq")
    monkeypatch.setattr(messaging, "Consumer", lambda: SimpleNamespace(start=lambda: None))
    assert start_consumer() is not None
