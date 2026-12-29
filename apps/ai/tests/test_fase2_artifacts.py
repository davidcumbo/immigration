"""Fase 2 tests: artefact generation (PDF/DOCX) + HTTP endpoints.

Run: cd apps/ai && python -m pytest tests/test_fase2_artifacts.py -q
No live Supabase, no R2, no provider keys: local FS store only.
"""

import os

os.environ.setdefault("AI_RUNTIME_SHARED_SECRET", "test-secret")

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.artifacts.models import ArtifactFormat, ArtifactRequest
from app.artifacts.render import render_artifact, render_docx, render_pdf
from app.artifacts.service import ArtifactService, review_markdown
from app.artifacts.storage import LocalArtifactStore
from app.artifacts.templates import TemplateDataError, render_template
from app.artifacts.models import ArtifactTemplateId as T
from app.core.config import get_settings
from app.fase2 import register_fase2_routes

get_settings.cache_clear()

AUTH = {"Authorization": "Bearer test-secret"}


def _app() -> TestClient:
    app = FastAPI()
    register_fase2_routes(app)
    return TestClient(app)


# ---------------------------------------------------------------- templates

def test_motivation_letter_renders() -> None:
    md = render_template(T.MOTIVATION_LETTER, {
        "full_name": "Ana Silva", "destination_country": "Portugal",
        "purpose": "work", "body_paragraphs": ["I want to work in Lisbon."],
    })
    assert "Ana Silva" in md and "Portugal" in md


def test_cv_never_emits_empty_contact_slots() -> None:
    md = render_template(T.EUROPASS_CV, {
        "full_name": "Ana Silva",
        "experience": ["Hotel Casino — customer service (2026)"],
    })
    assert "[Email]" not in md and "[Phone]" not in md
    assert "Hotel Casino" in md


def test_templates_require_their_data() -> None:
    try:
        render_template(T.DOCUMENT_CHECKLIST, {"destination_country": "PT"})
    except TemplateDataError as exc:
        assert "visa_category" in str(exc)
    else:
        raise AssertionError("expected TemplateDataError")


def test_business_templates_render() -> None:
    report = render_template(T.SPONSORED_CAMPAIGN_REPORT, {
        "campaign_name": "Verão USA", "advertiser": "Escola X",
        "period": "2026-12-01 a 2026-12-28",
        "metrics": {"views": 12000, "clicks": 340},
        "recommendation": "Reforçar o criativo com melhor CTR.",
    })
    assert "Verão USA" in report and "12000" in report
    leads = render_template(T.LEADS_SUMMARY, {
        "period": "Dezembro 2026",
        "leads": [{"reference": "LEAD-1", "source": "platform",
                    "status": "qualified", "owner": "Davi"}],
    })
    assert "LEAD-1" in leads and "qualified" in leads
    sheet = render_template(T.LEGAL_WORK_CASE_SHEET, {
        "case_reference": "CASE-9", "client_reference": "CLI-4",
        "case_type": "work", "destination_country": "Portugal",
        "facts": ["Contrato assinado em 2026-12-01."],
    })
    assert "CASE-9" in sheet
    assert "garantia" in sheet.lower()  # the disclaimer, not a promise


# ------------------------------------------------------------------- review

def test_review_rejects_visa_guarantee_and_placeholders() -> None:
    assert review_markdown("Your visa will be approved.") != []
    assert review_markdown("Hello [Name], welcome.") != []
    assert review_markdown("Plain factual text.") == []


# ------------------------------------------------------------------- render

def test_pdf_is_valid_minimal_pdf() -> None:
    data = render_pdf("# Title\n\nHello world.", "Title")
    assert data.startswith(b"%PDF-1.4")
    assert b"%%EOF" in data
    assert b"Hello world" in data


def test_docx_is_a_zip_with_document_xml() -> None:
    import zipfile
    from io import BytesIO

    data = render_docx("# Title\n\nHello world.", "Title")
    zf = zipfile.ZipFile(BytesIO(data))
    assert "word/document.xml" in zf.namelist()
    assert "Hello world" in zf.read("word/document.xml").decode()


def test_render_artifact_mime_types() -> None:
    _, mime_pdf = render_artifact("# T", "T", ArtifactFormat.PDF)
    _, mime_docx = render_artifact("# T", "T", ArtifactFormat.DOCX)
    assert mime_pdf == "application/pdf"
    assert "wordprocessingml" in mime_docx


# ------------------------------------------------------------------ service

async def _make_service(tmp_path):
    return ArtifactService(LocalArtifactStore(tmp_path, base_url="http://test"))


def test_service_creates_pdf_and_stores_it(tmp_path) -> None:
    import asyncio

    async def run():
        service = ArtifactService(LocalArtifactStore(tmp_path, base_url="http://test"))
        return await service.create(ArtifactRequest(
            template=T.DOCUMENT_CHECKLIST, format=ArtifactFormat.PDF,
            title="Checklist PT", tenant_id="tenant-1",
            data={"destination_country": "Portugal", "visa_category": "work",
                  "items": [{"document": "Passaporte", "status": "done"}]},
        ))

    result = asyncio.run(run())
    assert result.review_passed is True
    assert result.artifact_id
    assert result.size_bytes > 0
    assert result.download_url.startswith("http://test/v1/ai/artifacts/")
    stored = (tmp_path / result.artifact_id / result.filename).read_bytes()
    assert stored.startswith(b"%PDF")


def test_service_business_campaign_report_docx(tmp_path) -> None:
    import asyncio

    async def run():
        service = ArtifactService(LocalArtifactStore(tmp_path, base_url="http://test"))
        return await service.create(ArtifactRequest(
            template=T.SPONSORED_CAMPAIGN_REPORT, format=ArtifactFormat.DOCX,
            audience="business", title="Relatório Verão USA",
            tenant_id="tenant-1", campaign_id="camp-1",
            data={"campaign_name": "Verão USA", "advertiser": "Escola X",
                  "period": "Dez 2026", "metrics": {"views": 100}},
        ))

    result = asyncio.run(run())
    assert result.review_passed is True
    assert result.filename.endswith(".docx")
    assert result.audience.value == "business"


def test_service_review_failure_stores_nothing(tmp_path) -> None:
    import asyncio

    async def run():
        service = ArtifactService(LocalArtifactStore(tmp_path, base_url="http://test"))
        return await service.create(ArtifactRequest(
            template=T.CASE_SUMMARY, title="Resumo",
            tenant_id="tenant-1",
            data={"case_title": "Caso", "status": "intake",
                  "notes": "Your visa will be approved."},
        ))

    result = asyncio.run(run())
    assert result.review_passed is False
    assert result.artifact_id == ""
    assert list(tmp_path.iterdir()) == []


# ------------------------------------------------------------------- router

def test_router_requires_auth() -> None:
    client = _app()
    assert client.get("/v1/ai/artifacts/templates").status_code == 401
    assert client.post("/v1/ai/artifacts", json={}).status_code == 401


def test_router_lists_business_templates() -> None:
    client = _app()
    resp = client.get("/v1/ai/artifacts/templates", headers=AUTH)
    assert resp.status_code == 200
    ids = {t["id"] for t in resp.json()["templates"]}
    assert "sponsored_campaign_report" in ids
    assert "leads_summary" in ids
    assert "legal_work_case_sheet" in ids


def test_router_create_and_fetch_artifact(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("ARTIFACTS_LOCAL_ROOT", str(tmp_path))
    client = _app()
    resp = client.post("/v1/ai/artifacts", headers=AUTH, json={
        "template": "document_checklist", "format": "pdf",
        "title": "Checklist PT", "tenant_id": "tenant-1",
        "data": {"destination_country": "Portugal", "visa_category": "work",
                 "items": [{"document": "Passaporte", "status": "done"}]},
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["review_passed"] is True
    artifact_id = body["artifact_id"]
    got = client.get(f"/v1/ai/artifacts/{artifact_id}", headers=AUTH)
    assert got.status_code == 200
    assert got.json()["filename"].endswith(".pdf")
    block = client.get(f"/v1/ai/artifacts/{artifact_id}/block", headers=AUTH)
    assert block.status_code == 200
    assert block.json()["block"]["kind"] == "file"
    assert client.get("/v1/ai/artifacts/does-not-exist", headers=AUTH).status_code == 404


def test_router_rejects_missing_template_data() -> None:
    client = _app()
    resp = client.post("/v1/ai/artifacts", headers=AUTH, json={
        "template": "document_checklist", "format": "pdf",
        "title": "Checklist", "tenant_id": "tenant-1", "data": {},
    })
    assert resp.status_code == 422
