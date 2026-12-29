"""Voice HTTP endpoints — Fase 2, item 2 (skeleton, no provider wired)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from app.core.internal_auth import require_internal_auth

from .models import VoiceProviderNotConfigured
from .providers import get_stt_provider, get_tts_provider, voice_status

router = APIRouter(prefix="/v1/ai/voice", tags=["voice"])

MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB per clip
MAX_TTS_CHARS = 5_000


class SynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    voice: str | None = None
    language: str = Field(default="pt", max_length=5)


@router.get("/status")
async def status(_auth: None = Depends(require_internal_auth)) -> dict:
    return voice_status()


@router.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
    _auth: None = Depends(require_internal_auth),
) -> dict:
    audio = await file.read()
    if not audio:
        raise HTTPException(status_code=400, detail="empty_audio")
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio_too_large")
    try:
        text = await get_stt_provider().transcribe(
            audio=audio,
            mime_type=file.content_type or "audio/webm",
            language=language,
        )
    except VoiceProviderNotConfigured as exc:
        raise HTTPException(status_code=503, detail="voice_provider_not_configured") from exc
    return {"text": text, "language": language, "bytes": len(audio)}


@router.post("/synthesize")
async def synthesize(
    body: SynthesizeRequest,
    _auth: None = Depends(require_internal_auth),
) -> Response:
    try:
        audio, mime_type = await get_tts_provider().synthesize(
            text=body.text, voice=body.voice, language=body.language
        )
    except VoiceProviderNotConfigured as exc:
        raise HTTPException(status_code=503, detail="voice_provider_not_configured") from exc
    return Response(content=audio, media_type=mime_type)
