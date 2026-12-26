import asyncio
import json
import re
from collections.abc import Callable
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.core.metrics import LLM_CALLS_IN_PROGRESS
from app.services.llm_usage import record_call

T = TypeVar("T", bound=BaseModel)
R = TypeVar("R")

_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")


class LLMNotConfiguredError(Exception):
    """Aucune clé OpenRouter n'est configurée (OPENROUTER_API_KEY) -> 503."""


class LLMError(Exception):
    """Échec de l'appel OpenRouter ou sortie du LLM non conforme au schéma -> 502.

    Jamais rattrapé pour renvoyer une valeur par défaut : aucune donnée n'est inventée.
    """


class OpenRouterClient:
    """Client minimal de l'API chat completions d'OpenRouter (compatible OpenAI).

    Toute réponse est parsée en JSON puis validée contre un schéma Pydantic strict
    (garde-fou anti-hallucination, cf. Responsible AI) avant d'être renvoyée.
    """

    def __init__(
        self,
        api_key: str | None,
        model: str,
        base_url: str,
        timeout_seconds: float,
        transport: httpx.AsyncBaseTransport | None = None,
        on_call: Callable[[str, dict | None], None] | None = None,
    ):
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.transport = transport
        # Reçoit le modèle et la consommation annoncée, `None` après un échec (AI-USAGE-01).
        self.on_call = on_call

    async def complete_json(
        self, system: str, user: str, schema: type[T], timeout_seconds: float | None = None
    ) -> T:
        payload = {
            "model": self.model,
            "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        return parse_llm_json((await self._chat(payload, timeout_seconds)).get("content"), schema)

    async def chat_with_tools(self, messages: list[dict], tools: list[dict], timeout_seconds: float) -> dict:
        """Un tour de conversation avec outils (AI-COPILOT-01) : message du modèle, texte ou `tool_calls`.

        Les données de candidats ne passent que par des fournisseurs qui ne les gardent pas pour s'entraîner.
        """
        payload = {"model": self.model, "temperature": 0, "messages": messages, "tools": tools,
                   "provider": {"data_collection": "deny"}}
        return await self._chat(payload, timeout_seconds)

    async def embed(self, texts: list[str], model: str, timeout_seconds: float) -> list[list[float]]:
        """Un vecteur par texte, dans le même ordre (AI-SEARCH-01)."""
        def read(body: dict) -> list[list[float]]:
            vectors = [item["embedding"] for item in sorted(body["data"], key=lambda item: item["index"])]
            if len(vectors) != len(texts):
                raise ValueError("vecteurs manquants")
            return vectors

        payload = {"model": model, "input": texts, "provider": {"data_collection": "deny"}}
        return await self._call("embeddings", payload, timeout_seconds, read)

    async def _chat(self, payload: dict, timeout_seconds: float | None) -> dict:
        def read(body: dict) -> dict:
            message = body["choices"][0]["message"]
            if not isinstance(message, dict):
                raise ValueError("message absent")
            return message

        return await self._call("chat/completions", payload, timeout_seconds, read)

    async def _call(self, path: str, payload: dict, timeout_seconds: float | None, read: Callable[[dict], R]) -> R:
        if not self.api_key:
            raise LLMNotConfiguredError("Service LLM non configuré : définir OPENROUTER_API_KEY.")
        usage: dict | None = None
        headers = {"Authorization": f"Bearer {self.api_key}", "X-Title": "SmartRecruit AI Service"}
        try:
            with LLM_CALLS_IN_PROGRESS.track_inprogress():
                async with httpx.AsyncClient(transport=self.transport, timeout=timeout_seconds or self.timeout_seconds) as client:
                    response = await client.post(f"{self.base_url}/{path}", json=payload, headers=headers)
                    response.raise_for_status()
                    body = response.json()
                    # Une réponse inexploitable a quand même été facturée.
                    usage = body.get("usage") or {}
                    return read(body)
        except httpx.TimeoutException as exc:
            raise LLMError("Le LLM n'a pas répondu dans le délai imparti.") from exc
        except httpx.HTTPStatusError as exc:
            raise LLMError(f"OpenRouter a répondu {exc.response.status_code}.") from exc
        except (httpx.HTTPError, AttributeError, KeyError, IndexError, TypeError, ValueError) as exc:
            raise LLMError("Réponse OpenRouter inexploitable.") from exc
        finally:
            if self.on_call:
                await asyncio.to_thread(self.on_call, payload["model"], usage)


def parse_llm_json(content: str | None, schema: type[T]) -> T:
    """Contenu texte du LLM -> instance validée de `schema`, sinon `LLMError`."""
    if not isinstance(content, str):
        raise LLMError("Réponse du LLM vide.")
    try:
        data = json.loads(_FENCE.sub("", content.strip()))
    except json.JSONDecodeError as exc:
        raise LLMError("La réponse du LLM n'est pas un JSON valide.") from exc
    try:
        return schema.model_validate(data)
    except ValidationError as exc:
        raise LLMError(
            f"Réponse du LLM non conforme au schéma ({exc.error_count()} erreur(s))."
        ) from exc


def get_llm_client() -> OpenRouterClient:
    """Dépendance FastAPI (surchargée dans les tests)."""
    return OpenRouterClient(
        api_key=settings.openrouter_api_key,
        model=settings.openrouter_model,
        base_url=settings.openrouter_base_url,
        timeout_seconds=settings.llm_timeout_seconds,
        on_call=record_call,
    )
