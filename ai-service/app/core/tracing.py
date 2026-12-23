"""BE-OPS-16 : le traceId de la requête sur chaque ligne de log, lu dans l'en-tête W3C `traceparent` posé par la gateway."""

import logging
import re
import uuid
from contextlib import contextmanager
from contextvars import ContextVar

_TRACEPARENT = re.compile(rb"00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}")
_trace_id: ContextVar[str] = ContextVar("trace_id", default="-")


@contextmanager
def trace(trace_id: str):
    """Le traceId des lignes de log d'un traitement hors requête HTTP."""
    token = _trace_id.set(trace_id)
    try:
        yield
    finally:
        _trace_id.reset(token)


class TraceMiddleware:
    """ASGI pur : le contexte reste celui de la requête, y compris pour la ligne d'accès d'uvicorn."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        match = _TRACEPARENT.fullmatch(dict(scope["headers"]).get(b"traceparent", b""))
        token = _trace_id.set(match.group(1).decode() if match else uuid.uuid4().hex)
        try:
            await self.app(scope, receive, send)
        finally:
            _trace_id.reset(token)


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
