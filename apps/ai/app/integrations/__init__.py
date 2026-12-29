"""External integrations — Fase 2, item 4.

Gmail + Google Calendar (OAuth, not connected) and HandyPay billing
(Business, not configured). Interfaces only; no credentials, no live
calls. See docs/fase2-capacidades-muse.md for the January checklist.
"""

from .billing import HandyPayClient, get_handypay_client, handypay_status
from .calendar import GoogleCalendarClient, get_calendar_client
from .gmail import GmailClient, get_gmail_client
from .oauth import (
    CALENDAR_SCOPES,
    GMAIL_SCOPES,
    GOOGLE_OAUTH_SCOPES,
    IntegrationNotConnected,
    TokenStore,
)

__all__ = [
    "GmailClient",
    "GoogleCalendarClient",
    "HandyPayClient",
    "get_gmail_client",
    "get_calendar_client",
    "get_handypay_client",
    "handypay_status",
    "GMAIL_SCOPES",
    "CALENDAR_SCOPES",
    "GOOGLE_OAUTH_SCOPES",
    "IntegrationNotConnected",
    "TokenStore",
]
