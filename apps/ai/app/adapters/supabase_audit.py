"""Persist panfilo_ai_runs + panfilo_audit_logs via Supabase REST (service role)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

import httpx


class SupabaseAuditAdapter:
    def __init__(self, *, base_url: str, service_role_key: str) -> None:
        self._base = base_url.rstrip("/")
        self._key = service_role_key

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "Prefer": "return=minimal",
        }

    async def record_run(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID | None,
        user_id: UUID | None,
        thread_id: str,
        agent_name: str,
        status: str,
        latency_ms: int | None,
        schema_validation_ok: bool | None,
        requires_human_review: bool,
        model_name: str | None = None,
        prompt_version: str | None = "intake-v1",
    ) -> None:
        if not self._base or not self._key:
            return
        body = {
            "tenant_id": str(tenant_id),
            "case_id": str(case_id) if case_id else None,
            "user_id": str(user_id) if user_id else None,
            "thread_id": thread_id[:500],
            "agent_name": agent_name,
            "model_name": model_name,
            "prompt_version": prompt_version,
            "latency_ms": latency_ms,
            "status": status[:80],
            "schema_validation_ok": schema_validation_ok,
            "requires_human_review": requires_human_review,
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(
                f"{self._base}/rest/v1/panfilo_ai_runs",
                headers=self._headers(),
                json=body,
            )
            res.raise_for_status()

    async def record_audit(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID | None,
        actor_user_id: UUID | None,
        agent_name: str | None,
        tool_name: str | None,
        input_summary: dict[str, Any],
        output_summary: dict[str, Any],
        approval_id: UUID | None = None,
        result: str | None = None,
        trace_id: str | None = None,
    ) -> None:
        if not self._base or not self._key:
            return
        body = {
            "tenant_id": str(tenant_id),
            "case_id": str(case_id) if case_id else None,
            "actor_user_id": str(actor_user_id) if actor_user_id else None,
            "agent_name": agent_name,
            "tool_name": tool_name,
            "input_summary": input_summary,
            "output_summary": output_summary,
            "approval_id": str(approval_id) if approval_id else None,
            "result": result,
            "trace_id": trace_id,
        }
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(
                f"{self._base}/rest/v1/panfilo_audit_logs",
                headers=self._headers(),
                json=body,
            )
            res.raise_for_status()


class InMemoryAuditAdapter:
    """Dev fallback — keeps rows in process memory for tests."""

    def __init__(self) -> None:
        self.runs: list[dict[str, Any]] = []
        self.audits: list[dict[str, Any]] = []

    async def record_run(self, **kwargs: Any) -> None:
        self.runs.append(dict(kwargs))

    async def record_audit(self, **kwargs: Any) -> None:
        self.audits.append(dict(kwargs))
