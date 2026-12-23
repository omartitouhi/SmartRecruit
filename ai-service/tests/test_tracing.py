"""BE-OPS-16 : traceId dans les logs."""

import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.tracing import TraceFilter, TraceMiddleware

TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736"


def _logged_trace_id() -> str:
    record = logging.LogRecord("test", logging.INFO, __file__, 1, "message", None, None)
    TraceFilter().filter(record)
    return record.traceId


app = FastAPI()
app.add_middleware(TraceMiddleware)


@app.get("/")
def trace():
    return _logged_trace_id()


def test_log_lines_have_the_trace_of_the_request():
    with TestClient(app) as client:
        assert client.get("/", headers={"traceparent": f"00-{TRACE_ID}-00f067aa0ba902b7-01"}).json() == TRACE_ID
        generated = client.get("/", headers={"traceparent": "illisible"}).json()
    assert len(generated) == 32 and generated != TRACE_ID
    assert _logged_trace_id() == "-"
