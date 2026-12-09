"""Clip Panfilo answer text without cutting mid-sentence / mid-list-item."""

from __future__ import annotations

import re

# Match user_message max; Business capability lists are ~2.7k and must finish.
ANSWER_TEXT_MAX = 8000

_CV_LOADING_LINE = re.compile(
    r"^(?:[-*•]\s*)?(?:\*\*)?(?:Painel de Cria[cç][aã]o(?:\s+de\s+Perfil)?|Profile Creation(?:\s+Panel)?|"
    r"Perfil de Talento|Perfil de Usu[aá]rio|Perfil de Utilizador|Talent Profile|User Profile|"
    r"Fase\s+[Aa]tual|Current Phase)\b",
    re.IGNORECASE,
)
_CV_LOADING_STATUS = re.compile(r"\b(?:Carregando|Loading)\s*\.{0,3}\s*$", re.IGNORECASE)
_CV_LOADING_SUBJECT = re.compile(r"perfil|profile|talento|talent|usu[aá]rio|utilizador|user", re.IGNORECASE)
_CV_LOADING_START = re.compile(
    r"^(?:Iniciando\s+gera[cç][aã]o|Starting\s+(?:CV|resume|curriculum|curriculum\s+vitae)\b)",
    re.IGNORECASE,
)
_CV_LOADING_OPENERS = (
    re.compile(r"(?:^|\n)\s*(?:\*\*)?Vou\s+carregar[^\n.]{0,160}perfil[^\n.]{0,120}\.?\s*", re.IGNORECASE),
    re.compile(r"(?:^|\n)\s*(?:\*\*)?I(?:'ll| will)\s+load[^\n.]{0,160}profile[^\n.]{0,120}\.?\s*", re.IGNORECASE),
    re.compile(r"(?:^|\n)\s*(?:\*\*)?Carregando\s+(?:o\s+)?(?:seu\s+|teu\s+)?perfil[^\n.]{0,120}\.?\s*", re.IGNORECASE),
)
_CV_BLANK_INTRO = re.compile(
    r"^(?:Aqui est[aá]\s+o\s+modelo|Here is (?:the|a) (?:recommended )?(?:international )?(?:CV|resume|curriculum)|"
    r"MODELLO DI CURRICULUM|\*{0,2}\s*\[?\s*MODELLO)",
    re.IGNORECASE,
)
_CV_BLANK_PLACEHOLDER = re.compile(
    r"\[(?:Email|E-?mail|Telefone|Phone|LinkedIn|Localiza[cç][aã]o|Location|Data In[ií]cio|Data Fim|"
    r"Start Date|End Date|Breve descri[cç][aã]o|Lista de|Grau|Institui[cç][aã]o|Data de Conclus[aã]o|"
    r"N[ií]vel em cada idioma)[^\]]*\]",
    re.IGNORECASE,
)
_CV_BLANK_SKELETON_LINE = re.compile(
    r"^(?:[-*•]\s*)?(?:\*\*)?(?:Nome Completo|Contato|Contacto|Perfil Profissional\s*\(Resumo\)|"
    r"Compet[eê]ncias|Experi[eê]ncia Profissional|Forma[cç][aã]o Acad[eé]mica|Idiomas)\s*:?\s*(?:\*\*)?\s*(?:\[|$)",
    re.IGNORECASE,
)
_CV_BLANK_JOB_LINE = re.compile(r"Cargo\s*\|\s*Empresa\s*\|\s*\[", re.IGNORECASE)


def strip_cv_loading_narration(text: str) -> str:
    """Drop invented loading panels and blank CV skeletons; fill the real form instead."""
    if not text:
        return text
    kept: list[str] = []
    skipping_blank = False
    for line in text.split("\n"):
        trimmed = line.strip()
        if not trimmed:
            if not skipping_blank:
                kept.append(line)
            continue
        if _CV_LOADING_LINE.match(trimmed):
            continue
        if _CV_LOADING_START.match(trimmed):
            continue
        if _CV_LOADING_STATUS.search(trimmed) and _CV_LOADING_SUBJECT.search(trimmed):
            continue
        if _CV_BLANK_INTRO.match(trimmed) or (
            _CV_BLANK_PLACEHOLDER.search(trimmed) and _CV_BLANK_SKELETON_LINE.match(trimmed)
        ):
            skipping_blank = True
            continue
        if skipping_blank:
            if (
                _CV_BLANK_PLACEHOLDER.search(trimmed)
                or _CV_BLANK_SKELETON_LINE.match(trimmed)
                or _CV_BLANK_JOB_LINE.search(trimmed)
                or re.search(
                    r"Descri[cç][aã]o das responsabilidades|Cursos e Certifica|N[ií]vel em cada idioma",
                    trimmed,
                    re.IGNORECASE,
                )
                or re.match(r"^\(?\s*(?:formato\s+)?Europass", trimmed, re.IGNORECASE)
            ):
                continue
            skipping_blank = False
        if _CV_BLANK_PLACEHOLDER.search(trimmed) and (
            _CV_BLANK_JOB_LINE.search(trimmed) or "|" in trimmed
        ):
            continue
        kept.append(line)
    out = "\n".join(kept)
    for opener in _CV_LOADING_OPENERS:
        out = opener.sub("\n", out)
    return re.sub(r"\n{3,}", "\n\n", out).strip()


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
