"""BE-OPS-16 : traceId dans les logs."""

import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient

from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app.core import tracing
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


@app.get("/cvs/{cv_id}")
def broken(cv_id: str):
    raise RuntimeError(cv_id)


def test_log_lines_have_the_trace_of_the_request():
    with TestClient(app) as client:
        assert client.get("/", headers={"traceparent": f"00-{TRACE_ID}-00f067aa0ba902b7-01"}).json() == TRACE_ID
        generated = client.get("/", headers={"traceparent": "illisible"}).json()
    assert len(generated) == 32 and generated != TRACE_ID
    assert _logged_trace_id() == "-"


def test_a_step_has_its_route_its_result_and_its_parent(monkeypatch):
    exporter = InMemorySpanExporter()
    provider = tracing._new_provider("")
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    monkeypatch.setattr(tracing, "_provider", provider)
    with TestClient(app, raise_server_exceptions=False) as client:
        client.get("/", headers={"traceparent": f"00-{TRACE_ID}-00f067aa0ba902b7-01"})
        client.get("/cvs/42")
        client.get("/metrics")
    read, failed = exporter.get_finished_spans()
    assert read.name == "GET /" and read.attributes["http.response.status_code"] == 200
    assert format(read.context.trace_id, "032x") == TRACE_ID and format(read.parent.span_id, "016x") == "00f067aa0ba902b7"
    assert failed.name == "GET /cvs/{cv_id}" and not failed.status.is_ok


def test_steps_are_sent_only_with_an_address():
    assert not tracing._new_provider("")._active_span_processor._span_processors
    provider = tracing._new_provider("http://127.0.0.1:9/v1/traces")
    assert len(provider._active_span_processor._span_processors) == 1
    provider.shutdown()
