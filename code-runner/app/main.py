"""Exécution du code des candidats (BE-CODE-01). Aucun secret, aucune base, aucun compte : ce service ne sait rien de la
plateforme, et seuls job-service et application-service le joignent (réseau interne, NetworkPolicy)."""

from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, StringConstraints

from app.languages import LANGUAGES
from app.sandbox import Busy, Sandbox

app = FastAPI(title="SmartRecruit Code Runner", version="1.0.0")
sandbox = Sandbox()

Input = Annotated[str, StringConstraints(max_length=20_000)]


class RunRequest(BaseModel):
    language: Literal[tuple(LANGUAGES)]
    code: str = Field(max_length=50_000)
    # Une exécution par entrée : aucune ne voit la mémoire d'une autre.
    inputs: list[Input] = Field(min_length=1, max_length=20)


class RunResult(BaseModel):
    status: Literal["OK", "ERROR", "TIMEOUT", "MEMORY_LIMIT", "OUTPUT_LIMIT"]
    stdout: str
    stderr: str
    durationMs: int


@app.post("/run")
async def run(request: RunRequest) -> list[RunResult]:
    try:
        return await sandbox.run(request.language, request.code, request.inputs)
    except Busy as exc:
        raise HTTPException(503, "Trop de programmes attendent déjà leur tour.") from exc


@app.get("/health")
async def health():
    return {"status": "UP"}
