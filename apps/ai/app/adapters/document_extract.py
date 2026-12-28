"""Assisted document validation — metadata + PDF text layer + real OCR.

Fetches bytes through the immigration-ai Worker R2 proxy when configured.
Never trusts client MIME alone; never claims OCR completeness without a provider.

Fase 1: an OCR provider (Azure Document Intelligence, see
``app.adapters.azure_ocr``) is tried for images and for PDFs without a text
layer, with pypdf kept as the cheap first path for PDFs that have one. A
successful OCR read returns the text and fields with ``requires_human_review``
False (except passports, which always stay human-checked); a failed provider
keeps the old fail-closed escalation.
"""

from __future__ import annotations

import io
import re
from typing import Any
from uuid import UUID

from app.core.http_client import http_session

from app.schemas.agent import ConfidenceLevel, DocumentExtractionResult, NonConformity

_PASSPORT_HINT = re.compile(r"\bP[<A-Z0-9]{20,}\b|\bpassport\b|\bpassaporte\b", re.I)
_DATE_HINT = re.compile(r"\b(?:20\d{2}|19\d{2})[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.](?:20\d{2}|19\d{2})\b")
_PDF_MAGIC = b"%PDF"


class AssistedDocumentExtractAdapter:
    """Fail-closed assisted extract; escalates when bytes or OCR are unavailable."""

    def __init__(
        self,
        *,
        supabase_url: str,
        service_role_key: str,
        document_bytes_base_url: str = "",
        shared_secret: str = "",
        ocr_provider: Any | None = None,
    ) -> None:
        self._base = supabase_url.rstrip("/")
        self._key = service_role_key
        self._bytes_base = document_bytes_base_url.rstrip("/")
        self._secret = shared_secret
        # Provider with .configured and async .analyze(bytes, mime) -> dict | None.
        self._ocr = ocr_provider

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    async def extract(
        self,
        *,
        document_id: UUID,
        r2_key: str,
        tenant_id: UUID | None = None,
        case_id: UUID | None = None,
    ) -> DocumentExtractionResult:
        non_conformities: list[NonConformity] = []
        fields: dict[str, Any] = {"r2_key_present": bool(r2_key)}
        doc_type: str | None = None
        mime: str | None = None
        ocr_adapter = "assisted_metadata_pdf"

        if tenant_id is None or case_id is None:
            non_conformities.append(
                NonConformity(
                    code="document_scope_missing",
                    field=None,
                    detail="Extract requires the case tenant. The client key was not read.",
                    severity="error",
                )
            )
            return self._result(
                document_id,
                None,
                fields,
                ConfidenceLevel.UNKNOWN,
                non_conformities,
                requires_human_review=True,
                ocr_adapter=ocr_adapter,
            )

        row = await self._load_document(document_id, tenant_id, case_id)
        if row is None:
            non_conformities.append(
                NonConformity(
                    code="document_row_missing",
                    field=None,
                    detail="Document row not found for assisted validation.",
                    severity="error",
                )
            )
            return self._result(
                document_id,
                None,
                fields,
                ConfidenceLevel.UNKNOWN,
                non_conformities,
                requires_human_review=True,
                ocr_adapter=ocr_adapter,
            )

        doc_type = (row.get("document_type") or None) and str(row.get("document_type"))
        mime = (row.get("mime_measured") or None) and str(row.get("mime_measured"))
        fields["document_type"] = doc_type
        fields["mime_measured"] = mime
        fields["sha256_present"] = bool(row.get("sha256"))
        fields["status"] = row.get("status")
        stored_key = str(row.get("r2_key") or "").strip()
        if r2_key and stored_key and r2_key != stored_key:
            non_conformities.append(
                NonConformity(
                    code="r2_key_mismatch",
                    field="r2_key",
                    detail="A client object key was ignored. The stored case file is the one read.",
                    severity="warning",
                )
            )
        object_key = stored_key

        if not row.get("sha256"):
            non_conformities.append(
                NonConformity(
                    code="sha256_missing",
                    field="sha256",
                    detail="Stored object lacks SHA-256; refuse to treat bytes as verified.",
                    severity="error",
                )
            )
        if not doc_type:
            non_conformities.append(
                NonConformity(
                    code="document_type_unspecified",
                    field="document_type",
                    detail="Document type not set; consultant must classify before relying on extract.",
                    severity="warning",
                )
            )
        if not mime:
            non_conformities.append(
                NonConformity(
                    code="mime_unmeasured",
                    field="mime_measured",
                    detail="Server-measured MIME missing; do not trust the upload label alone.",
                    severity="warning",
                )
            )

        text_layer = ""
        bytes_fetched = False
        ocr_used = False
        if object_key and self._bytes_base:
            blob = await self._fetch_bytes(object_key)
            if blob is not None:
                bytes_fetched = True
                fields["bytes_fetched"] = True
                fields["byte_length"] = len(blob)
                is_pdf = blob.startswith(_PDF_MAGIC) or (mime or "").startswith("application/pdf")
                if is_pdf:
                    text_layer = self._pdf_text(blob)
                    fields["pdf_text_chars"] = len(text_layer)
                    if not text_layer.strip():
                        # Scanned PDF: try the OCR provider before escalating.
                        ocr_text = await self._try_ocr(blob, mime or "application/pdf")
                        if ocr_text:
                            text_layer = ocr_text
                            ocr_used = True
                            ocr_adapter = "azure_document_intelligence"
                            fields["ocr_text_chars"] = len(text_layer)
                        else:
                            non_conformities.append(
                                NonConformity(
                                    code="pdf_text_layer_empty",
                                    field=None,
                                    detail="PDF has no extractable text layer; human review / OCR provider required.",
                                    severity="warning",
                                )
                            )
                elif (mime or "").startswith("image/"):
                    ocr_text = await self._try_ocr(blob, mime or "image/jpeg")
                    if ocr_text:
                        text_layer = ocr_text
                        ocr_used = True
                        ocr_adapter = "azure_document_intelligence"
                        fields["ocr_text_chars"] = len(text_layer)
                    else:
                        non_conformities.append(
                            NonConformity(
                                code="image_ocr_provider_required",
                                field=None,
                                detail="Image bytes available but no OCR provider configured; escalate for human review.",
                                severity="warning",
                            )
                        )
                else:
                    non_conformities.append(
                        NonConformity(
                            code="unsupported_media_for_assisted_extract",
                            field="mime_measured",
                            detail="Assisted extract supports PDF text layer and image escalation only.",
                            severity="warning",
                        )
                    )
            else:
                non_conformities.append(
                    NonConformity(
                        code="document_bytes_unavailable",
                        field="r2_key",
                        detail="Could not fetch stored bytes via the edge proxy; metadata-only review.",
                        severity="warning",
                    )
                )
        else:
            non_conformities.append(
                NonConformity(
                    code="document_bytes_proxy_unconfigured",
                    field=None,
                    detail="DOCUMENT_BYTES_BASE_URL unset; assisted validation used metadata only.",
                    severity="warning",
                )
            )

        if text_layer:
            fields.update(self._heuristic_fields(doc_type, text_layer))
            if doc_type and "passport" in doc_type.lower():
                if not fields.get("passport_mrz_hint"):
                    non_conformities.append(
                        NonConformity(
                            code="passport_mrz_not_detected",
                            field="mrz",
                            detail="No MRZ-like passport pattern in the PDF text layer.",
                            severity="warning",
                        )
                    )
                if not fields.get("date_hint_count"):
                    non_conformities.append(
                        NonConformity(
                            code="passport_dates_not_detected",
                            field="dates",
                            detail="No date patterns found in the PDF text layer.",
                            severity="warning",
                        )
                    )

        # Human review stays mandatory for passports and whenever anything is
        # wrong; a successful OCR read clears it for ordinary documents.
        is_passport = bool(doc_type and "passport" in doc_type.lower())
        has_error = any(n.severity == "error" for n in non_conformities)
        requires_human = True
        confidence = (
            ConfidenceLevel.LOW
            if bytes_fetched and text_layer.strip()
            else ConfidenceLevel.UNKNOWN
        )
        if ocr_used and not has_error and not is_passport:
            requires_human = False
            confidence = ConfidenceLevel.MEDIUM
        if has_error:
            confidence = ConfidenceLevel.UNKNOWN

        result = self._result(
            document_id,
            doc_type,
            fields,
            confidence,
            non_conformities,
            requires_human_review=requires_human,
            ocr_adapter=ocr_adapter,
        )
        await self._persist_extraction(document_id, tenant_id, case_id, result)
        return result

    async def _try_ocr(self, blob: bytes, mime: str) -> str:
        """OCR bytes via the configured provider. Empty string on any failure."""
        provider = self._ocr
        if provider is None or not getattr(provider, "configured", False):
            return ""
        try:
            outcome = await provider.analyze(blob, mime)
        except Exception:
            return ""
        if not isinstance(outcome, dict):
            return ""
        text = outcome.get("text") or ""
        return text if isinstance(text, str) else ""

    async def _load_document(self, document_id: UUID, tenant_id: UUID, case_id: UUID) -> dict[str, Any] | None:
        if not self._base or not self._key:
            return None
        async with http_session() as client:
            res = await client.get(
                f"{self._base}/rest/v1/panfilo_documents",
                headers=self._headers(),
                params={
                    "select": "id,tenant_id,case_id,document_type,mime_measured,sha256,status,r2_key,r2_bucket",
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

    async def _fetch_bytes(self, r2_key: str) -> bytes | None:
        if not self._bytes_base:
            return None
        headers: dict[str, str] = {}
        if self._secret:
            headers["Authorization"] = f"Bearer {self._secret}"
        async with http_session() as client:
            res = await client.get(
                f"{self._bytes_base}/v1/internal/document-bytes",
                headers=headers,
                params={"key": r2_key},
                timeout=60.0,
            )
            if res.status_code >= 400:
                return None
            return res.content

    async def _persist_extraction(
        self,
        document_id: UUID,
        tenant_id: UUID,
        case_id: UUID,
        result: DocumentExtractionResult,
    ) -> None:
        if not self._base or not self._key:
            return
        payload = {
            "extraction": result.model_dump(mode="json"),
            "confidence": result.confidence.value,
            "status": "needs_review" if result.requires_human_review else "extracted",
        }
        async with http_session() as client:
            await client.patch(
                f"{self._base}/rest/v1/panfilo_documents",
                headers=self._headers(),
                params={
                    "id": f"eq.{document_id}",
                    "tenant_id": f"eq.{tenant_id}",
                    "case_id": f"eq.{case_id}",
                },
                json=payload,
            )

    @staticmethod
    def _pdf_text(blob: bytes) -> str:
        try:
            from pypdf import PdfReader  # type: ignore
        except ImportError:
            return ""
        try:
            reader = PdfReader(io.BytesIO(blob))
            parts: list[str] = []
            for page in reader.pages[:20]:
                parts.append(page.extract_text() or "")
            return "\n".join(parts).strip()
        except Exception:
            return ""

    @staticmethod
    def _heuristic_fields(doc_type: str | None, text: str) -> dict[str, Any]:
        out: dict[str, Any] = {}
        if _PASSPORT_HINT.search(text) or (doc_type and "passport" in doc_type.lower()):
            out["passport_mrz_hint"] = bool(_PASSPORT_HINT.search(text))
        dates = _DATE_HINT.findall(text)
        out["date_hint_count"] = len(dates)
        out["text_preview_chars"] = min(len(text), 500)
        return out

    @staticmethod
    def _result(
        document_id: UUID,
        document_type: str | None,
        fields: dict[str, Any],
        confidence: ConfidenceLevel,
        non_conformities: list[NonConformity],
        *,
        requires_human_review: bool,
        ocr_adapter: str = "assisted_metadata_pdf",
    ) -> DocumentExtractionResult:
        return DocumentExtractionResult(
            document_id=document_id,
            document_type=document_type,
            fields=fields,
            confidence=confidence,
            non_conformities=non_conformities,
            requires_human_review=requires_human_review,
            ocr_adapter=ocr_adapter,
        )
