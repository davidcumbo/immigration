"""Fase 2 tests: structured chat-block contract (runtime <-> frontend)."""

import pytest

from app.chat_blocks import ChatBlock, ChatBlockEnvelope


def test_file_block_round_trips() -> None:
    block = ChatBlock.file(
        artifact_id="abc", title="Checklist PT", filename="checklist.pdf",
        mime_type="application/pdf", download_url="https://x/checklist.pdf",
        size_bytes=1234,
    )
    data = block.model_dump()
    assert data["kind"] == "file"
    assert data["data"]["download_url"].endswith(".pdf")
    assert ChatBlock.model_validate(data) == block


def test_table_block_rejects_ragged_rows() -> None:
    with pytest.raises(ValueError):
        ChatBlock.table(columns=["A", "B"], rows=[["only-one"]])


def test_table_block_ok() -> None:
    block = ChatBlock.table(
        title="Prazos", columns=["Item", "Prazo"],
        rows=[["Passaporte", "2027-01-15"]], footnote="Fonte: processo.",
    )
    assert block.data["rows"][0][1] == "2027-01-15"


def test_map_block_validates_coordinates() -> None:
    with pytest.raises(ValueError):
        ChatBlock.map(latitude=120.0, longitude=0.0, label="Nowhere")
    ok = ChatBlock.map(latitude=41.55, longitude=-8.42, label="Braga")
    assert ok.data["label"] == "Braga"


def test_card_block_for_business_campaign() -> None:
    block = ChatBlock.card(
        title="Campanha Verão USA",
        lines=["Anunciante: Escola X", "Período: Dez 2026"],
        metric="12 000", metric_label="visualizações", tone="success",
    )
    assert block.data["metric"] == "12 000"


def test_envelope_carries_text_and_blocks() -> None:
    env = ChatBlockEnvelope(
        text="Aqui está o relatório.",
        blocks=[ChatBlock.text("Aqui está o relatório.")],
        event="artifact_created",
    )
    assert env.blocks[0].kind == "text"
    assert env.event == "artifact_created"
