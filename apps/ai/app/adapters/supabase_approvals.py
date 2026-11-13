"""Persist HITL approvals into panfilo_approvals via Supabase REST (service role)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from app.core.http_client import http_session


class SupabaseApprovalAdapter:
    def __init__(self, *, base_url: str, service_role_key: str) -> None:
        self._base = base_url.rstrip("/")
        self._key = service_role_key

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    async def request_approval(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID,
        tool_name: str,
        summary: str,
        payload_redacted: dict[str, Any],
    ) -> UUID:
        if not self._base or not self._key:
            raise RuntimeError("Supabase approval adapter is not configured")

        body = {
            "tenant_id": str(tenant_id),
            "case_id": str(case_id),
            "tool_name": tool_name,
            "summary": summary[:500],
            "payload_redacted": payload_redacted,
            "status": "pending",
        }
        async with http_session() as client:
            res = await client.post(
                f"{self._base}/rest/v1/panfilo_approvals",
                headers=self._headers(),
                json=body,
            )
            res.raise_for_status()
            rows = res.json()
            if not rows:
                raise RuntimeError("approval insert returned no row")
            return UUID(str(rows[0]["id"]))


class InMemoryApprovalAdapter:
    """Dev fallback when SUPABASE_SERVICE_ROLE_KEY is unset."""

    def __init__(self) -> None:
        self.pending: dict[str, dict[str, Any]] = {}

    async def request_approval(self, **kwargs: Any) -> UUID:
        from uuid import uuid4

        approval_id = uuid4()
        self.pending[str(approval_id)] = dict(kwargs)
        return approval_id
