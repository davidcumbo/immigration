"""Reminder HTTP endpoints — Fase 2, item 3.

- ``POST /v1/ai/reminders`` — create a reminder (the agent or a case
  event creates it; the user never has to remember a deadline).
- ``GET  /v1/ai/reminders?tenant_id=…`` — list pending reminders.
- ``POST /v1/ai/reminders/{id}/cancel`` — cancel.
- ``POST /v1/ai/reminders/run-due`` — dispatch due reminders now (called
  by the cron worker; in production the Cloudflare Cron Trigger calls
  ``worker.py`` instead of this endpoint).

Auth: shared internal secret, fail-closed (see app/core/internal_auth.py).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.core.internal_auth import require_internal_auth

from .models import Reminder, ReminderCreate
from .scheduler import run_due_reminders
from .store import StoreNotConfigured, get_store

router = APIRouter(prefix="/v1/ai/reminders", tags=["reminders"])

# Module-level store so reminders survive across requests in one process.
# In production the store is Supabase (January); the in-memory store is
# dev-only and its volatility is documented in store.py.
_STORE = None


def _store():
    global _STORE
    if _STORE is None:
        _STORE = get_store()
    return _STORE


@router.post("", response_model=Reminder)
async def create_reminder(
    body: ReminderCreate,
    _auth: None = Depends(require_internal_auth),
) -> Reminder:
    try:
        return await _store().create_reminder(body)
    except StoreNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("", response_model=list[Reminder])
async def list_reminders(
    tenant_id: str,
    user_id: str | None = None,
    _auth: None = Depends(require_internal_auth),
) -> list[Reminder]:
    try:
        return await _store().list_reminders(tenant_id=tenant_id, user_id=user_id)
    except StoreNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/{reminder_id}/cancel", response_model=Reminder)
async def cancel_reminder(
    reminder_id: str,
    _auth: None = Depends(require_internal_auth),
) -> Reminder:
    reminder = await _store().cancel_reminder(reminder_id)
    if reminder is None:
        raise HTTPException(status_code=404, detail="reminder_not_found")
    return reminder


@router.post("/run-due")
async def run_due(_auth: None = Depends(require_internal_auth)) -> dict:
    try:
        return await run_due_reminders(_store())
    except StoreNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
