"""Gmail connector — Fase 2, item 4 (interface only, NOT connected).

Interface: list messages, read one, send one. The implementation talks
to the Gmail API with the user's stored OAuth token (see oauth.py).
Until the user connects Google in January, every method raises
``IntegrationNotConnected`` — the agent must say so instead of
pretending it sent an email.

HITL rule (kept from the Panfilo design): sending email on the user's
behalf is an external communication — it needs an explicit approval
(``panfilo_approvals``) before the connector is ever called. This module
does not approve anything; it only sends after approval exists upstream.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from .oauth import IntegrationNotConnected, TokenStore


@dataclass
class GmailMessage:
    id: str
    thread_id: str
    subject: str
    sender: str
    snippet: str
    body_text: str = ""


@dataclass
class SendEmailInput:
    to: list[str]
    subject: str
    body_text: str
    thread_id: str | None = None


class GmailClient(Protocol):
    async def list_messages(self, *, user_id: str, query: str, max_results: int = 10) -> list[GmailMessage]: ...
    async def read_message(self, *, user_id: str, message_id: str) -> GmailMessage: ...
    async def send_email(self, *, user_id: str, email: SendEmailInput) -> str:
        """Send; returns the Gmail message id."""
        ...


class UnconnectedGmailClient:
    """Default client: raises until Google is connected (January)."""

    def __init__(self, tokens: TokenStore):
        self._tokens = tokens

    async def _require_tokens(self, user_id: str):
        tokens = await self._tokens.get_tokens(user_id=user_id, provider="google")
        if tokens is None:
            raise IntegrationNotConnected(
                "Gmail is not connected for this user. Connect Google in "
                "Settings > Integrations (January)."
            )
        return tokens

    async def list_messages(self, *, user_id, query, max_results=10):
        await self._require_tokens(user_id)
        raise NotImplementedError("Gmail API call: wire in January (list)")

    async def read_message(self, *, user_id, message_id):
        await self._require_tokens(user_id)
        raise NotImplementedError("Gmail API call: wire in January (read)")

    async def send_email(self, *, user_id, email):
        await self._require_tokens(user_id)
        raise NotImplementedError("Gmail API call: wire in January (send)")


def get_gmail_client(tokens: TokenStore | None = None) -> GmailClient:
    from .oauth import InMemoryTokenStore

    return UnconnectedGmailClient(tokens or InMemoryTokenStore())
