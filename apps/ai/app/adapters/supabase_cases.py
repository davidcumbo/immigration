"""Case + deadline reads via Supabase REST (service role). Always filter tenant_id."""

from __future__ import annotations

from typing import Any
from uuid import UUID

import httpx


class SupabaseCaseAdapter:
    def __init__(self, *, base_url: str, service_role_key: str) -> None:
        self._base = base_url.rstrip("/")
        self._key = service_role_key

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
        }

    async def get_case(self, *, tenant_id: UUID, case_id: UUID) -> dict[str, Any] | None:
        if not self._base or not self._key:
            return None
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.get(
                f"{self._base}/rest/v1/panfilo_cases",
                headers=self._headers(),
                params={
                    "select": (
                        "id,tenant_id,status,case_type,destination_country,"
                        "nationality,visa_category,title,updated_at,created_at"
                    ),
                    "id": f"eq.{case_id}",
                    "tenant_id": f"eq.{tenant_id}",
                    "limit": "1",
                },
            )
            if res.status_code >= 400:
                return None
            rows = res.json() or []
            return rows[0] if rows else None

    async def list_deadlines(
        self, *, tenant_id: UUID, case_id: UUID, limit: int = 20
    ) -> list[dict[str, Any]]:
        if not self._base or not self._key:
            return []
        limit = max(1, min(int(limit), 50))
        async with httpx.AsyncClient(timeout=20.0) as client:
            checklist = await client.get(
                f"{self._base}/rest/v1/panfilo_case_checklist_items",
                headers=self._headers(),
                params={
                    "select": "id,code,label,status,due_at,sort_order",
                    "tenant_id": f"eq.{tenant_id}",
                    "case_id": f"eq.{case_id}",
                    "due_at": "not.is.null",
                    "order": "due_at.asc",
                    "limit": str(limit),
                },
            )
            tasks = await client.get(
                f"{self._base}/rest/v1/panfilo_tasks",
                headers=self._headers(),
                params={
                    "select": "id,title,status,due_at",
                    "tenant_id": f"eq.{tenant_id}",
                    "case_id": f"eq.{case_id}",
                    "due_at": "not.is.null",
                    "status": "eq.open",
                    "order": "due_at.asc",
                    "limit": str(limit),
                },
            )
            out: list[dict[str, Any]] = []
            if checklist.status_code < 400:
                for row in checklist.json() or []:
                    out.append(
                        {
                            "kind": "checklist",
                            "id": row.get("id"),
                            "code": row.get("code"),
                            "label": row.get("label"),
                            "status": row.get("status"),
                            "due_at": row.get("due_at"),
                        }
                    )
            if tasks.status_code < 400:
                for row in tasks.json() or []:
                    out.append(
                        {
                            "kind": "task",
                            "id": row.get("id"),
                            "label": row.get("title"),
                            "status": row.get("status"),
                            "due_at": row.get("due_at"),
                        }
                    )
            out.sort(key=lambda r: r.get("due_at") or "")
            return out[:limit]

    async def get_document(
        self, *, tenant_id: UUID, case_id: UUID, document_id: UUID
    ) -> dict[str, Any] | None:
        if not self._base or not self._key:
            return None
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.get(
                f"{self._base}/rest/v1/panfilo_documents",
                headers=self._headers(),
                params={
                    "select": "id,tenant_id,case_id,document_type,status,sha256",
                    "id": f"eq.{document_id}",
                    "tenant_id": f"eq.{tenant_id}",
                    "case_id": f"eq.{case_id}",
                    "limit": "1",
                },
            )
            if res.status_code >= 400:
                return None
            rows = res.json() or []
            return rows[0] if rows else None

    async def list_checklist(
        self, *, tenant_id: UUID, case_id: UUID
    ) -> list[dict[str, Any]]:
        if not self._base or not self._key:
            return []
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.get(
                f"{self._base}/rest/v1/panfilo_case_checklist_items",
                headers=self._headers(),
                params={
                    "select": "id,code,label,status,due_at",
                    "tenant_id": f"eq.{tenant_id}",
                    "case_id": f"eq.{case_id}",
                    "order": "sort_order.asc",
                    "limit": "100",
                },
            )
            if res.status_code >= 400:
                return []
            return list(res.json() or [])


class InMemoryCaseAdapter:
    """Dev/test double — never invents production deadlines."""

    def __init__(self) -> None:
        self.cases: dict[str, dict[str, Any]] = {}
        self.deadlines: dict[str, list[dict[str, Any]]] = {}
        self.documents: dict[str, dict[str, Any]] = {}
        self.checklists: dict[str, list[dict[str, Any]]] = {}

    async def get_case(self, *, tenant_id: UUID, case_id: UUID) -> dict[str, Any] | None:
        row = self.cases.get(str(case_id))
        if not row:
            return None
        if str(row.get("tenant_id")) != str(tenant_id):
            return None
        return row

    async def list_deadlines(
        self, *, tenant_id: UUID, case_id: UUID, limit: int = 20
    ) -> list[dict[str, Any]]:
        rows = self.deadlines.get(str(case_id), [])
        return [r for r in rows if str(r.get("tenant_id", tenant_id)) == str(tenant_id)][:limit]

    async def get_document(
        self, *, tenant_id: UUID, case_id: UUID, document_id: UUID
    ) -> dict[str, Any] | None:
        row = self.documents.get(str(document_id))
        if not row:
            return None
        if str(row.get("tenant_id")) != str(tenant_id) or str(row.get("case_id")) != str(case_id):
            return None
        return row

    async def list_checklist(
        self, *, tenant_id: UUID, case_id: UUID
    ) -> list[dict[str, Any]]:
        rows = self.checklists.get(str(case_id), [])
        return [r for r in rows if str(r.get("tenant_id", tenant_id)) == str(tenant_id)]
