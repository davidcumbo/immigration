"""Google Calendar connector — Fase 2, item 4 (interface only).

Same rules as Gmail: OAuth token from the store, ``IntegrationNotConnected``
until the user connects Google, and creating an event on the user's
calendar is an external action — HITL approval upstream, never silent.

The Panfilo runtime already has a ``create_calendar_event`` *draft* tool
that only queues an approval; this connector is the future executor for
approved calendar events.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from .oauth import IntegrationNotConnected, TokenStore


@dataclass
class CalendarEventInput:
    title: str
    start_iso: str  # ISO 8601 with timezone
    end_iso: str
    description: str = ""
    location: str = ""
    attendees: list[str] | None = None


@dataclass
class CalendarEvent:
    id: str
    title: str
    start_iso: str
    end_iso: str
    html_link: str = ""


class GoogleCalendarClient(Protocol):
    async def list_events(self, *, user_id: str, time_min: str, time_max: str) -> list[CalendarEvent]: ...
    async def create_event(self, *, user_id: str, event: CalendarEventInput) -> CalendarEvent: ...
    async def delete_event(self, *, user_id: str, event_id: str) -> None: ...


class UnconnectedCalendarClient:
    def __init__(self, tokens: TokenStore):
        self._tokens = tokens

    async def _require_tokens(self, user_id: str):
        tokens = await self._tokens.get_tokens(user_id=user_id, provider="google")
        if tokens is None:
            raise IntegrationNotConnected(
                "Google Calendar is not connected for this user. Connect "
                "Google in Settings > Integrations (January)."
            )
        return tokens

    async def list_events(self, *, user_id, time_min, time_max):
        await self._require_tokens(user_id)
        raise NotImplementedError("Calendar API call: wire in January (list)")

    async def create_event(self, *, user_id, event):
        await self._require_tokens(user_id)
        raise NotImplementedError("Calendar API call: wire in January (create)")

    async def delete_event(self, *, user_id, event_id):
        await self._require_tokens(user_id)
        raise NotImplementedError("Calendar API call: wire in January (delete)")


def get_calendar_client(tokens: TokenStore | None = None) -> GoogleCalendarClient:
    from .oauth import InMemoryTokenStore

    return UnconnectedCalendarClient(tokens or InMemoryTokenStore())
