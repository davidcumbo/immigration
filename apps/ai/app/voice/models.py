"""Voice — STT/TTS skeleton (Fase 2, item 2).

Design only + interfaces + HTTP endpoints. NO provider is wired and no
paid provider is called: the provider is chosen by environment
(``VOICE_STT_PROVIDER`` / ``VOICE_TTS_PROVIDER``) and, with nothing
configured, every call fails closed with ``voice_provider_not_configured``
(503). January picks the provider (see docs/fase2-capacidades-muse.md) and
implements one ``SttProvider``/``TtsProvider`` against its real API.

Contract with the frontend:
- ``POST /v1/ai/voice/transcribe`` — multipart audio in, ``{text,
  language, duration_seconds}`` out. The frontend records with
  MediaRecorder and uploads ``audio/webm`` (or wav/mp3).
- ``POST /v1/ai/voice/synthesize`` — ``{text, voice?, language?}`` in,
  audio bytes out (``audio/mpeg`` by default) + ``X-Voice-*`` headers.
  The frontend plays it with a plain ``<audio>`` element.
- The agent turn itself stays text: voice is a transport layer around it
  (transcribe -> intake -> synthesize), never a parallel agent.
"""

from __future__ import annotations

from enum import Enum


class VoiceProviderName(str, Enum):
    NONE = "none"
    # Placeholders for the January decision — names only, no credentials.
    OPENAI = "openai"
    ELEVENLABS = "elevenlabs"
    GOOGLE = "google"
    AZURE = "azure"


class VoiceProviderNotConfigured(RuntimeError):
    """No STT/TTS provider is configured (env vars empty)."""
