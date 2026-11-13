"""validate_document — compare document status to case checklist; no invented rules."""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk, parse_uuid


class DocumentValidatePort(Protocol):
    async def get_document(
        self, *, tenant_id: UUID, case_id: UUID, document_id: UUID
    ) -> dict[str, Any] | None: ...

    async def list_checklist(
        self, *, tenant_id: UUID, case_id: UUID
    ) -> list[dict[str, Any]]: ...


class ValidateDocumentTool(AtomicTool):
    name = "validate_document"
    risk = ToolRisk.READ
    description = (
        "Check document row status against case checklist codes. "
        "Does not invent legal validity; escalates when review is needed."
    )

    def __init__(self, port: DocumentValidatePort) -> None:
        self._port = port

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        if ctx.case_id is None and not arguments.get("case_id"):
            return ToolResult(ok=False, error="case_id is required")
        case_id = parse_uuid(arguments.get("case_id") or ctx.case_id)
        if case_id is None:
            return ToolResult(ok=False, error="case_id is invalid")
        document_id_raw = arguments.get("document_id")
        if not document_id_raw:
            return ToolResult(ok=False, error="document_id is required")
        document_id = parse_uuid(document_id_raw)
        if document_id is None:
            return ToolResult(ok=False, error="document_id is invalid")

        doc = await self._port.get_document(
            tenant_id=ctx.tenant_id, case_id=case_id, document_id=document_id
        )
        if doc is None:
            return ToolResult(
                ok=True,
                data={"status": "not_found", "document_id": str(document_id)},
                audit_summary={"tool": self.name, "found": False},
            )

        checklist = await self._port.list_checklist(tenant_id=ctx.tenant_id, case_id=case_id)
        doc_type = str(doc.get("document_type") or "")
        dtype = doc_type.lower()
        matching = [
            c
            for c in checklist
            if dtype
            and (
                dtype in str(c.get("code") or "").lower()
                or dtype in str(c.get("label") or "").lower()
            )
        ]
        needs_review = doc.get("status") in {"needs_review", "processing", "uploaded"} or doc.get(
            "status"
        ) == "rejected"
        return ToolResult(
            ok=True,
            data={
                "status": "ok",
                "document": {
                    "id": doc.get("id"),
                    "document_type": doc.get("document_type"),
                    "status": doc.get("status"),
                    "sha256_present": bool(doc.get("sha256")),
                },
                "checklist_matches": matching,
                "requires_human_review": bool(needs_review),
            },
            audit_summary={
                "tool": self.name,
                "document_status": doc.get("status"),
                "match_count": len(matching),
                "requires_human_review": bool(needs_review),
            },
        )
