"""Artefact templates — Markdown builders from structured data (Fase 2).

Rules (from the Panfilo audit):
- Never invent: a template only renders fields present in ``data``; missing
  required fields raise ``TemplateDataError`` instead of filling blanks.
- Never claim a visa outcome: the review step (service.py) rejects any
  guarantee phrasing, and no template contains one.
- No ``[bracket]`` placeholders in the output: the CV template refuses to
  emit empty Europass-style ``[Email]``/``[Phone]`` slots.

Templates
- Trip: ``motivation_letter``, ``europass_cv``, ``document_checklist``,
  ``case_summary``.
- Business (HIMMIH BUSINESS, business.immitrip.com):
  ``sponsored_campaign_report``, ``leads_summary``, ``legal_work_case_sheet``.
"""

from __future__ import annotations

from typing import Any

from .models import ArtifactAudience, ArtifactTemplateId


class TemplateDataError(ValueError):
    """Required structured data for a template is missing."""


def _require(data: dict[str, Any], *keys: str) -> None:
    missing = [k for k in keys if not data.get(k)]
    if missing:
        raise TemplateDataError(f"missing required fields: {', '.join(missing)}")


def _lines(items: list[Any]) -> str:
    return "\n".join(f"- {item}" for item in items)


def _table(headers: list[str], rows: list[list[Any]]) -> str:
    head = "| " + " | ".join(headers) + " |"
    sep = "| " + " | ".join("---" for _ in headers) + " |"
    body = "\n".join("| " + " | ".join(str(c) for c in row) + " |" for row in rows)
    return "\n".join([head, sep, body]) if rows else "\n".join([head, sep])


# ---------------------------------------------------------------- Trip ---

def motivation_letter(data: dict[str, Any]) -> str:
    _require(data, "full_name", "destination_country", "purpose", "body_paragraphs")
    paras = "\n\n".join(str(p) for p in data["body_paragraphs"])
    return (
        f"# Carta de motivação — {data['full_name']}\n\n"
        f"Destino: {data['destination_country']} | "
        f"Objetivo: {data['purpose']}\n\n{paras}\n\n"
        f"{data.get('closing', 'Com os melhores cumprimentos,')}\n\n"
        f"{data['full_name']}\n"
    )


def europass_cv(data: dict[str, Any]) -> str:
    _require(data, "full_name")
    out = [f"# Curriculum Vitae — {data['full_name']}"]
    if data.get("headline"):
        out.append(f"\n{data['headline']}")
    for section, key in (
        ("Experiência profissional", "experience"),
        ("Educação e formação", "education"),
        ("Competências linguísticas", "languages"),
        ("Competências", "skills"),
    ):
        items = data.get(key) or []
        if items:
            out.append(f"\n## {section}\n\n{_lines(items)}")
    # Contact details are only rendered when actually provided — never as
    # empty "[Email]" / "[Phone]" slots (audit §1.3 system-prompt rule).
    contact = [f"{k}: {v}" for k, v in (data.get("contact") or {}).items() if v]
    if contact:
        out.append("\n## Contacto\n\n" + _lines(contact))
    return "\n".join(out) + "\n"


def document_checklist(data: dict[str, Any]) -> str:
    _require(data, "destination_country", "visa_category", "items")
    rows = [[i.get("document", ""), i.get("status", "pending"), i.get("notes", "")]
            for i in data["items"]]
    return (
        f"# Checklist de documentos — {data['destination_country']} "
        f"({data['visa_category']})\n\n"
        + _table(["Documento", "Estado", "Notas"], rows)
        + "\n"
    )


def case_summary(data: dict[str, Any]) -> str:
    _require(data, "case_title", "status")
    out = [f"# Resumo do processo — {data['case_title']}\n\nEstado: {data['status']}"]
    if data.get("next_steps"):
        out.append(f"\n## Próximos passos\n\n{_lines(data['next_steps'])}")
    if data.get("deadlines"):
        rows = [[d.get("item", ""), d.get("due", "")] for d in data["deadlines"]]
        out.append("\n## Prazos\n\n" + _table(["Item", "Prazo"], rows))
    if data.get("notes"):
        out.append(f"\n## Notas\n\n{data['notes']}")
    return "\n".join(out) + "\n"


# ------------------------------------------------------------ Business ---

def sponsored_campaign_report(data: dict[str, Any]) -> str:
    """Relatório de campanha patrocinada (HIMMIH BUSINESS)."""
    _require(data, "campaign_name", "advertiser", "period", "metrics")
    metrics = data["metrics"]
    rows = [[k, str(v)] for k, v in metrics.items()]
    out = [
        f"# Relatório de campanha patrocinada — {data['campaign_name']}",
        f"\nAnunciante: {data['advertiser']} | Período: {data['period']}",
        "\n## Desempenho\n\n" + _table(["Métrica", "Valor"], rows),
    ]
    if data.get("top_posts"):
        rows = [[p.get("title", ""), str(p.get("views", "")),
                 str(p.get("engagement", ""))] for p in data["top_posts"]]
        out.append("\n## Publicações com melhor desempenho\n\n"
                   + _table(["Publicação", "Visualizações", "Interações"], rows))
    if data.get("recommendation"):
        out.append(f"\n## Recomendação\n\n{data['recommendation']}")
    out.append("\n*Valores reportados pela plataforma; não constituem garantia "
               "de resultados futuros.*")
    return "\n".join(out) + "\n"


def leads_summary(data: dict[str, Any]) -> str:
    """Resumo de leads de negócio (HIMMIH BUSINESS).

    Leads are only captured inside immitrip.com and only shared with a
    partner with the person's consent inside the platform — this summary
    lists counts and per-lead status, never contact details, unless the
    caller explicitly passes ``include_contact=True`` (HITL-gated upstream).
    """
    _require(data, "period", "leads")
    leads = data["leads"]
    rows = [[l.get("reference", ""), l.get("source", ""), l.get("status", ""),
             l.get("owner", "")] for l in leads]
    total = len(leads)
    by_status: dict[str, int] = {}
    for lead in leads:
        by_status[str(lead.get("status", "new"))] = (
            by_status.get(str(lead.get("status", "new")), 0) + 1
        )
    summary = ", ".join(f"{k}: {v}" for k, v in sorted(by_status.items()))
    out = [
        f"# Resumo de leads — {data['period']}",
        f"\nTotal: {total} | Por estado: {summary}",
        "\n## Leads\n\n" + _table(["Referência", "Origem", "Estado", "Responsável"], rows),
    ]
    if data.get("notes"):
        out.append(f"\n## Notas\n\n{data['notes']}")
    return "\n".join(out) + "\n"


def legal_work_case_sheet(data: dict[str, Any]) -> str:
    """Ficha de caso de viagem jurídico / de trabalho (Business + Trip).

    A factual case sheet for a lawyer / employer partner: facts, documents
    and deadlines only. It never states a legal conclusion or a visa
    outcome — those stay with the human partner.
    """
    _require(data, "case_reference", "client_reference", "case_type",
             "destination_country")
    out = [
        f"# Ficha de caso — {data['case_reference']}",
        f"\nCliente (ref.): {data['client_reference']} | Tipo: {data['case_type']} | "
        f"Destino: {data['destination_country']}",
    ]
    if data.get("facts"):
        out.append(f"\n## Factos\n\n{_lines(data['facts'])}")
    if data.get("documents"):
        rows = [[d.get("document", ""), d.get("status", "")] for d in data["documents"]]
        out.append("\n## Documentos\n\n" + _table(["Documento", "Estado"], rows))
    if data.get("deadlines"):
        rows = [[d.get("item", ""), d.get("due", "")] for d in data["deadlines"]]
        out.append("\n## Prazos\n\n" + _table(["Item", "Prazo"], rows))
    if data.get("partner_notes"):
        out.append(f"\n## Notas para o parceiro\n\n{data['partner_notes']}")
    out.append("\n*Esta ficha resume factos e prazos. Não é aconselhamento "
               "jurídico nem garantia de qualquer resultado.*")
    return "\n".join(out) + "\n"


TEMPLATES: dict[ArtifactTemplateId, dict[str, Any]] = {
    ArtifactTemplateId.MOTIVATION_LETTER: {
        "builder": motivation_letter, "audience": ArtifactAudience.TRIP,
        "label": "Carta de motivação",
    },
    ArtifactTemplateId.EUROPASS_CV: {
        "builder": europass_cv, "audience": ArtifactAudience.TRIP,
        "label": "CV Europass",
    },
    ArtifactTemplateId.DOCUMENT_CHECKLIST: {
        "builder": document_checklist, "audience": ArtifactAudience.TRIP,
        "label": "Checklist de documentos",
    },
    ArtifactTemplateId.CASE_SUMMARY: {
        "builder": case_summary, "audience": ArtifactAudience.TRIP,
        "label": "Resumo de processo",
    },
    ArtifactTemplateId.SPONSORED_CAMPAIGN_REPORT: {
        "builder": sponsored_campaign_report, "audience": ArtifactAudience.BUSINESS,
        "label": "Relatório de campanha patrocinada",
    },
    ArtifactTemplateId.LEADS_SUMMARY: {
        "builder": leads_summary, "audience": ArtifactAudience.BUSINESS,
        "label": "Resumo de leads",
    },
    ArtifactTemplateId.LEGAL_WORK_CASE_SHEET: {
        "builder": legal_work_case_sheet, "audience": ArtifactAudience.BUSINESS,
        "label": "Ficha de caso jurídico / de trabalho",
    },
}


def render_template(template: ArtifactTemplateId, data: dict[str, Any]) -> str:
    """Render a template to Markdown. Raises TemplateDataError on missing data."""
    return str(TEMPLATES[template]["builder"](data))
