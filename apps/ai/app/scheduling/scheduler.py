"""Scheduler — Fase 2, item 3.

``run_due_reminders`` is the dispatch worker: it loads due reminders and
hands each one to a ``deliver`` callback. Delivery is deliberately NOT
implemented here: starting a conversation means enqueueing a chat event
on ``panfilo-ai-chat-realtime`` (edge queue) or notifying the frontend —
both live outside this runtime. The January worker (``worker.py``) wires
the real callback; until then the default callback only marks the
reminder ``sent`` in the store after logging it (dev behaviour, explicit).

Cron: Cloudflare Cron Triggers on the consumer Worker
(``worker-panfilo``) call this worker every minute; the worker itself is
idempotent — a reminder is only dispatched while ``pending``, and
``mark_sent`` happens before delivery is attempted twice.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Awaitable, Callable

from .models import Reminder
from .store import ReminderStore

logger = logging.getLogger("immitrip-ai.scheduling")

DeliverFn = Callable[[Reminder], Awaitable[bool]]


async def _default_deliver(reminder: Reminder) -> bool:
    logger.info(
        "reminder due (dev deliver): kind=%s surface=%s tenant=%s user=%s",
        reminder.kind.value, reminder.surface.value,
        reminder.tenant_id, reminder.user_id,
    )
    return True


async def run_due_reminders(
    store: ReminderStore,
    *,
    now_iso: str | None = None,
    limit: int = 100,
    deliver: DeliverFn | None = None,
) -> dict[str, int]:
    """Dispatch every due reminder once. Returns counts by outcome."""
    now = now_iso or datetime.now(timezone.utc).isoformat()
    deliver = deliver or _default_deliver
    due = await store.due_reminders(now_iso=now, limit=limit)
    counts = {"due": len(due), "sent": 0, "failed": 0}
    for reminder in due:
        try:
            ok = await deliver(reminder)
        except Exception:
            logger.exception("reminder delivery failed: %s", reminder.id)
            ok = False
        if ok:
            await store.mark_sent(reminder.id)
            counts["sent"] += 1
        else:
            await store.mark_failed(reminder.id, "deliver returned False")
            counts["failed"] += 1
    return counts
