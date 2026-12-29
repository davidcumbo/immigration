"""Reminders & scheduled tasks — Fase 2, item 3.

The agent today never starts a conversation (audit §4: the only cron is a
keep-warm ping). These models are the shape of proactivity:

- A ``Reminder`` fires once at ``due_at`` (deadline follow-up, missing
  document, campaign report due, lead follow-up).
- A ``ScheduledTask`` recurs (``cron`` expression) — e.g. a weekly case
  digest or a Monday campaign summary for a Business advertiser.

``surface`` says where the follow-up starts: ``social`` (immitrip.com)
or ``business`` (business.immitrip.com). ``audience`` mirrors the
artefact audience. Durable storage is the Supabase tables in
``supabase/pending/20261228120000_panfilo_reminders_scheduled_tasks.sql``
(prepared, NOT applied — January); until then the in-memory store below
is the dev/test backend and the Supabase store raises ``NotConfigured``.
"""

from __future__ import annotations

from enum import Enum

from pydantic import BaseModel, Field


class ReminderKind(str, Enum):
    DEADLINE_FOLLOW_UP = "deadline_follow_up"
    MISSING_DOCUMENT = "missing_document"
    CASE_DIGEST = "case_digest"
    CAMPAIGN_REPORT_DUE = "campaign_report_due"
    LEAD_FOLLOW_UP = "lead_follow_up"


class ReminderStatus(str, Enum):
    PENDING = "pending"
    SENT = "sent"
    CANCELLED = "cancelled"
    FAILED = "failed"


class Surface(str, Enum):
    SOCIAL = "social"
    BUSINESS = "business"


class Reminder(BaseModel):
    id: str = ""
    tenant_id: str
    user_id: str
    case_id: str | None = None
    campaign_id: str | None = None
    lead_id: str | None = None
    kind: ReminderKind
    surface: Surface = Surface.SOCIAL
    due_at: str  # ISO 8601 UTC
    message: str = Field(min_length=1, max_length=2000)
    status: ReminderStatus = ReminderStatus.PENDING
    created_at: str = ""


class ReminderCreate(BaseModel):
    tenant_id: str
    user_id: str
    case_id: str | None = None
    campaign_id: str | None = None
    lead_id: str | None = None
    kind: ReminderKind
    surface: Surface = Surface.SOCIAL
    due_at: str
    message: str = Field(min_length=1, max_length=2000)


class ScheduledTask(BaseModel):
    id: str = ""
    tenant_id: str
    user_id: str
    kind: ReminderKind
    surface: Surface = Surface.SOCIAL
    cron: str = Field(min_length=1, max_length=100)  # 5-field cron, UTC
    message_template: str = Field(min_length=1, max_length=2000)
    active: bool = True
    last_run_at: str | None = None
    created_at: str = ""
