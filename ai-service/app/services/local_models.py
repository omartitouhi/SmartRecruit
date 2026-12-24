"""Clients des modèles hébergés avec la plateforme (AI-INT-03) : LFM3-VL-2B (texte et image) et la transcription.

LFM3-VL-2B est appelé une fois par réponse, sans historique : le modèle n'est pas prévu pour les longues
conversations. Son raisonnement est coupé (`enable_thinking`) pour répondre au rythme d'un entretien, et sa sortie est
contrainte par le schéma JSON puis revalidée par Pydantic.
"""

from __future__ import annotations

import array
import io
import re
import wave
from typing import TypeVar

import httpx
from pydantic import BaseModel

from app.core.config import settings
from app.core.metrics import LLM_CALLS_IN_PROGRESS
from app.services.llm_client import LLMError, parse_llm_json

T = TypeVar("T", bound=BaseModel)

SAMPLE_RATE = 16_000
MAX_AUDIO_SECONDS = 180
# Volume moyen (sur 32768) sous lequel il n'y a pas de voix : Whisper invente du texte sur un silence.
SILENCE_RMS = 60
# Phrases que Whisper produit sur un silence ou un souffle, apprises des sous-titres de son corpus.
_HALLUCINATIONS = re.compile(
    r"sous-titr\w*[^.!?]*(amara(\.org)?|radio-canada|soustitreur(\.com)?)[^.!?]*[.!?]?|merci d['’]avoir regardé[^.!?]*[.!?]?|"
    r"\[[^\]]*\]|\([^)]*(musique|silence|bruit)[^)]*\)|♪", re.I)


class VisionClient:
    def __init__(self, base_url: str | None, model: str, timeout_seconds: float,
                 transport: httpx.AsyncBaseTransport | None = None):
        self.base_url = (base_url or "").rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.transport = transport

    @property
    def configured(self) -> bool:
        return bool(self.base_url)

    async def complete_json(self, system: str, user: str, schema: type[T], jpeg_base64: str | None = None) -> T:
        content: list[dict] = [{"type": "text", "text": user}]
        if jpeg_base64:
            content.insert(0, {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{jpeg_base64}"}})
        payload = {
            "model": self.model,
            # Réglages de la fiche du modèle.
            "temperature": 0.1, "top_k": 50, "top_p": 1.0, "min_p": 0.0, "repeat_penalty": 1.1,
            "max_tokens": 700,
            "chat_template_kwargs": {"enable_thinking": False},
            "response_format": {"type": "json_schema",
                                "json_schema": {"name": schema.__name__.strip("_"), "schema": schema.model_json_schema()}},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
        }
        try:
            with LLM_CALLS_IN_PROGRESS.track_inprogress():
                async with httpx.AsyncClient(transport=self.transport, timeout=self.timeout_seconds) as client:
                    response = await client.post(f"{self.base_url}/chat/completions", json=payload)
                    response.raise_for_status()
                    text = response.json()["choices"][0]["message"]["content"]
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
            raise LLMError("Le modèle de simulation d'entretien ne répond pas.") from exc
        return parse_llm_json(text, schema)


class SpeechClient:
    def __init__(self, base_url: str | None, language: str, timeout_seconds: float,
                 transport: httpx.AsyncBaseTransport | None = None):
        self.base_url = (base_url or "").rstrip("/")
        self.language = language
        self.timeout_seconds = timeout_seconds
        self.transport = transport

    @property
    def configured(self) -> bool:
        return bool(self.base_url)

    async def transcribe(self, wav: bytes) -> str:
        try:
            async with httpx.AsyncClient(transport=self.transport, timeout=self.timeout_seconds) as client:
                response = await client.post(
                    f"{self.base_url}/inference",
                    files={"file": ("answer.wav", wav, "audio/wav")},
                    data={"response_format": "json", "language": self.language, "temperature": "0.0"},
                )
                response.raise_for_status()
                text = response.json()["text"]
        except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
            raise LLMError("La transcription ne répond pas : écrivez votre réponse.") from exc
        return re.sub(r"\s+", " ", _HALLUCINATIONS.sub(" ", str(text))).strip()


def read_wav(data: bytes) -> tuple[float, bool]:
    """(durée en secondes, y a-t-il du son) d'un WAV PCM 16 bits mono 16 kHz ; ValueError pour tout autre contenu."""
    try:
        with wave.open(io.BytesIO(data)) as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, SAMPLE_RATE):
                raise ValueError("format")
            frames = audio.readframes(audio.getnframes())
    except (wave.Error, EOFError) as exc:
        raise ValueError("format") from exc
    samples = array.array("h", frames[: len(frames) // 2 * 2])
    seconds = len(samples) / SAMPLE_RATE
    if seconds > MAX_AUDIO_SECONDS:
        raise ValueError("durée")
    # Par tranches de 0,5 s : une réponse courte au milieu d'un long silence reste une réponse.
    step = SAMPLE_RATE // 2
    loudest = 0.0
    for start in range(0, len(samples), step):
        part = samples[start:start + step:8]
        loudest = max(loudest, (sum(s * s for s in part) / len(part)) ** 0.5)
    return seconds, loudest >= SILENCE_RMS


def get_vision_client() -> VisionClient:
    """Dépendance FastAPI (surchargée dans les tests)."""
    return VisionClient(settings.vlm_base_url, settings.vlm_model, settings.vlm_timeout_seconds)


def get_speech_client() -> SpeechClient:
    """Dépendance FastAPI (surchargée dans les tests)."""
    return SpeechClient(settings.stt_base_url, settings.stt_language, settings.stt_timeout_seconds)
