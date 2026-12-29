#!/usr/bin/env python3
"""Backfill embeddings for panfilo_regulatory_sections (January 2027).

Reads regulatory sections that have no row in panfilo_regulatory_embeddings,
embeds them with the configured OpenAI-compatible embeddings endpoint, and
upserts the vectors. Idempotent: sections that already have an embedding are
skipped, so re-running after a partial failure is safe.

Run AFTER applying supabase/pending/20261228090000_panfilo_regulatory_embeddings_hnsw.sql
(the HNSW index + panfilo_match_regulatory_sections RPC) and AFTER the Fase 1
runtime is deployed (the adapter calls the RPC; without embeddings it falls
back to lexical search and says so).

Environment (no secrets on the command line):
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — PostgREST access.
  EMBEDDINGS_URL — full /v1/embeddings endpoint.
  EMBEDDINGS_TOKEN — bearer token for the embeddings endpoint.
  EMBEDDINGS_MODEL — e.g. text-embedding-3-small (must be 1536-dim).

Usage:
  python3 backfill-regulatory-embeddings.py [--dry-run] [--batch-size 50] [--limit 0]

Stdlib only — no extra install needed.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request

BATCH_SIZE = 50


def _req(method: str, url: str, headers: dict[str, str], body: bytes | None = None):
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.status, response.read()


def _sb_headers(key: str) -> dict[str, str]:
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def fetch_sections_without_embeddings(base: str, key: str, limit: int) -> list[dict]:
    """Sections (active versions only) missing an embedding row."""
    # Simpler and explicit: list sections, then list existing embeddings and diff.
    url = (
        f"{base}/rest/v1/panfilo_regulatory_sections"
        "?select=id,version_id,heading,body_text"
        "&limit=1000"
    )
    status, raw = _req("GET", url, _sb_headers(key))
    if status >= 400:
        raise RuntimeError(f"sections fetch failed: HTTP {status}")
    sections = json.loads(raw)
    status, raw = _req(
        "GET",
        f"{base}/rest/v1/panfilo_regulatory_embeddings?select=section_id&limit=10000",
        _sb_headers(key),
    )
    if status >= 400:
        raise RuntimeError(f"embeddings fetch failed: HTTP {status}")
    have = {row["section_id"] for row in json.loads(raw)}
    missing = [s for s in sections if s["id"] not in have]
    return missing[:limit] if limit > 0 else missing


def embed_batch(url: str, token: str, model: str, texts: list[str]) -> list[list[float]]:
    body = json.dumps({"input": texts, "model": model}).encode()
    status, raw = _req(
        "POST",
        url,
        {"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        body,
    )
    if status >= 400:
        raise RuntimeError(f"embeddings call failed: HTTP {status}: {raw[:200]!r}")
    data = json.loads(raw)
    rows = sorted(data.get("data") or [], key=lambda r: r.get("index", 0))
    return [row["embedding"] for row in rows]


def upsert_embeddings(base: str, key: str, rows: list[dict]) -> None:
    body = json.dumps(rows).encode()
    status, raw = _req(
        "POST",
        f"{base}/rest/v1/panfilo_regulatory_embeddings?on_conflict=section_id",
        {**_sb_headers(key), "Prefer": "resolution=merge-duplicates"},
        body,
    )
    if status >= 400:
        raise RuntimeError(f"upsert failed: HTTP {status}: {raw[:200]!r}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--batch-size", type=int, default=BATCH_SIZE)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    base = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    emb_url = os.environ.get("EMBEDDINGS_URL", "")
    emb_token = os.environ.get("EMBEDDINGS_TOKEN", "")
    emb_model = os.environ.get("EMBEDDINGS_MODEL", "text-embedding-3-small")
    missing_env = [
        name
        for name, value in [
            ("SUPABASE_URL", base),
            ("SUPABASE_SERVICE_ROLE_KEY", key),
            ("EMBEDDINGS_URL", emb_url),
            ("EMBEDDINGS_TOKEN", emb_token),
        ]
        if not value
    ]
    if missing_env:
        print(f"missing env: {', '.join(missing_env)}", file=sys.stderr)
        return 2

    sections = fetch_sections_without_embeddings(base, key, args.limit)
    print(f"sections without embeddings: {len(sections)}")
    if args.dry_run:
        for section in sections[:10]:
            print(f"  would embed {section['id']} ({(section.get('heading') or '')[:60]})")
        return 0

    done = 0
    for start in range(0, len(sections), args.batch_size):
        batch = sections[start : start + args.batch_size]
        texts = [
            f"{s.get('heading') or ''}\n{s.get('body_text') or ''}"[:8000] for s in batch
        ]
        vectors = embed_batch(emb_url, emb_token, emb_model, texts)
        if len(vectors) != len(batch):
            print(f"embedding count mismatch: {len(vectors)} != {len(batch)}", file=sys.stderr)
            return 1
        upsert_embeddings(
            base,
            key,
            [
                {
                    "section_id": s["id"],
                    "embedding": vector,
                    "model": emb_model,
                }
                for s, vector in zip(batch, vectors)
            ],
        )
        done += len(batch)
        print(f"embedded {done}/{len(sections)}")
    print("done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
