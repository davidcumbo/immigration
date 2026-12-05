-- Destinos: members can Guardar a country into Guardados / collections.
-- country_code is the ISO 3166-1 alpha-2 (not a uuid target). Journey saves
-- were removed earlier; this constraint rewrite also drops journey from the
-- item_type check if it was still listed after the column went.

alter table public.saved_items
  add column if not exists country_code text;

alter table public.saved_items drop constraint if exists saved_items_country_code_check;
alter table public.saved_items
  add constraint saved_items_country_code_check
    check (country_code is null or country_code ~ '^[A-Z]{2}$');

create unique index if not exists idx_unique_user_country
  on public.saved_items (user_id, country_code) where country_code is not null;
create index if not exists idx_saved_items_country_code
  on public.saved_items (country_code) where country_code is not null;

alter table public.saved_items drop constraint if exists saved_items_item_type_check;
alter table public.saved_items drop constraint if exists single_item_check;

alter table public.saved_items
  add constraint saved_items_item_type_check
    check (item_type in (
      'post', 'job', 'accommodation', 'message', 'direct_message',
      'short', 'market_item', 'country'
    )),
  add constraint single_item_check check (
    (post_id is not null)::int
    + (job_id is not null)::int
    + (accommodation_id is not null)::int
    + (message_id is not null)::int
    + (direct_message_id is not null)::int
    + (short_id is not null)::int
    + (market_item_id is not null)::int
    + (country_code is not null)::int = 1
    and case item_type
      when 'post' then post_id is not null
      when 'job' then job_id is not null
      when 'accommodation' then accommodation_id is not null
      when 'message' then message_id is not null
      when 'direct_message' then direct_message_id is not null
      when 'short' then short_id is not null
      when 'market_item' then market_item_id is not null
      when 'country' then country_code is not null
      else false
    end
  );
