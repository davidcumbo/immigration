"""STT/TTS provider interfaces (Fase 2, item 2).

A provider is a small object with one method. The January implementation
for the chosen vendor lives in this module, behind the same interface, and
reads its key ONLY from the environment (``VOICE_STT_API_KEY`` /
``VOICE_TTS_API_KEY`` — set via secret manager, never committed).
"""

from __future__ import annotations

import os
from typing import Protocol

from .models import VoiceProviderName, VoiceProviderNotConfigured


class SttProvider(Protocol):
    async def transcribe(self, *, audio: bytes, mime_type: str, language: str | None) -> str:
        """Return the transcript text for raw audio bytes."""
        ...


class TtsProvider(Protocol):
    async def synthesize(self, *, text: str, voice: str | None, language: str) -> tuple[bytes, str]:
        """Return (audio bytes, mime type) for the text."""
        ...


class NullSttProvider:
    async def transcribe(self, *, audio, mime_type, language):
        raise VoiceProviderNotConfigured(
            "no STT provider configured: set VOICE_STT_PROVIDER and VOICE_STT_API_KEY"
        )


class NullTtsProvider:
    async def synthesize(self, *, text, voice, language):
        raise VoiceProviderNotConfigured(
            "no TTS provider configured: set VOICE_TTS_PROVIDER and VOICE_TTS_API_KEY"
        )


class HttpSttProvider:
    """Skeleton for a hosted STT API (OpenAI-compatible shape).

    January: point ``VOICE_STT_BASE_URL`` at the vendor and map its
    request/response here. Raises until a base URL is configured.
    """

    def __init__(self, *, base_url: str, api_key: str, model: str = ""):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model

    async def transcribe(self, *, audio, mime_type, language):
        raise VoiceProviderNotConfigured(
            "HTTP STT provider skeleton: implement the vendor call in "
            "app/voice/providers.py (HttpSttProvider.transcribe)"
        )


class HttpTtsProvider:
    """Skeleton for a hosted TTS API. Same January note as HttpSttProvider."""

    def __init__(self, *, base_url: str, api_key: str, model: str = ""):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model

    async def synthesize(self, *, text, voice, language):
        raise VoiceProviderNotConfigured(
            "HTTP TTS provider skeleton: implement the vendor call in "
            "app/voice/providers.py (HttpTtsProvider.synthesize)"
        )


def get_stt_provider() -> SttProvider:
    name = os.environ.get("VOICE_STT_PROVIDER", "none").lower()
    if name in ("", "none"):
        return NullSttProvider()
    base_url = os.environ.get("VOICE_STT_BASE_URL", "")
    api_key = os.environ.get("VOICE_STT_API_KEY", "")
    if not base_url or not api_key:
        return NullSttProvider()
    return HttpSttProvider(base_url=base_url, api_key=api_key,
                           model=os.environ.get("VOICE_STT_MODEL", ""))


def get_tts_provider() -> TtsProvider:
    name = os.environ.get("VOICE_TTS_PROVIDER", "none").lower()
    if name in ("", "none"):
        return NullTtsProvider()
    base_url = os.environ.get("VOICE_TTS_BASE_URL", "")
    api_key = os.environ.get("VOICE_TTS_API_KEY", "")
    if not base_url or not api_key:
        return NullTtsProvider()
    return HttpTtsProvider(base_url=base_url, api_key=api_key,
                           model=os.environ.get("VOICE_TTS_MODEL", ""))


def voice_status() -> dict:
    return {
        "stt_provider": os.environ.get("VOICE_STT_PROVIDER", "none"),
        "tts_provider": os.environ.get("VOICE_TTS_PROVIDER", "none"),
        "stt_configured": get_stt_provider().__class__ is HttpSttProvider,
        "tts_configured": get_tts_provider().__class__ is HttpTtsProvider,
    }
