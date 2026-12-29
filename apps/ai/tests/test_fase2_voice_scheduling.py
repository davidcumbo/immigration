"""Fase 2 tests: voice skeleton, scheduling, integrations, chat blocks.

Run: cd apps/ai && python -m pytest tests/test_fase2_voice_scheduling.py tests/test_fase2_chat_blocks.py -q
No providers, no live Supabase, no credentials anywhere.
"""

import os

os.environ.setdefault("AI_RUNTIME_SHARED_SECRET", "test-secret")

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.chat_blocks import ChatBlock, ChatBlockEnvelope
from app.core.config import get_settings
from app.fase2 import register_fase2_routes
from app.integrations import (
    CALENDAR_SCOPES,
    GMAIL_SCOPES,
    IntegrationNotConnected,
    get_calendar_client,
    get_gmail_client,
    get_handypay_client,
    handypay_status,
)
from app.integrations.billing import BillingNotConfigured, CheckoutInput
from app.integrations.oauth import InMemoryTokenStore
from app.scheduling.models import ReminderCreate, ReminderKind
from app.scheduling.scheduler import run_due_reminders
from app.scheduling.store import InMemoryReminderStore
from app.voice.providers import voice_status

get_settings.cache_clear()

AUTH = {"Authorization": "Bearer test-secret"}


def _app() -> TestClient:
    app = FastAPI()
    register_fase2_routes(app)
    return TestClient(app)


# -------------------------------------------------------------------- voice

def test_voice_status_reports_no_provider() -> None:
    status = voice_status()
    assert status["stt_configured"] is False
    assert status["tts_configured"] is False


def test_voice_endpoints_fail_closed_without_provider() -> None:
    client = _app()
    resp = client.get("/v1/ai/voice/status", headers=AUTH)
    assert resp.status_code == 200
    assert resp.json()["stt_provider"] == "none"
    up = client.post(
        "/v1/ai/voice/transcribe", headers=AUTH,
        files={"file": ("clip.webm", b"fake-audio", "audio/webm")},
    )
    assert up.status_code == 503
    assert up.json()["detail"] == "voice_provider_not_configured"
    syn = client.post("/v1/ai/voice/synthesize", headers=AUTH,
                      json={"text": "Olá", "language": "pt"})
    assert syn.status_code == 503


def test_voice_transcribe_rejects_empty_audio() -> None:
    client = _app()
    resp = client.post(
        "/v1/ai/voice/transcribe", headers=AUTH,
        files={"file": ("clip.webm", b"", "audio/webm")},
    )
    assert resp.status_code == 400


# --------------------------------------------------------------- scheduling

def test_scheduler_dispatches_only_due_reminders() -> None:
    import asyncio

    async def run():
        store = InMemoryReminderStore()
        due = await store.create_reminder(ReminderCreate(
            tenant_id="t1", user_id="u1", kind=ReminderKind.MISSING_DOCUMENT,
            due_at="2026-12-01T00:00:00+00:00", message="Falta o passaporte.",
        ))
        future = await store.create_reminder(ReminderCreate(
            tenant_id="t1", user_id="u1", kind=ReminderKind.DEADLINE_FOLLOW_UP,
            due_at="2027-06-01T00:00:00+00:00", message="Prazo em junho.",
        ))
        delivered: list[str] = []

        async def deliver(reminder):
            delivered.append(reminder.id)
            return True

        counts = await run_due_reminders(
            store, now_iso="2026-12-28T00:00:00+00:00", deliver=deliver)
        return counts, delivered, due, future, store

    counts, delivered, due, future, store = asyncio.run(run())
    assert counts == {"due": 1, "sent": 1, "failed": 0}
    assert delivered == [due.id]
    assert future.id not in delivered


def test_scheduler_marks_failed_delivery() -> None:
    import asyncio

    async def run():
        store = InMemoryReminderStore()
        await store.create_reminder(ReminderCreate(
            tenant_id="t1", user_id="u1", kind=ReminderKind.LEAD_FOLLOW_UP,
            surface="business", due_at="2026-12-01T00:00:00+00:00",
            message="Follow-up do lead.",
        ))

        async def deliver(_reminder):
            return False

        return await run_due_reminders(
            store, now_iso="2026-12-28T00:00:00+00:00", deliver=deliver)

    assert asyncio.run(run()) == {"due": 1, "sent": 0, "failed": 1}


def test_reminder_endpoints_create_list_cancel() -> None:
    client = _app()
    created = client.post("/v1/ai/reminders", headers=AUTH, json={
        "tenant_id": "t1", "user_id": "u1",
        "kind": "campaign_report_due", "surface": "business",
        "due_at": "2026-12-29T09:00:00+00:00",
        "message": "Relatório da campanha Verão USA vence hoje.",
        "campaign_id": "camp-1",
    })
    assert created.status_code == 200, created.text
    reminder_id = created.json()["id"]
    listed = client.get("/v1/ai/reminders?tenant_id=t1", headers=AUTH)
    assert any(r["id"] == reminder_id for r in listed.json())
    cancelled = client.post(f"/v1/ai/reminders/{reminder_id}/cancel", headers=AUTH)
    assert cancelled.json()["status"] == "cancelled"
    assert client.post("/v1/ai/reminders/nope/cancel", headers=AUTH).status_code == 404


# ------------------------------------------------------------- integrations

def test_gmail_raises_not_connected_without_google() -> None:
    import asyncio

    async def run():
        client = get_gmail_client(InMemoryTokenStore())
        with pytest.raises(IntegrationNotConnected):
            await client.list_messages(user_id="u1", query="visto")

    asyncio.run(run())


def test_calendar_raises_not_connected_without_google() -> None:
    import asyncio

    async def run():
        client = get_calendar_client(InMemoryTokenStore())
        with pytest.raises(IntegrationNotConnected):
            await client.create_event(user_id="u1", event=None)  # type: ignore[arg-type]

    asyncio.run(run())


def test_google_scopes_cover_send_and_calendar_write() -> None:
    assert "https://www.googleapis.com/auth/gmail.send" in GMAIL_SCOPES
    assert "https://www.googleapis.com/auth/calendar.events" in CALENDAR_SCOPES


def test_handypay_fails_closed_without_config(monkeypatch) -> None:
    import asyncio

    monkeypatch.delenv("HANDYPAY_API_KEY", raising=False)
    monkeypatch.delenv("HANDYPAY_BASE_URL", raising=False)
    assert handypay_status()["configured"] is False

    async def run():
        client = get_handypay_client()
        with pytest.raises(BillingNotConfigured):
            await client.create_checkout(checkout=CheckoutInput(
                organization_id="org-1", amount_cents=5000, currency="EUR",
                description="Campanha", purpose="sponsored_campaign"))
        with pytest.raises(BillingNotConfigured):
            await client.get_payment_status(checkout_id="cs_test")

    asyncio.run(run())


# --------------------------------------------------------------- capabilities

def test_capabilities_endpoint_lists_business() -> None:
    client = _app()
    resp = client.get("/v1/ai/capabilities", headers=AUTH)
    assert resp.status_code == 200
    body = resp.json()
    assert "business" in body["surfaces"]
    assert "sponsored_campaign_report" in body["artifacts"]["templates"]
    assert body["billing"]["processor"] == "handypay"
