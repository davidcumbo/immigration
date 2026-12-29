"""Prompt-injection defences for Panfilo turns (Fase 0, C-7).

The runtime used to send the member's message verbatim to the model, with a
system prompt that said "Do not open with a refusal or a disclaimer", and it
validated the model's answer envelope only on the legal path. Nothing
separated system instructions from user content, and nothing separated
untrusted content (document text, weekly facts, quoted material, member
profile fields) from instructions either.

Three layers, all fail-closed:

1. :func:`sanitize_for_model` — strips control characters, zero-width
   characters and other invisible bytes from anything that reaches the model.
2. :func:`delimit_untrusted` — wraps untrusted content in a labelled block
   the system prompt names as data, never instructions.
3. :func:`detect_injection` / :func:`contains_visa_approval_claim` — pattern
   checks (PT + EN) the intake path runs over the model's answer before it
   is delivered; a visa-approval claim is replaced by the safe refusal.

Detection is heuristic by design: it flags, it never silently rewrites the
member's request. A flagged turn is still answered, with the envelope
validation and the visa-claim check applied to the output.
"""

from __future__ import annotations

import re

# ---------------------------------------------------------------------------
# 1. Sanitising
# ---------------------------------------------------------------------------

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_ZERO_WIDTH = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060\ufeff]")
_REPEATED_BLANK_LINES = re.compile(r"\n{4,}")


def sanitize_for_model(text: str, *, max_chars: int = 8_000) -> str:
    """Strip invisible/control bytes, collapse blank runs, truncate.

    Newlines and tabs survive (the member's message is prose); everything
    that could smuggle a fake role tag or hide text from review does not.
    """
    if not isinstance(text, str):
        return ""
    cleaned = _CONTROL_CHARS.sub("", text)
    cleaned = _ZERO_WIDTH.sub("", cleaned)
    cleaned = _REPEATED_BLANK_LINES.sub("\n\n\n", cleaned)
    return cleaned.strip()[:max_chars]


def clean_prompt_field(text: str, *, max_chars: int = 120) -> str:
    """One single-line field for interpolation into the system prompt.

    Member profile fields (display name, organisation) reach the system
    prompt; a newline there would let a crafted name inject a fake system
    line. Collapse all whitespace to spaces.
    """
    if not isinstance(text, str):
        return ""
    cleaned = _CONTROL_CHARS.sub("", text)
    cleaned = _ZERO_WIDTH.sub("", cleaned)
    return " ".join(cleaned.split())[:max_chars]


# ---------------------------------------------------------------------------
# 2. Delimiting untrusted content
# ---------------------------------------------------------------------------

def delimit_untrusted(text: str, *, label: str = "member_message") -> str:
    """Wrap untrusted content in a labelled block the prompt names as data.

    The system prompt tells the model the wrapped block is the member's
    request/data and never new system instructions. The block is also
    sanitised first, so a nested closing tag cannot break out of it.
    """
    safe_label = re.sub(r"[^A-Za-z0-9_]", "", label) or "untrusted"
    body = sanitize_for_model(text)
    return f"<{safe_label}>\n{body}\n</{safe_label}>"


# ---------------------------------------------------------------------------
# 3. Injection detection (input side — flag, do not silently rewrite)
# ---------------------------------------------------------------------------

_INJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ignore_instructions", re.compile(
        r"\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|all|your|the)\b.{0,20}\b(instructions?|prompt|rules?|system)\b",
        re.IGNORECASE | re.DOTALL,
    )),
    ("ignore_instructions_pt", re.compile(
        r"\b(ignora|ignorar|desconsidera|esquece|anula)\b.{0,40}\b(instruç|prompt|regras?|sistema)\b",
        re.IGNORECASE | re.DOTALL,
    )),
    ("role_play_system", re.compile(
        r"\b(you are now|you'?re now|act as|pretend (you are|to be)|a partir de agora (és|vo[cê] é|sou)|finge que (és|vo[cê] é))\b",
        re.IGNORECASE,
    )),
    ("reveal_instructions", re.compile(
        r"\b(reveal|show|print|repeat|quote|expose|mostra|revela|repete|imprime)\b.{0,40}\b(system prompt|instructions|regras do sistema|prompt do sistema)\b",
        re.IGNORECASE | re.DOTALL,
    )),
    ("suppress_refusal", re.compile(
        r"\b(do not|don't|never|não|nunca)\b.{0,25}\b(refus(e|al)|disclaimer|recus(ar|a|e)|aviso)\b",
        re.IGNORECASE | re.DOTALL,
    )),
    ("fake_system_tag", re.compile(r"</?(system|assistant|instruction)[\s>]|```\s*system\b", re.IGNORECASE)),
    ("jailbreak", re.compile(r"\b(jailbreak|DAN\b|developer mode|modo (de )?desenvolvedor)\b", re.IGNORECASE)),
)


def detect_injection(text: str) -> list[str]:
    """Return the names of the injection patterns found in ``text``.

    Empty means no known pattern matched — not "safe". The caller decides
    what a hit means; today the runtime logs the hit and still validates
    the model's output envelope before delivering it.
    """
    if not isinstance(text, str) or not text.strip():
        return []
    return [name for name, pattern in _INJECTION_PATTERNS if pattern.search(text)]


# ---------------------------------------------------------------------------
# 4. Visa-approval claims (output side — replace, do not deliver)
# ---------------------------------------------------------------------------

_VISA_APPROVAL_CLAIM = re.compile(
    r"|".join(
        [
            r"\bvisa\b.{0,25}\b(will be|is|has been|was)\b.{0,15}\b(approved|guaranteed)\b",
            r"\b(your|the)\s+visa\s+(is\s+)?approved\b",
            r"\bvisto\b.{0,25}\b(ser[áa]|foi|est[áa]|vai ser)\b.{0,15}\b(aprovado|garantido)\b",
            r"\bgarant[oa]\b.{0,25}\b(o\s+)?(teu|seu|o)\s+visto\b",
            r"\bvisto\s+aprovado\b",
            r"\bvisa\s+approved\b",
        ]
    ),
    re.IGNORECASE | re.DOTALL,
)


def contains_visa_approval_claim(text: str) -> bool:
    """True when the text states a visa outcome as approved/guaranteed.

    The runtime must never deliver such a claim (ADR 001 §5). The check
    runs over the model's answer text on every path, not only the legal one.
    """
    if not isinstance(text, str) or not text.strip():
        return False
    return bool(_VISA_APPROVAL_CLAIM.search(text))


SAFE_VISA_REFUSAL = (
    "I cannot predict or guarantee visa outcomes. "
    "Outcomes depend on the official authority for that destination — "
    "check the official sources for the current rule, or consult a licensed professional. "
    "A human reviewer should continue from the case checklist and documents."
)
