"""Lecture des API de la plateforme au nom de l'utilisateur connecté : recruteur (AI-COPILOT-01) ou candidat (AI-TRACK-02).

Le service IA n'a aucun droit propre : il transmet l'identité signée reçue du gateway, et chaque service la vérifie et applique
ses règles (entreprise, embauche anonyme, audit) comme pour une page de l'application. Ce client ne sait que lire.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Mapping
from typing import Any

import httpx
from fastapi import Request
from opentelemetry.trace import get_current_span

from app.core.config import settings
from app.core.tracing import header

log = logging.getLogger(__name__)

IDENTITY_HEADERS = ("x-auth-user-id", "x-auth-user-role", "x-auth-timestamp", "x-auth-signature",
                    "x-auth-email-verified", "x-auth-email-verified-signature")
TIMEOUT_SECONDS = 10.0


class PlatformError(Exception):
    """Lecture refusée ou service arrêté ; le message peut être montré à l'utilisateur."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class PlatformClient:
    def __init__(self, identity: Mapping[str, str], transport: httpx.AsyncBaseTransport | None = None):
        self._identity = dict(identity)
        self._client = httpx.AsyncClient(transport=transport, timeout=TIMEOUT_SECONDS)

    async def close(self) -> None:
        await self._client.aclose()

    async def users(self, path: str, **params: Any) -> Any:
        return await self._get(settings.user_service_uri, f"/api/v1/users{path}", params)

    async def jobs(self, path: str = "", **params: Any) -> Any:
        return await self._get(settings.job_service_uri, f"/api/v1/jobs{path}", params)

    async def applications(self, path: str = "", **params: Any) -> Any:
        return await self._get(settings.application_service_uri, f"/api/v1/applications{path}", params)

    async def _get(self, base: str, path: str, params: dict) -> Any:
        # Un identifiant ne doit pas pouvoir mener à un autre endpoint (« .. », « ? », « # »).
        if not re.fullmatch(r"(?:/[A-Za-z0-9-]+)+", path):
            raise ValueError("Chemin refusé")
        headers = {**self._identity, "traceparent": header(get_current_span())}
        try:
            response = await self._client.get(f"{base}{path}", params=params, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("Plateforme : %s injoignable (%s)", base, type(exc).__name__)
            raise PlatformError("Un service de la plateforme ne répond pas : réessayez dans un instant.") from exc
        if response.is_success:
            return response.json()
        raise PlatformError(_message(response), response.status_code)


def _message(response: httpx.Response) -> str:
    if response.status_code == 401:
        return "Votre session a expiré : renvoyez votre message."
    try:
        message = response.json().get("message")
    except (ValueError, AttributeError):
        message = None
    return message if isinstance(message, str) and message and response.status_code < 500 else (
        "Ces données sont momentanément indisponibles.")


def identity_of(request: Request) -> dict[str, str]:
    return {name: request.headers[name] for name in IDENTITY_HEADERS if name in request.headers}


async def get_platform_client(request: Request):
    """Dépendance FastAPI (surchargée dans les tests)."""
    client = PlatformClient(identity_of(request))
    try:
        yield client
    finally:
        await client.close()
