-- Platform rebrand: IMMIGRATION7 -> IMMIH. UI/copy in the frontend was already
-- renamed in source; this migration catches the two places the old name lives in
-- data rather than code:
--   1. journey_ai_instructions.content — Panfilo.ai's own system-prompt text, which
--      it reads back verbatim into conversations (getBrainInstructions()).
--   2. immigration_news.source_name — the default label shown under aggregated news
--      items, plus backfilling any existing rows that already used the old default.
-- Purely additive/corrective text updates: no schema change, no data loss.

UPDATE public.journey_ai_instructions
SET content = replace(replace(content, 'IMMIGRATION7', 'IMMIH'), 'Immigration7', 'IMMIH'),
    updated_at = now()
WHERE content LIKE '%IMMIGRATION7%' OR content LIKE '%Immigration7%';

ALTER TABLE public.immigration_news
  ALTER COLUMN source_name SET DEFAULT 'IMMIH News';

UPDATE public.immigration_news
SET source_name = 'IMMIH News'
WHERE source_name = 'IMMIGRATION7 News';
