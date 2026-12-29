"""Reminder stores — Fase 2, item 3.

- ``InMemoryReminderStore``: dev/tests. Data lives in the process and is
  lost on restart — that is explicit, not a bug.
- ``SupabaseReminderStore``: skeleton over the Supabase REST API for the
  tables in ``supabase/pending/20261228120000_...sql``. It raises
  ``StoreNotConfigured`` until ``SUPABASE_URL`` +
  ``SUPABASE_SERVICE_ROLE_KEY`` are set AND the migration is applied
  (January). No live Supabase is touched by this PR.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Protocol

import httpx

from .models import Reminder, ReminderCreate, ReminderStatus, ScheduledTask


class StoreNotConfigured(RuntimeError):
    pass


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


class ReminderStore(Protocol):
    async def create_reminder(self, data: ReminderCreate) -> Reminder: ...
    async def list_reminders(self, *, tenant_id: str, user_id: str | None = None) -> list[Reminder]: ...
    async def due_reminders(self, *, now_iso: str, limit: int = 100) -> list[Reminder]: ...
    async def mark_sent(self, reminder_id: str) -> None: ...
    async def mark_failed(self, reminder_id: str, reason: str) -> None: ...
    async def cancel_reminder(self, reminder_id: str) -> Reminder | None: ...


class InMemoryReminderStore:
    def __init__(self) -> None:
        self._reminders: dict[str, Reminder] = {}
        self._tasks: dict[str, ScheduledTask] = {}

    async def create_reminder(self, data: ReminderCreate) -> Reminder:
        reminder = Reminder(**data.model_dump(), id=uuid.uuid4().hex, created_at=_utcnow())
        self._reminders[reminder.id] = reminder
        return reminder

    async def list_reminders(self, *, tenant_id, user_id=None) -> list[Reminder]:
        out = [r for r in self._reminders.values() if r.tenant_id == tenant_id]
        if user_id:
            out = [r for r in out if r.user_id == user_id]
        return sorted(out, key=lambda r: r.due_at)

    async def due_reminders(self, *, now_iso, limit=100) -> list[Reminder]:
        due = [
            r for r in self._reminders.values()
            if r.status is ReminderStatus.PENDING and r.due_at <= now_iso
        ]
        return sorted(due, key=lambda r: r.due_at)[:limit]

    async def mark_sent(self, reminder_id: str) -> None:
        if reminder_id in self._reminders:
            self._reminders[reminder_id].status = ReminderStatus.SENT

    async def mark_failed(self, reminder_id: str, reason: str) -> None:
        if reminder_id in self._reminders:
            self._reminders[reminder_id].status = ReminderStatus.FAILED

    async def cancel_reminder(self, reminder_id: str) -> Reminder | None:
        reminder = self._reminders.get(reminder_id)
        if reminder is None:
            return None
        reminder.status = ReminderStatus.CANCELLED
        return reminder


class SupabaseReminderStore:
    """REST-backed store. January: apply the pending migration, then wire
    the service-role key via secret manager (never in code)."""

    def __init__(self, *, base_url: str, service_role_key: str):
        self.base_url = base_url.rstrip("/")
        self.service_role_key = service_role_key

    @classmethod
    def from_env(cls) -> "SupabaseReminderStore":
        base_url = os.environ.get("SUPABASE_URL", "")
        key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        if not base_url or not key:
            raise StoreNotConfigured(
                "Supabase reminder store needs SUPABASE_URL and "
                "SUPABASE_SERVICE_ROLE_KEY (January)"
            )
        return cls(base_url=base_url, service_role_key=key)

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self.service_role_key,
            "Authorization": f"Bearer {self.service_role_key}",
            "Content-Type": "application/json",
        }

    async def create_reminder(self, data: ReminderCreate) -> Reminder:
        payload = {**data.model_dump(), "status": ReminderStatus.PENDING.value}
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                f"{self.base_url}/rest/v1/panfilo_reminders",
                json=payload, headers=self._headers(),
            )
        if resp.status_code not in (200, 201):
            raise RuntimeError(f"Supabase insert failed: HTTP {resp.status_code}")
        return Reminder.model_validate(resp.json()[0])

    async def list_reminders(self, *, tenant_id, user_id=None):
        raise NotImplementedError("Supabase list: wire in January with RLS-safe RPC")

    async def due_reminders(self, *, now_iso, limit=100):
        raise NotImplementedError("Supabase due query: wire in January with RLS-safe RPC")

    async def mark_sent(self, reminder_id: str) -> None:
        raise NotImplementedError("Supabase mark_sent: wire in January")

    async def mark_failed(self, reminder_id: str, reason: str) -> None:
        raise NotImplementedError("Supabase mark_failed: wire in January")

    async def cancel_reminder(self, reminder_id: str):
        raise NotImplementedError("Supabase cancel: wire in January")


def get_store() -> ReminderStore:
    """``PANFILO_REMINDERS_BACKEND=supabase`` selects the DB store; default
    is in-memory (dev/tests)."""
    if os.environ.get("PANFILO_REMINDERS_BACKEND", "memory").lower() == "supabase":
        return SupabaseReminderStore.from_env()
    return InMemoryReminderStore()
