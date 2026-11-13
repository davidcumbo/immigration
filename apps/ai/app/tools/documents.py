"""Document tools — extract (OCR adapter) and request_document (HITL)."""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID, uuid4

from app.schemas.agent import ConfidenceLevel, DocumentExtractionResult, NonConformity
from app.tools.base import AtomicTool, ToolContext, ToolResult, ToolRisk, parse_uuid


class OcrPort(Protocol):
    async def extract(
        self,
        *,
        document_id: UUID,
        r2_key: str,
        tenant_id: UUID | None = None,
        case_id: UUID | None = None,
    ) -> DocumentExtractionResult:
        """Measure/extract from stored bytes; never trust a client object key."""


class ApprovalPort(Protocol):
    async def request_approval(
        self,
        *,
        tenant_id: UUID,
        case_id: UUID,
        tool_name: str,
        summary: str,
        payload_redacted: dict[str, Any],
    ) -> UUID:
        """Persist pending approval; return approval_id."""


class ExtractDocumentTool(AtomicTool):
    name = "extract_document"
    risk = ToolRisk.READ
    description = "OCR + field extraction via adapter; returns structured non-conformities."

    def __init__(self, ocr: OcrPort) -> None:
        self._ocr = ocr

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        document_id_raw = arguments.get("document_id")
        r2_key = str(arguments.get("r2_key") or "").strip()
        if not document_id_raw:
            return ToolResult(ok=False, error="document_id is required")

        if ctx.case_id is None:
            return ToolResult(ok=False, error="case_id is required")
        document_id = parse_uuid(document_id_raw)
        if document_id is None:
            return ToolResult(ok=False, error="document_id is invalid")
        result = await self._ocr.extract(
            document_id=document_id,
            r2_key=r2_key,
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
        )
        return ToolResult(
            ok=True,
            data=result.model_dump(mode="json"),
            audit_summary={
                "tool": self.name,
                "document_id": str(document_id),
                "non_conformity_count": len(result.non_conformities),
                "requires_human_review": result.requires_human_review,
            },
        )


class RequestDocumentTool(AtomicTool):
    name = "request_document"
    risk = ToolRisk.EXTERNAL_COMMUNICATION
    description = (
        "Ask the client for a missing document. Queues a draft message; "
        "does not send until a human approves."
    )

    def __init__(self, approvals: ApprovalPort) -> None:
        self._approvals = approvals

    async def run(self, ctx: ToolContext, arguments: dict[str, Any]) -> ToolResult:
        if ctx.case_id is None:
            return ToolResult(ok=False, error="case_id is required")

        doc_type = str(arguments.get("document_type") or "").strip()
        reason = str(arguments.get("reason") or "").strip()
        channel = str(arguments.get("channel") or "in_app")
        if not doc_type:
            return ToolResult(ok=False, error="document_type is required")

        # Never send externally here — only request approval.
        payload_redacted = {
            "document_type": doc_type,
            "channel": channel,
            "reason_present": bool(reason),
            "draft_id": str(uuid4()),
        }
        approval_id = await self._approvals.request_approval(
            tenant_id=ctx.tenant_id,
            case_id=ctx.case_id,
            tool_name=self.name,
            summary=f"Request document: {doc_type} via {channel}",
            payload_redacted=payload_redacted,
        )
        return ToolResult(
            ok=True,
            requires_approval=True,
            approval_id=approval_id,
            data={
                "status": "awaiting_human_approval",
                "approval_id": str(approval_id),
                "document_type": doc_type,
            },
            audit_summary={
                "tool": self.name,
                "approval_id": str(approval_id),
                "document_type": doc_type,
            },
        )


class StubOcrAdapter:
    """Fail-closed stub until Azure/Google adapter is configured."""

    async def extract(
        self,
        *,
        document_id: UUID,
        r2_key: str,
        tenant_id: UUID | None = None,
        case_id: UUID | None = None,
    ) -> DocumentExtractionResult:
        return DocumentExtractionResult(
            document_id=document_id,
            document_type=None,
            fields={},
            confidence=ConfidenceLevel.UNKNOWN,
            non_conformities=[
                NonConformity(
                    code="ocr_adapter_unconfigured",
                    field=None,
                    detail="OCR adapter not configured; escalate to human review.",
                    severity="error",
                )
            ],
            requires_human_review=True,
            ocr_adapter="stub",
        )
