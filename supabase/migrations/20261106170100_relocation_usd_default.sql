-- The platform's currency is the US dollar (owner, 2026-11-06: "moeda deve ser em dólar").
--
-- Two relocation functions still fell back to the euro when a row carried no currency:
--   journey_budget_item_upsert(jsonb, text) — a budget item sent without a currency;
--   relocation_dashboard_v1()               — expenses without a currency, when it totals them.
-- Both now fall back to USD. Nothing else in them changes: the live definition is read, its 'EUR' literals (1 and 2)
-- are replaced, and it is re-created in place (CREATE OR REPLACE keeps its grants). There were no expenses at all when
-- this was written, so no total changes meaning. The client always sends a currency (now USD by default too).
--
-- Refuses to run on a definition other than the one it was written against; a second run finds no 'EUR' and does
-- nothing.
--
-- ROLLBACK (as postgres): the same block with 'USD' and 'EUR' swapped, guarded by the new definitions' md5.
-- Rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $usd$
declare
  r record;
  v_def text;
  v_eur integer;
begin
  for r in
    select * from (values
      ('public.journey_budget_item_upsert(jsonb, text)', '27b048433e363366788aca90e11ea2e9', 1),
      ('public.relocation_dashboard_v1()', '4c8b4bd6ea1808778bcfd933c1dcbb2f', 2)
    ) as t(fn, md5_before, eur_before)
  loop
    if to_regprocedure(r.fn) is null then
      raise exception 'refusing: % does not exist', r.fn;
    end if;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    v_eur := (length(v_def) - length(replace(v_def, '''EUR''', ''))) / length('''EUR''');
    continue when v_eur = 0;
    if md5(v_def) <> r.md5_before or v_eur <> r.eur_before then
      raise exception 'refusing to replace it: % is not the definition this migration was written against (md5 %, % EUR)', r.fn, md5(v_def), v_eur;
    end if;
    execute replace(v_def, '''EUR''', '''USD''');
  end loop;
end
$usd$;
