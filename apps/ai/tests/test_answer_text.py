"""Answer text must finish a block of logic — never cut mid-item."""

from app.core.answer_text import ANSWER_TEXT_MAX, clip_answer_text
from app.core.redis_stream import token_pieces
from app.graphs.capabilities import business_capabilities, trip_capabilities


def test_business_capability_list_fits_under_answer_cap() -> None:
    text = business_capabilities(
        True, name="Jeremias", org_name="Engenharia e Construção"
    )
    assert len(text) > 2000  # old hard cap that truncated mid-item
    assert len(text) <= ANSWER_TEXT_MAX
    assert clip_answer_text(text) == text
    assert "Por onde vamos começar?" in clip_answer_text(text)
    assert text.endswith("Por onde vamos começar?")


def test_token_pieces_stream_full_business_capability_list() -> None:
    text = business_capabilities(True, org_name="The Kubiiko")
    pieces = token_pieces(text)
    joined = "".join(pieces)
    assert joined == text
    assert "11." in joined
    assert "Por onde vamos começar?" in joined


def test_trip_capability_list_streams_complete() -> None:
    text = trip_capabilities(True, name="Ana")
    assert "".join(token_pieces(text)) == text


def test_clip_prefers_paragraph_end_over_mid_word() -> None:
    # Cap lands inside the x-run after a finished paragraph — keep the paragraph, drop the stub.
    body = ("Parágrafo um completo.\n\n" + ("x" * 200) + "\n\nParágrafo três.")
    out = clip_answer_text(body, max_chars=80)
    assert out.rstrip().endswith("completo.")
    assert "xxx" not in out
    assert "Parágrafo três" not in out
