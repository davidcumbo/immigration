from app.core.logging import redact_payload, redact_text


def test_redact_preserves_uuid_and_iso_date() -> None:
    uid = "a1000000-0000-4000-8000-000000000011"
    assert redact_text(uid) == uid
    assert redact_text("2026-11-10") == "2026-11-10"


def test_redact_masks_email_and_phone() -> None:
    assert "[REDACTED_EMAIL]" in redact_text("user@example.com")
    assert "[REDACTED_PHONE]" in redact_text("Call +351 912 345 678 now")


def test_redact_payload_hides_user_message_keeps_citations() -> None:
    payload = {
        "user_message": "My passport is AB1234567",
        "answer": {
            "citations": [
                {
                    "source_id": "a1000000-0000-4000-8000-000000000011",
                    "effective_from": "2026-11-10",
                    "title": "Portugal study procedures (official portal)",
                }
            ],
            "visa_approval_claimed": False,
        },
    }
    out = redact_payload(payload)
    assert out["user_message"] == "[REDACTED]"
    cite = out["answer"]["citations"][0]
    assert cite["source_id"] == "a1000000-0000-4000-8000-000000000011"
    assert cite["effective_from"] == "2026-11-10"
