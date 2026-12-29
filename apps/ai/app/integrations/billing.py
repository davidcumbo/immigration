"""HandyPay billing connector — Fase 2, item 4 (Business, interface only).

HandyPay is already the platform's payment processor (audit 2026-12-28
§5.5: Stripe was removed, never switched on in production; payments core
is ``20261106120000_payments_core.sql``; Worker secrets ``HIMMIH_PAY`` /
``HIMMIH_PAY_WEBHOOK_SECRET`` already exist). This module is the
*future* runtime-side interface for Business billing — sponsored campaign
checkout, payment status, refunds — so the Business agent can answer
"was this campaign paid?" and start a checkout WITHOUT touching money
directly.

Rules, non-negotiable:
- NO credentials here. Config is env names only (``HANDYPAY_API_KEY``,
  ``HANDYPAY_BASE_URL``, ``HANDYPAY_WEBHOOK_SECRET``) via secret manager.
- NO payment is ever executed by the agent on its own: creating a
  checkout / refund is a PAYMENT-risk tool — it needs a HITL approval
  (``panfilo_approvals``) upstream, exactly like ``request_payment`` /
  ``create_invoice`` today, which only create drafts.
- Until configured, every method raises ``BillingNotConfigured`` (503),
  never a silent success.

What the Business agent will be able to do once wired (January):
- ``create_checkout`` — start a sponsored-campaign checkout (returns the
  checkout URL for the advertiser; the advertiser pays, not the agent).
- ``get_payment_status`` — read-only status of a checkout/subscription.
- ``list_refunds`` — read-only refund history for a Business org.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from enum import Enum
from typing import Protocol


class BillingNotConfigured(RuntimeError):
    """HandyPay is not configured (env vars / keys missing)."""


class PaymentStatus(str, Enum):
    PENDING = "pending"
    PAID = "paid"
    FAILED = "failed"
    REFUNDED = "refunded"
    CANCELLED = "cancelled"
    UNKNOWN = "unknown"


@dataclass
class CheckoutInput:
    organization_id: str
    amount_cents: int
    currency: str  # ISO 4217, e.g. "EUR", "USD"
    description: str
    # What is being bought: "sponsored_campaign", "business_plan", ...
    purpose: str
    campaign_id: str | None = None
    success_url: str | None = None
    cancel_url: str | None = None


@dataclass
class Checkout:
    id: str
    status: PaymentStatus
    checkout_url: str
    amount_cents: int
    currency: str


@dataclass
class RefundRecord:
    id: str
    checkout_id: str
    amount_cents: int
    currency: str
    status: str


class HandyPayClient(Protocol):
    async def create_checkout(self, *, checkout: CheckoutInput) -> Checkout: ...
    async def get_payment_status(self, *, checkout_id: str) -> PaymentStatus: ...
    async def list_refunds(self, *, organization_id: str) -> list[RefundRecord]: ...


class UnconfiguredHandyPayClient:
    """Default client: fail closed until HandyPay is wired (January)."""

    def __init__(self, *, api_key: str = "", base_url: str = ""):
        self.api_key = api_key
        self.base_url = base_url

    def _require_config(self) -> None:
        if not self.api_key or not self.base_url:
            raise BillingNotConfigured(
                "HandyPay is not configured: set HANDYPAY_BASE_URL and "
                "HANDYPAY_API_KEY via secret manager (January). No payment "
                "can be created or read until then."
            )

    async def create_checkout(self, *, checkout):
        self._require_config()
        raise NotImplementedError("HandyPay API call: wire in January (checkout)")

    async def get_payment_status(self, *, checkout_id):
        self._require_config()
        raise NotImplementedError("HandyPay API call: wire in January (status)")

    async def list_refunds(self, *, organization_id):
        self._require_config()
        raise NotImplementedError("HandyPay API call: wire in January (refunds)")


def get_handypay_client() -> HandyPayClient:
    return UnconfiguredHandyPayClient(
        api_key=os.environ.get("HANDYPAY_API_KEY", ""),
        base_url=os.environ.get("HANDYPAY_BASE_URL", ""),
    )


def handypay_status() -> dict:
    return {
        "configured": bool(
            os.environ.get("HANDYPAY_API_KEY") and os.environ.get("HANDYPAY_BASE_URL")
        ),
        "processor": "handypay",
        "note": "Stripe was removed and never switched on in production; "
        "HandyPay is the current processor (audit 2026-12-28 §5.5).",
    }
