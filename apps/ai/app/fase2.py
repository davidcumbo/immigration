"""Fase 2 — Muse capabilities for the Panfilo AI Runtime.

Mounts the new routers on an existing FastAPI app (called from
``app.main`` right after ``app = FastAPI(...)``). Imports are deferred
inside the function so importing ``app.main`` stays light and there is
no import cycle with the routers.

Routes added (all behind the shared internal secret, fail-closed):
- ``/v1/ai/artifacts``     — PDF/DOCX generation (item 1)
- ``/v1/ai/voice``         — STT/TTS skeleton (item 2)
- ``/v1/ai/reminders``     — reminders + dispatch (item 3)
- ``/v1/ai/capabilities``  — discovery: what Fase 2 provides, per surface
"""

from __future__ import annotations

from fastapi import FastAPI


def register_fase2_routes(app: FastAPI) -> FastAPI:
    from app.artifacts.router import router as artifacts_router
    from app.integrations.billing import handypay_status
    from app.scheduling.router import router as reminders_router
    from app.voice.providers import voice_status
    from app.voice.router import router as voice_router

    app.include_router(artifacts_router)
    app.include_router(voice_router)
    app.include_router(reminders_router)

    @app.get("/v1/ai/capabilities", tags=["fase2"])
    async def capabilities() -> dict:
        return {
            "fase2": True,
            "surfaces": ["social", "business"],
            "artifacts": {
                "formats": ["pdf", "docx"],
                "templates": [
                    "motivation_letter", "europass_cv", "document_checklist",
                    "case_summary", "sponsored_campaign_report",
                    "leads_summary", "legal_work_case_sheet",
                ],
            },
            "voice": voice_status(),
            "billing": handypay_status(),
            "scheduling": {"backend": "supabase_or_memory"},
        }

    return app
