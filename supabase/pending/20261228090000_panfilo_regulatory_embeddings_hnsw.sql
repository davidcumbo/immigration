-- Fase 1 (Panfilo agent) — real vector RAG over the regulatory corpus.
-- PENDING: do NOT apply before January 2027. Apply together with the
-- Fase 1 runtime code (apps/ai), then run
-- supabase/pending/backfill-regulatory-embeddings.py to fill the table.
--
-- What was wrong: panfilo_regulatory_embeddings had no vector index at all,
-- so similarity search would have been a sequential scan, and no RPC existed
-- for it — the adapter did lexical substring matching instead.
-- This migration adds the HNSW index (cosine) and the match RPC the new
-- VectorRegulationSearch adapter calls. No data is changed; the backfill
-- script fills embeddings afterwards (it is idempotent and skips sections
-- that already have one).

create extension if not exists "vector";

create index if not exists panfilo_regulatory_embeddings_embedding_hnsw_idx
  on panfilo_regulatory_embeddings
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- Similarity search over ACTIVE versions only. The caller enriches the
-- returned section ids (sources/versions/body) through PostgREST.
create or replace function public.panfilo_match_regulatory_sections(
  query_embedding vector(1536),
  match_count int default 8,
  p_jurisdiction text default null
)
returns table (
  section_id uuid,
  similarity float
)
language sql
stable
as $$
  select
    e.section_id,
    1 - (e.embedding <=> query_embedding) as similarity
  from panfilo_regulatory_embeddings e
  join panfilo_regulatory_sections s on s.id = e.section_id
  join panfilo_regulatory_versions v on v.id = s.version_id
  join panfilo_regulatory_sources src on src.id = v.source_id
  where v.status = 'active'
    and (p_jurisdiction is null or src.country ilike '%' || p_jurisdiction || '%')
  order by e.embedding <=> query_embedding
  limit greatest(match_count, 1);
$$;

revoke all on function public.panfilo_match_regulatory_sections(vector, int, text)
  from public, anon;
grant execute on function public.panfilo_match_regulatory_sections(vector, int, text)
  to authenticated, service_role;

comment on function public.panfilo_match_regulatory_sections(vector, int, text) is
  'Fase 1: HNSW similarity search for the Panfilo vector RAG. Active versions only.';
