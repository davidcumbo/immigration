"""Offer the runtime's AtomicTools to the LLM as OpenAI function schemas.

The tools themselves take free-form dict arguments, so each schema carries
the arguments the tool actually reads (known names) plus free-form extras.
The model decides which tool to call; the graph validates the name against
the surface catalogue before anything runs.
"""

from __future__ import annotations

from typing import Any

from app.tools.base import AtomicTool

# Arguments each tool reads, as (json-schema-properties, required). Everything
# else the model sends is dropped by the tools node — never trusted blindly.
KNOWN_ARGS: dict[str, tuple[dict[str, Any], list[str]]] = {
    "search_regulations": (
        {
            "jurisdiction": {"type": "string", "description": "Country or jurisdiction, e.g. Portugal."},
            "visa_category": {"type": "string", "description": "Visa category, when known."},
            "query": {"type": "string", "description": "The legal question, in the member's words."},
        },
        ["jurisdiction", "query"],
    ),
    "get_case": (
        {"case_id": {"type": "string", "description": "Case UUID (defaults to the open case)."}},
        [],
    ),
    "check_deadlines": (
        {
            "case_id": {"type": "string"},
            "limit": {"type": "integer", "description": "Max deadlines to list (1-50)."},
        },
        [],
    ),
    "create_case": (
        {
            "case_type": {
                "type": "string",
                "enum": ["tourism", "study", "work", "family", "investment", "residence", "other"],
            },
            "destination_country": {"type": "string"},
            "visa_category": {"type": "string"},
            "title": {"type": "string"},
        },
        [],
    ),
    "extract_document": (
        {
            "document_id": {"type": "string", "description": "Document UUID to extract."},
            "r2_key": {"type": "string", "description": "Stored object key (ignored if it differs from the stored key)."},
        },
        ["document_id"],
    ),
    "validate_document": (
        {"document_id": {"type": "string"}},
        ["document_id"],
    ),
    "request_document": (
        {
            "document_type": {"type": "string", "description": "Missing document type, e.g. passport."},
            "reason": {"type": "string"},
            "channel": {"type": "string", "enum": ["in_app"], "description": "Always in_app."},
        },
        ["document_type"],
    ),
    "generate_form_draft": (
        {"form_code": {"type": "string"}, "title": {"type": "string"}},
        ["form_code"],
    ),
    "send_client_message": (
        {"message": {"type": "string"}, "channel": {"type": "string", "enum": ["in_app"]}},
        ["message"],
    ),
    "create_booking_draft": (
        {
            "kind": {"type": "string", "enum": ["flight", "hotel"]},
            "details": {"type": "string"},
        },
        ["kind"],
    ),
    "create_invoice": (
        {"amount_cents": {"type": "integer"}, "currency": {"type": "string"}, "description": {"type": "string"}},
        [],
    ),
    "request_payment": (
        {"amount_cents": {"type": "integer"}, "currency": {"type": "string"}, "reason": {"type": "string"}},
        [],
    ),
    "create_calendar_event": (
        {"title": {"type": "string"}, "starts_at": {"type": "string"}, "ends_at": {"type": "string"}},
        ["title"],
    ),
    "escalate_to_human": (
        {
            "category": {"type": "string"},
            "reason": {"type": "string"},
            "jurisdiction": {"type": "string"},
        },
        ["reason"],
    ),
    "search_flights": (
        {
            "origin": {"type": "string"},
            "destination": {"type": "string"},
            "departure_date": {"type": "string"},
            "return_date": {"type": "string"},
        },
        [],
    ),
    "search_hotels": (
        {
            "destination": {"type": "string"},
            "check_in": {"type": "string"},
            "check_out": {"type": "string"},
        },
        [],
    ),
    "read_official_page": (
        {
            "url": {"type": "string", "description": "Official page URL (.gov*, .europa.eu or .gc.ca only)."},
            "stored_text": {"type": "string", "description": "Stored copy to use only if the live fetch fails."},
        },
        ["url"],
    ),
    # Business desk reads: the edge executor requires these arguments, so
    # they must be declared here — otherwise clean_tool_arguments drops
    # them and the call can never run (see worker/business/panfilo/tools.ts).
    "get_product": (
        {"product_id": {"type": "string", "description": "Shop product UUID."}},
        ["product_id"],
    ),
    "get_application": (
        {"application_id": {"type": "string", "description": "Job application UUID."}},
        ["application_id"],
    ),
    "get_ads_campaign": (
        {
            "account_id": {"type": "string", "description": "Linked Ads account UUID."},
            "campaign_id": {"type": "string", "description": "Ads campaign UUID."},
        },
        ["account_id", "campaign_id"],
    ),
    "get_ads_report": (
        {
            "account_id": {"type": "string", "description": "Linked Ads account UUID."},
            "from": {"type": "string", "description": "Start date YYYY-MM-DD."},
            "to": {"type": "string", "description": "End date YYYY-MM-DD."},
            "campaign_id": {"type": "string", "description": "Optional Ads campaign UUID filter."},
            "placement": {"type": "string", "description": "Optional placement filter."},
        },
        ["account_id", "from", "to"],
    ),
    "search_emigration_regulations": (
        {
            "jurisdiction": {"type": "string", "description": "Destination / authority country, ISO 3166-1 alpha-2 (e.g. PT)."},
            "query": {"type": "string", "description": "What to look up (e.g. student residence documents)."},
            "visa_category": {"type": "string", "description": "Optional visa category hint (study, work, family…)."},
        },
        ["jurisdiction", "query"],
    ),
}

_GENERIC_ARGS: tuple[dict[str, Any], list[str]] = (
    {
        "query": {"type": "string", "description": "Search text, when the tool searches."},
        "limit": {"type": "integer", "description": "Max rows (1-50)."},
        "account_id": {"type": "string", "description": "Linked Ads account UUID (Ads tools)."},
        "case_id": {"type": "string", "description": "Case UUID (case desk tools)."},
        "organization_id": {"type": "string", "description": "Organization UUID (Business tools)."},
    },
    [],
)


def openai_function_schema(tool: AtomicTool) -> dict[str, Any]:
    """One OpenAI ``{"type": "function", ...}`` schema for an AtomicTool."""
    properties, required = KNOWN_ARGS.get(tool.name, _GENERIC_ARGS)
    return {
        "type": "function",
        "function": {
            "name": tool.name,
            "description": tool.description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required,
                "additionalProperties": False,
            },
        },
    }


def clean_tool_arguments(tool_name: str, arguments: Any) -> dict[str, Any]:
    """Keep only declared arguments; drop anything the model invented."""
    if not isinstance(arguments, dict):
        return {}
    properties, _ = KNOWN_ARGS.get(tool_name, _GENERIC_ARGS)
    return {key: value for key, value in arguments.items() if key in properties}
