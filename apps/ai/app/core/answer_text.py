"""Clip Panfilo answer text without cutting mid-sentence / mid-list-item."""

from __future__ import annotations

# Match user_message max; Business capability lists are ~2.7k and must finish.
ANSWER_TEXT_MAX = 8000


def clip_answer_text(text: str, *, max_chars: int = ANSWER_TEXT_MAX) -> str:
    """Keep the full answer when it fits; otherwise end on a finished block of logic.

    Prefer the last paragraph break, then the last sentence end, then the last
    newline — never leave a half list item like «relatórios seman».
    """
    if not text:
        return ""
    if len(text) <= max_chars:
        return text
    window = text[:max_chars]
    # Prefer a finished block. Paragraph breaks may land early; sentence ends need more body.
    for sep, min_keep in (
        ("\n\n", 16),
        ("\n", 16),
        (". ", max(24, max_chars // 2)),
        ("! ", max(24, max_chars // 2)),
        ("? ", max(24, max_chars // 2)),
        ("。", max(24, max_chars // 2)),
    ):
        idx = window.rfind(sep)
        if idx >= min_keep:
            end = idx if sep in {"\n\n", "\n"} else idx + len(sep)
            return window[:end].rstrip()
    return window.rstrip()
