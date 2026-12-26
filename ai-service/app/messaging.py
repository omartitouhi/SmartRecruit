"""BE-OPS-13 : demandes reçues de RabbitMQ (analyse d'une offre, score d'une candidature).

Elles suivent le même chemin que les appels HTTP équivalents. Service arrêté : elles attendent dans la file, créée par le
serveur de messages lui-même (deploy/rabbitmq/definitions.json). Après trois échecs, une demande passe dans
`ai-service.jobs.dead`. Sans RABBITMQ_HOST, rien ne démarre et tout passe par HTTP.
"""

import asyncio
import json
import logging
import threading
import uuid
from contextlib import closing
from datetime import datetime, timezone

import pika
from opentelemetry.trace import StatusCode
from pika.adapters.blocking_connection import BlockingChannel
from pika.exceptions import AMQPError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.database import get_engine
from app.core.tracing import header, trace
from app.routers.job_analysis import JobAnalysisRequest, analyze_job
from app.routers.matching import MatchRequest, compute_match_score
from app.services.llm_client import get_llm_client
from app.services.llm_usage import current_path

logger = logging.getLogger(__name__)

EXCHANGE = "smartrecruit"
QUEUE = "ai-service.jobs"
RETRY_DELAYS = (2, 10)
RECONNECT_DELAY = 5


def handle(event: str, body: dict, session: Session) -> dict | None:
    """Traite une demande ; renvoie l'événement `match.scored` à publier, s'il y en a un."""
    llm = get_llm_client()
    current_path.set("/matching")
    if event == "job.analysis-requested":
        asyncio.run(analyze_job(JobAnalysisRequest.model_validate(body), llm, session))
        return None
    if event == "match.score-requested":
        score = asyncio.run(compute_match_score(MatchRequest.model_validate(body), llm, session))
        request = {key: value for key, value in body.items() if key != "applicationId"}
        return {"applicationId": body["applicationId"], "request": request,
                "score": score.model_dump(mode="json", by_alias=True, exclude_none=True)}
    raise ValueError(f"Événement inconnu : {event}")


class Consumer(threading.Thread):
    def __init__(self, new_session=None, connect=None):
        super().__init__(name="rabbitmq", daemon=True)
        self._stopping = threading.Event()
        self._new_session = new_session or (lambda: sessionmaker(bind=get_engine(), expire_on_commit=False)())
        self._connect = connect or _connect

    def stop(self) -> None:
        self._stopping.set()

    def run(self) -> None:
        while not self._stopping.is_set():
            try:
                with closing(self._connect()) as connection:
                    self._consume(connection)
            except (AMQPError, OSError) as exc:
                logger.warning("RabbitMQ indisponible (%s), nouvel essai dans %s s", type(exc).__name__, RECONNECT_DELAY)
                self._stopping.wait(RECONNECT_DELAY)

    def _consume(self, connection) -> None:
        channel = connection.channel()
        channel.confirm_delivery()
        channel.basic_qos(prefetch_count=1)
        for method, properties, body in channel.consume(QUEUE, inactivity_timeout=1):
            if self._stopping.is_set():
                return  # une demande reçue mais non acquittée retourne dans la file
            if method is not None:
                self._process(connection, channel, method, properties, body)

    def _process(self, connection, channel: BlockingChannel, method, properties, body: bytes) -> None:
        with trace(f"receive {method.routing_key}", (properties.headers or {}).get("traceparent") or "") as span:
            for delay in (*RETRY_DELAYS, None):
                try:
                    with closing(self._new_session()) as session:
                        answer = handle(method.routing_key, json.loads(body), session)
                    break
                except Exception as exc:  # toute panne mène à un nouvel essai, puis à la file des échecs
                    logger.warning("Demande %s %s en échec : %s", method.routing_key, properties.message_id,
                                   getattr(exc, "detail", None) or type(exc).__name__)
                    if delay is None:
                        span.set_status(StatusCode.ERROR)
                        channel.basic_reject(method.delivery_tag, requeue=False)
                        return
                    connection.sleep(delay)  # garde la connexion en vie
            if answer is not None:
                channel.basic_publish(EXCHANGE, "match.scored", json.dumps(answer).encode(), pika.BasicProperties(
                    content_type="application/json", delivery_mode=pika.DeliveryMode.Persistent,
                    message_id=str(uuid.uuid4()),
                    headers={"occurredAt": datetime.now(timezone.utc).isoformat(), "traceparent": header(span)},
                ), mandatory=True)
            channel.basic_ack(method.delivery_tag)


def _connect() -> pika.BlockingConnection:
    return pika.BlockingConnection(pika.ConnectionParameters(
        host=settings.rabbitmq_host, heartbeat=60, blocked_connection_timeout=30, socket_timeout=5,
        credentials=pika.PlainCredentials(settings.rabbitmq_username, settings.rabbitmq_password)))


def start_consumer() -> Consumer | None:
    if not settings.rabbitmq_host:
        return None
    logging.getLogger("pika").setLevel(logging.CRITICAL)  # ses pannes sont déjà résumées ici
    consumer = Consumer()
    consumer.start()
    return consumer
