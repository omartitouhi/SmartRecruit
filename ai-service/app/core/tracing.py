"""BE-OPS-16 : les étapes d'une requête, envoyées à Jaeger si TRACING_OTLP_URL est renseigné, et son traceId sur chaque ligne de log.

La requête arrive avec l'en-tête W3C `traceparent` posé par la gateway. Les étapes portent le modèle de la route : aucun identifiant.
"""

import logging
from contextlib import contextmanager
from contextvars import ContextVar

from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.trace import Span, SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

from app.core.config import settings

_trace_id: ContextVar[str] = ContextVar("trace_id", default="-")
_propagator = TraceContextTextMapPropagator()


def _new_provider(url: str) -> TracerProvider:
    provider = TracerProvider(resource=Resource.create({"service.name": "ai-service"}))
    if url:
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=url)))
    return provider


_provider = _new_provider(settings.tracing_otlp_url)


@contextmanager
def trace(name: str, traceparent: str, kind: SpanKind = SpanKind.CONSUMER):
    """Étape suivante de la trace reçue, ou première d'une nouvelle trace si l'en-tête est absent ou illisible."""
    span = _provider.get_tracer("smartrecruit").start_span(name, context=_propagator.extract({"traceparent": traceparent}), kind=kind)
    token = _trace_id.set(format(span.get_span_context().trace_id, "032x"))
    try:
        yield span
    except BaseException as exc:
        span.set_status(Status(StatusCode.ERROR, type(exc).__name__))
        raise
    finally:
        _trace_id.reset(token)
        span.end()


def header(span: Span) -> str:
    context = span.get_span_context()
    return f"00-{context.trace_id:032x}-{context.span_id:016x}-{int(context.trace_flags):02x}"


class TraceMiddleware:
    """ASGI pur : le contexte reste celui de la requête, y compris pour la ligne d'accès d'uvicorn."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"].endswith(("/ping", "/ready", "/metrics")):  # sondes, appelées toutes les quelques secondes
            return await self.app(scope, receive, send)
        received = dict(scope["headers"]).get(b"traceparent", b"").decode("latin-1")
        with trace(scope["method"], received, SpanKind.SERVER) as span:

            async def send_and_note(message):
                if message["type"] == "http.response.start":
                    span.set_attribute("http.response.status_code", message["status"])
                    if message["status"] >= 500:
                        span.set_status(Status(StatusCode.ERROR))
                await send(message)

            try:
                await self.app(scope, receive, send_and_note)
            finally:
                route = getattr(scope.get("route"), "path", None)
                if route:
                    span.update_name(f"{scope['method']} {route}")


class TraceFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.traceId = _trace_id.get()
        return True


def configure_logging() -> None:
    """Une seule sortie pour l'application et uvicorn, qui a déjà posé les siennes quand il charge l'application."""
    handler = logging.StreamHandler()
    handler.addFilter(TraceFilter())
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s [%(traceId)s] %(name)s : %(message)s"))
    logging.getLogger().addHandler(handler)
    for name in ("uvicorn", "uvicorn.access"):
        logger = logging.getLogger(name)
        logger.handlers.clear()
        logger.propagate = True
