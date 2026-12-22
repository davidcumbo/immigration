-- One appeal per account. The member writes why; staff see it on the moderation queue.

create table if not exists public.trust_appeals (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 8 and 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decision_note text
);

alter table public.trust_appeals enable row level security;
revoke all on public.trust_appeals from public, anon, authenticated;
grant select on public.trust_appeals to authenticated;
grant select, insert, update, delete on public.trust_appeals to service_role;

drop policy if exists trust_appeals_select_own on public.trust_appeals;
create policy trust_appeals_select_own on public.trust_appeals
  for select to authenticated
  using (user_id = (select auth.uid()) or coalesce((select public.is_admin()), false));

create or replace function public.trust_submit_appeal(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in required.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;
  if v_reason is null or char_length(v_reason) < 8 or char_length(v_reason) > 500 then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Write a short reason for the appeal.","hint":"appeal_reason"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if exists (select 1 from public.trust_appeals a where a.user_id = v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"409","message":"This account already used its appeal.","hint":"appeal_used"}',
      detail  = '{"status":409,"headers":{}}';
  end if;

  insert into public.trust_appeals (user_id, reason) values (v_uid, v_reason);
  insert into public.moderation_queue (content_type, content_id, reason, status)
  values ('appeal', v_uid, v_reason, 'pending');

  return jsonb_build_object('status', 'pending');
end;
$$;

revoke all on function public.trust_submit_appeal(text) from public, anon;
grant execute on function public.trust_submit_appeal(text) to authenticated;
