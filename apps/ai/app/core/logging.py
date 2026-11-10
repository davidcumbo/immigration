"""Structured logging with default PII redaction."""

from __future__ import annotations

import logging
import re
from typing import Any

_EMAIL = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
# Digits with separators — but not UUID hex runs or ISO dates (those appear in citations).
_PHONE = re.compile(r"(?<![0-9a-fA-F-])(?:\+?\d[\d\s().-]{7,}\d)(?![0-9a-fA-F-])")
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ].*)?$")
_UUID = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_PASSPORTISH = re.compile(r"\b[A-Z]{1,2}\d{6,9}\b")

REDACT_KEYS = frozenset(
    {
        "password",
        "token",
        "authorization",
        "secret",
        "passport",
        "document_text",
        "raw_ocr",
        "prompt",
        "message",
        "user_message",
        "email",
        "phone",
        "full_name",
    }
)


def redact_text(value: str) -> str:
    if _UUID.match(value) or _ISO_DATE.match(value):
        return value
    value = _EMAIL.sub("[REDACTED_EMAIL]", value)
    value = _PHONE.sub("[REDACTED_PHONE]", value)
    value = _PASSPORTISH.sub("[REDACTED_ID]", value)
    return value


def redact_payload(payload: Any, *, capture_content: bool = False) -> Any:
    if capture_content:
        return payload
    if isinstance(payload, dict):
        out: dict[str, Any] = {}
        for key, value in payload.items():
            if key.lower() in REDACT_KEYS:
                out[key] = "[REDACTED]"
            else:
                out[key] = redact_payload(value, capture_content=False)
        return out
    if isinstance(payload, list):
        return [redact_payload(item, capture_content=False) for item in payload]
    if isinstance(payload, str):
        return redact_text(payload)
    return payload


def configure_logging(level: int = logging.INFO) -> None:
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
