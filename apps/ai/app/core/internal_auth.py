"""Shared internal-auth helper for the Panfilo AI Runtime (Fase 2).

Mirrors the fail-closed rule already used by ``app.main``: when
``AI_RUNTIME_SHARED_SECRET`` is set, the caller must present it as a
``Bearer`` token; when it is *not* set, nobody is authorised (401) — the
runtime must never silently run unauthenticated, cf. auditoria
2026-12-28 §3.5 (fail-open no front-door do runtime).
"""

from __future__ import annotations

import hmac

from fastapi import Header, HTTPException

from app.core.config import get_settings


def require_internal_auth(authorization: str | None = Header(default=None)) -> None:
    """Raise 401 unless the Bearer token matches the shared secret."""
    settings = get_settings()
    secret = (settings.ai_runtime_shared_secret or "").strip()
    token = ""
    if authorization and authorization.startswith("Bearer "):
        token = authorization[len("Bearer ") :].strip()
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="unauthorized")
