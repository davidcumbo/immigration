"""Artefact HTTP endpoints — Fase 2, item 1.

Mounted by ``app.fase2.register_fase2_routes`` under ``/v1/ai``:

- ``POST /v1/ai/artifacts`` — plan -> generate -> review -> deliver.
- ``GET  /v1/ai/artifacts/{artifact_id}`` — stored metadata (local backend).
- ``GET  /v1/ai/artifacts/{artifact_id}/download`` — bytes (local backend
  only; with R2 the client uses the public ``download_url`` directly).
- ``GET  /v1/ai/artifacts/templates`` — template catalogue (id, label,
  audience) so the frontend/agent can offer them without hardcoding.

Auth: the shared internal secret (``AI_RUNTIME_SHARED_SECRET``), same
fail-closed rule as the rest of the runtime. The Worker (edge) is the only
caller in production; it maps the public ``POST /api/ai/artifacts`` to this
route (January work — see docs/fase2-capacidades-muse.md).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response

from app.chat_blocks import ChatBlock
from app.core.internal_auth import require_internal_auth

from .models import ArtifactRecord, ArtifactResponse, ArtifactTemplateId
from .service import ArtifactService, utcnow_iso
from .storage import StorageNotConfigured, get_store
from .templates import TEMPLATES, TemplateDataError

router = APIRouter(prefix="/v1/ai/artifacts", tags=["artifacts"])

# In-memory metadata index. Durable metadata belongs in Supabase
# (``panfilo_documents`` / a future ``panfilo_artifacts`` table) — January.
_RECORDS: dict[str, ArtifactRecord] = {}


@router.get("/templates")
async def list_templates(
    _auth: None = Depends(require_internal_auth),
) -> dict:
    return {
        "templates": [
            {
                "id": t.value,
                "label": spec["label"],
                "audience": spec["audience"].value,
            }
            for t, spec in TEMPLATES.items()
        ]
    }


@router.post("", response_model=ArtifactResponse)
async def create_artifact(
    body: dict,
    _auth: None = Depends(require_internal_auth),
) -> ArtifactResponse:
    from .models import ArtifactRequest

    try:
        request = ArtifactRequest.model_validate(body)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    try:
        service = ArtifactService(get_store())
        result = await service.create(request)
    except TemplateDataError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except StorageNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if result.review_passed:
        _RECORDS[result.artifact_id] = ArtifactRecord(
            artifact_id=result.artifact_id,
            template=result.template,
            format=result.format,
            audience=result.audience,
            title=result.title,
            filename=result.filename,
            mime_type=result.mime_type,
            size_bytes=result.size_bytes,
            download_url=result.download_url,
            tenant_id=request.tenant_id,
            case_id=request.case_id,
            campaign_id=request.campaign_id,
            created_at=utcnow_iso(),
        )
    return result


@router.get("/{artifact_id}", response_model=ArtifactRecord)
async def get_artifact(
    artifact_id: str,
    _auth: None = Depends(require_internal_auth),
) -> ArtifactRecord:
    record = _RECORDS.get(artifact_id)
    if record is None:
        raise HTTPException(status_code=404, detail="artifact_not_found")
    return record


@router.get("/{artifact_id}/download")
async def download_artifact(
    artifact_id: str,
    _auth: None = Depends(require_internal_auth),
) -> Response:
    record = _RECORDS.get(artifact_id)
    if record is None:
        raise HTTPException(status_code=404, detail="artifact_not_found")
    data = await get_store().get(artifact_id)
    if data is None:
        # R2 backend: the client downloads from the public URL instead.
        raise HTTPException(
            status_code=302, detail="use download_url", headers={"Location": record.download_url}
        )
    return Response(content=data, media_type=record.mime_type)


@router.get("/{artifact_id}/block")
async def artifact_block(
    artifact_id: str,
    _auth: None = Depends(require_internal_auth),
) -> dict:
    """The chat block the frontend renders for this artefact (item 5)."""
    record = _RECORDS.get(artifact_id)
    if record is None:
        raise HTTPException(status_code=404, detail="artifact_not_found")
    block = ChatBlock.file(
        artifact_id=record.artifact_id,
        title=record.title,
        filename=record.filename,
        mime_type=record.mime_type,
        download_url=record.download_url,
        size_bytes=record.size_bytes,
    )
    return {"block": block.model_dump()}
