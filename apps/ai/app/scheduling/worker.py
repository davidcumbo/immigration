"""Cron dispatch worker — Fase 2, item 3.

Run by a Cloudflare Cron Trigger (on the ``worker-panfilo`` consumer) or
by hand:

    python -m app.scheduling.worker

It loads due reminders from the configured store and dispatches each one.
Delivery today is the dev callback (log + mark sent). January wires the
real callback: enqueue a follow-up message on ``panfilo-ai-chat-realtime``
so the agent itself starts the conversation ("O teu prazo X vence amanhã…
falta o documento Y"), on the right surface (Social or Business).

Exit code 0 = run completed (even with failed deliveries — those are
counted in the output, not hidden).
"""

from __future__ import annotations

import asyncio
import json
import logging
import sys

from .scheduler import run_due_reminders
from .store import get_store

logging.basicConfig(level=logging.INFO)


async def main() -> int:
    store = get_store()
    counts = await run_due_reminders(store)
    print(json.dumps({"reminders": counts}))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
