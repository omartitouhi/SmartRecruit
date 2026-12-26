from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, HTTPException, status
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_session, init_db
from app.core.errors import register_error_handlers
from app.core.tracing import TraceMiddleware, configure_logging
from app.messaging import start_consumer
from app.routers import applications, call_notes, candidate_data, career, coaching, copilot, cv_imports, cv_parsing, external_jobs, first_interview, interview, job_analysis, job_assistant, matching, recommendation, skill_gap, skills, talent_search, usage, video_practice
from app.services.llm_usage import UsageMiddleware


configure_logging()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    consumer = start_consumer()
    yield
    if consumer:
        consumer.stop()


app = FastAPI(
    title="SmartRecruit AI Service",
    description="CV Parsing, Job Analysis, Matching, Recommendation, Skill Gap (IA-01 à IA-05), questions d'entretien.",
    version="1.0.0",
    lifespan=lifespan,
)

API_PREFIX = "/api/v1/ai"

app.include_router(cv_parsing.router, prefix=API_PREFIX)
app.include_router(cv_imports.router, prefix=API_PREFIX)
app.include_router(job_analysis.router, prefix=API_PREFIX)
app.include_router(matching.router, prefix=API_PREFIX)
app.include_router(recommendation.router, prefix=API_PREFIX)
app.include_router(skill_gap.router, prefix=API_PREFIX)
app.include_router(candidate_data.router, prefix=API_PREFIX)
app.include_router(interview.router, prefix=API_PREFIX)
app.include_router(first_interview.router, prefix=API_PREFIX)
app.include_router(call_notes.router, prefix=API_PREFIX)
app.include_router(applications.router, prefix=API_PREFIX)
app.include_router(job_assistant.router, prefix=API_PREFIX)
app.include_router(coaching.router, prefix=API_PREFIX)
app.include_router(career.router, prefix=API_PREFIX)
app.include_router(skills.router, prefix=API_PREFIX)
app.include_router(video_practice.router, prefix=API_PREFIX)
app.include_router(external_jobs.router, prefix=API_PREFIX)
app.include_router(copilot.router, prefix=API_PREFIX)
app.include_router(talent_search.router, prefix=API_PREFIX)
app.include_router(usage.router, prefix=API_PREFIX)

register_error_handlers(app)
app.add_middleware(TraceMiddleware)
app.add_middleware(UsageMiddleware)

# Métriques Prometheus sur /metrics (lues par le ServiceMonitor du chart Helm smartrecruit).
# Les sondes Kubernetes sont exclues pour ne pas fausser le trafic mesuré.
Instrumentator(
    excluded_handlers=[f"{API_PREFIX}/ping", f"{API_PREFIX}/ready", "/metrics"],
).instrument(app).expose(app, include_in_schema=False)


@app.get(f"{API_PREFIX}/ping")
async def ping():
    return {
        "service": settings.service_name,
        "status": "UP",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get(f"{API_PREFIX}/ready")
def ready(session: Session = Depends(get_session)):
    """Sonde de disponibilité (Kubernetes) : le service n'est prêt que si ai_db répond."""
    try:
        session.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Base de données indisponible.") from exc
    return {"service": settings.service_name, "status": "READY"}
