"""Call the edge to run one member-scoped READ tool during an open case turn.

The JWT never leaves the CaseSession Durable Object. This adapter only sends the
shared secret, the case ids and the tool name. A missing URL refuses without inventing.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from app.core.http_client import http_session


class EdgeMemberToolsAdapter:
    def __init__(self, *, tools_url: str, shared_secret: str) -> None:
        self._url = tools_url.rstrip("/")
        self._secret = shared_secret

    @property
    def configured(self) -> bool:
        return bool(self._url and self._secret)

    async def run(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID,
        user_id: UUID,
        name: str,
        arguments: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not self.configured:
            return {"ok": False, "error": "edge_tools_unconfigured"}
        async with http_session() as client:
            response = await client.post(
                self._url,
                headers={
                    "Authorization": f"Bearer {self._secret}",
                    "Content-Type": "application/json",
                },
                json={
                    "tenant_id": str(tenant_id),
                    "case_id": str(case_id),
                    "user_id": str(user_id),
                    "name": name,
                    "arguments": arguments or {},
                },
                timeout=20.0,
            )
            if response.status_code >= 400:
                return {"ok": False, "error": f"edge_tools_{response.status_code}"}
            data = response.json()
            return data if isinstance(data, dict) else {"ok": False, "error": "edge_tools_invalid"}
