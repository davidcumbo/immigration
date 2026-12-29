"""Render Markdown to PDF / DOCX with the standard library only (Fase 2).

No new dependencies: the runtime image stays slim and the artefact loop
works offline in tests. Layout is deliberately plain (headings, paragraphs,
bullets, simple tables as text rows) — design polish belongs to a later
iteration, correctness of content first.

- PDF: minimal PDF 1.4 writer, Helvetica, word-wrapped lines, one column.
- DOCX: minimal OOXML package (word/document.xml + content types + rels).
"""

from __future__ import annotations

import re
import zipfile
from io import BytesIO
from xml.sax.saxutils import escape as xml_escape

from .models import ArtifactFormat

_PDF_PAGE_W, _PDF_PAGE_H = 595, 842  # A4 in points
_PDF_MARGIN = 56
_PDF_LINE_H = 15


def markdown_to_lines(markdown: str) -> list[tuple[str, int]]:
    """Flatten Markdown to (text, size) lines. size 16/13 = heading, 11 = body."""
    out: list[tuple[str, int]] = []
    for raw in markdown.splitlines():
        line = raw.strip()
        if not line:
            out.append(("", 11))
            continue
        if line.startswith("# "):
            out.append((line[2:].strip(), 16))
        elif line.startswith("## "):
            out.append((line[3:].strip(), 13))
        elif line.startswith("### "):
            out.append((line[4:].strip(), 13))
        elif line.startswith("- "):
            out.append(("•  " + line[2:].strip(), 11))
        elif line.startswith("|"):
            cells = [c.strip() for c in line.strip("|").split("|")]
            if set(cells) <= {"", "---"}:
                continue
            out.append(("  |  ".join(cells), 11))
        else:
            out.append((re.sub(r"[*_`]", "", line), 11))
    return out


def _wrap(text: str, max_chars: int) -> list[str]:
    if len(text) <= max_chars:
        return [text]
    words, lines, cur = text.split(), [], ""
    for word in words:
        if len(cur) + len(word) + 1 > max_chars:
            lines.append(cur)
            cur = word
        else:
            cur = f"{cur} {word}".strip()
    if cur:
        lines.append(cur)
    return lines or [""]


def _pdf_escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
        .encode("latin-1", "replace")
        .decode("latin-1")
    )


def render_pdf(markdown: str, title: str) -> bytes:
    """Minimal valid PDF 1.4. Deterministic; no external fonts or libs.

    Each line is placed with an absolute text matrix (``Tm``), one page.
    Artefacts are short by design; longer input is truncated with a note
    and the caller can request DOCX for the full text (pagination is a
    later iteration, not a silent mis-render).
    """
    lines: list[tuple[str, int]] = []
    for text, size in markdown_to_lines(markdown):
        max_chars = 95 if size <= 11 else 65
        for wrapped in _wrap(text, max_chars):
            lines.append((wrapped, size))
    max_lines = 48
    truncated = len(lines) > max_lines
    lines = lines[:max_lines]
    if truncated:
        lines.append(("(documento completo disponível em DOCX)", 11))

    content: list[str] = []
    y = _PDF_PAGE_H - _PDF_MARGIN
    for text, size in lines:
        content.append(
            f"BT /F1 {size} Tf 1 0 0 1 {_PDF_MARGIN} {y} Tm "
            f"({_pdf_escape(text)}) Tj ET"
        )
        y -= _PDF_LINE_H
    stream = "\n".join(content).encode("latin-1", "replace")

    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{i} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref_pos = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n".encode()
    pdf += b"0000000000 65535 f \n"
    for off in offsets[1:]:
        pdf += f"{off:010d} 00000 n \n".encode()
    pdf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n"
    ).encode()
    return bytes(pdf)


def _docx_paragraph(text: str, style: str | None = None) -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return (
        f"<w:p>{ppr}<w:r><w:t xml:space=\"preserve\">"
        f"{xml_escape(text)}</w:t></w:r></w:p>"
    )


def render_docx(markdown: str, title: str) -> bytes:
    """Minimal valid .docx (OOXML) built with zipfile + XML only."""
    body: list[str] = [_docx_paragraph(title, "Title")]
    for text, size in markdown_to_lines(markdown):
        if not text:
            body.append("<w:p/>")
        elif size == 16:
            body.append(_docx_paragraph(text, "Heading1"))
        elif size == 13:
            body.append(_docx_paragraph(text, "Heading2"))
        else:
            body.append(_docx_paragraph(text))
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>" + "".join(body) + "</w:body></w:document>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", document_xml)
    return buf.getvalue()


def render_artifact(markdown: str, title: str, fmt: ArtifactFormat) -> tuple[bytes, str]:
    """Render to bytes + MIME type."""
    if fmt is ArtifactFormat.PDF:
        return render_pdf(markdown, title), "application/pdf"
    if fmt is ArtifactFormat.DOCX:
        return render_docx(markdown, title), (
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        )
    raise ValueError(f"unsupported format: {fmt}")
