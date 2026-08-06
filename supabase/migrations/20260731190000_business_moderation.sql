-- Business page approval, refactored onto the same pattern as post moderation
-- (moderate_post / posts_select_public), so both live in one admin screen.
--
-- REAL GAP FIXED HERE: `business_select_public` was `USING (true)` for every
-- client role — a brand-new business created by `enforce_business_moderation`
-- as status='pending' was fully public (SpecialistsPage/BusinessPage select '*'
-- with no status filter and rely entirely on RLS). Approval existed in the admin
-- UI, but nothing ever hid the unapproved page from the public in the meantime.

drop policy if exists business_select_public on public.business_profiles;
create policy business_select_public
  on public.business_profiles for select
  to anon, authenticated
  using (
    status = 'active'
    or owner_id = (select auth.uid())
    or (select public.is_admin())
  );

-- Admin decision + owner notification + audit, in one place — mirrors moderate_post.
create or replace function public.moderate_business(
  p_business_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id into v_owner from public.business_profiles where id = p_business_id;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;

  update public.business_profiles
     set status = p_status,
         is_verified = (p_status = 'active'),
         admin_message = v_note,
         updated_at = now()
   where id = p_business_id;

  if p_status = 'active' then
    v_title := 'Página de negócio aprovada';
    v_body := coalesce(v_note, 'A sua página de negócio foi aprovada e já está visível na plataforma.');
  elsif p_status = 'rejected' then
    v_title := 'Página de negócio rejeitada';
    v_body := coalesce(v_note, 'A sua página de negócio não foi aprovada pela equipa.');
  else
    v_title := 'Página de negócio em revisão';
    v_body := coalesce(v_note, 'A sua página de negócio voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, dedupe_key)
    values (
      v_owner,
      p_business_id,
      'business_moderation',
      v_title,
      v_body,
      'sent',
      'business_moderation:' || p_business_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('business_id', p_business_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

revoke all on function public.moderate_business(uuid, text, text) from public, anon;
grant execute on function public.moderate_business(uuid, text, text) to authenticated;
