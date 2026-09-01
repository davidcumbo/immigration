-- Add covering indexes for foreign keys flagged by the Supabase performance
-- advisor as unindexed_foreign_keys. Mirrors the same fix already applied on
-- the sibling "The Kubiko" project (20260618_add_covering_indexes_for_fks.sql),
-- scoped to this project's actual unindexed FKs.
create index if not exists idx_financial_exchange_rates_quote_currency
  on public.financial_exchange_rates (quote_currency);

create index if not exists idx_saved_items_journey_id
  on public.saved_items (journey_id);

create index if not exists idx_turismo_post_views_viewer_id
  on public.turismo_post_views (viewer_id);
