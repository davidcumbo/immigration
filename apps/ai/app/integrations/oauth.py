"""OAuth plumbing for external integrations — Fase 2, item 4.

NO credentials live here. This module only defines:
- the Google scopes each integration needs (January: Davi creates the
  OAuth client in Google Cloud and approves the scopes);
- the token-storage interface (tokens are stored encrypted, server-side,
  never in the repo and never in browser localStorage);
- the "not connected" error every connector raises until the user
  connects their account.

Flow (January, per connector): user connects Google account in
immitrip.com settings -> OAuth consent (scopes below) -> tokens stored
via this interface -> connectors use the stored access token, refreshing
it with the refresh token when it expires.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

# Gmail — read + send. ``gmail.modify`` covers send + label/archive;
# ``gmail.readonly`` alone cannot send, so both are requested together.
GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
]

# Google Calendar — read free/busy + create/edit events.
CALENDAR_SCOPES = [
    "https://www.googleapis.com/auth/calendar",
    "https://www.googleapis.com/auth/calendar.events",
]

GOOGLE_OAUTH_SCOPES = sorted(set(GMAIL_SCOPES + CALENDAR_SCOPES))


@dataclass
class OAuthTokens:
    access_token: str
    refresh_token: str | None
    expires_at: str  # ISO 8601 UTC
    scopes: list[str]


class IntegrationNotConnected(RuntimeError):
    """The user has not connected this integration yet."""


class TokenStore(Protocol):
    """Server-side token storage. Implement with Supabase (encrypted) in
    January; the in-memory version below is dev-only."""

    async def get_tokens(self, *, user_id: str, provider: str) -> OAuthTokens | None: ...
    async def save_tokens(self, *, user_id: str, provider: str, tokens: OAuthTokens) -> None: ...
    async def revoke(self, *, user_id: str, provider: str) -> None: ...


class InMemoryTokenStore:
    def __init__(self) -> None:
        self._tokens: dict[tuple[str, str], OAuthTokens] = {}

    async def get_tokens(self, *, user_id, provider):
        return self._tokens.get((user_id, provider))

    async def save_tokens(self, *, user_id, provider, tokens):
        self._tokens[(user_id, provider)] = tokens

    async def revoke(self, *, user_id, provider):
        self._tokens.pop((user_id, provider), None)


def google_oauth_config_from_env() -> dict[str, str]:
    """OAuth client config — names only. Values come from the environment
    (``GOOGLE_OAUTH_CLIENT_ID`` / ``GOOGLE_OAUTH_CLIENT_SECRET`` /
    ``GOOGLE_OAUTH_REDIRECT_URI``), set via secret manager in January.
    Davi must create the OAuth client in Google Cloud first."""
    import os

    return {
        "client_id": os.environ.get("GOOGLE_OAUTH_CLIENT_ID", ""),
        "client_secret": os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET", ""),
        "redirect_uri": os.environ.get("GOOGLE_OAUTH_REDIRECT_URI", ""),
        "scopes": " ".join(GOOGLE_OAUTH_SCOPES),
    }
