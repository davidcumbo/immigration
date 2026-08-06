-- Post approval queue.
--
-- Every new post lands as 'pending' and stays out of the public feed until an
-- admin approves it. Approving or rejecting notifies the author, optionally with
-- a message written by the admin.
--
-- Existing posts must NOT disappear: the column is added with default 'approved'
-- (so every current row is backfilled as approved), and only afterwards is the
-- default flipped to 'pending' for new inserts.

alter table public.posts
  add column if not exists status text not null default 'approved',
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid,
  add column if not exists moderation_note text;

-- New posts from here on start pending.
alter table public.posts alter column status set default 'pending';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'posts_status_check') then
    alter table public.posts
      add constraint posts_status_check check (status in ('pending', 'approved', 'rejected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'posts_moderation_note_len') then
    alter table public.posts
      add constraint posts_moderation_note_len check (moderation_note is null or char_length(moderation_note) <= 2000);
  end if;
end $$;

-- Drives the admin queue (pending, newest first) and the feed's approved filter.
create index if not exists posts_status_created_at_idx on public.posts (status, created_at desc);

-- Public feed shows approved posts only. Authors still see their own posts while
-- they wait, and admins see everything so the queue is reviewable.
drop policy if exists posts_select_public on public.posts;
create policy posts_select_public
  on public.posts for select
  to anon, authenticated
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or (select public.is_admin())
  );

-- `posts_update_owner` lets an author UPDATE their own row, which without this
-- guard would let them self-approve by writing `status`. Trigger is on plain
-- BEFORE UPDATE (not `OF status`) because a column-scoped trigger only fires when
-- that column appears in the SET list — the exact bypass fixed in the 2026-07-24
-- security hardening pass.
create or replace function public.enforce_post_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Authors never choose their own moderation state.
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
    new.moderation_note := null;
    return new;
  end if;

  -- Non-admin updates cannot touch any moderation field.
  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.moderation_note := old.moderation_note;
  return new;
end;
$$;

revoke all on function public.enforce_post_moderation() from public, anon, authenticated;

drop trigger if exists enforce_post_moderation_trg on public.posts;
create trigger enforce_post_moderation_trg
  before insert or update on public.posts
  for each row execute function public.enforce_post_moderation();

-- Admin action: set the state and tell the author, with an optional message.
create or replace function public.moderate_post(
  p_post_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_business uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select author_id, business_id into v_author, v_business
  from public.posts where id = p_post_id;

  if not found then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  update public.posts
     set status = p_status,
         moderated_at = now(),
         moderated_by = v_uid,
         moderation_note = v_note
   where id = p_post_id;

  if p_status = 'approved' then
    v_title := 'Publicação aprovada';
    v_body := coalesce(v_note, 'A sua publicação foi aprovada e já está visível no feed.');
  elsif p_status = 'rejected' then
    v_title := 'Publicação rejeitada';
    v_body := coalesce(v_note, 'A sua publicação não foi aprovada pela equipa.');
  else
    v_title := 'Publicação em revisão';
    v_body := coalesce(v_note, 'A sua publicação voltou para revisão da equipa.');
  end if;

  -- dedupe_key is UNIQUE, so it carries the moment of the decision: re-moderating
  -- the same post later must produce another notification, not a conflict.
  if v_author is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, dedupe_key)
    values (
      v_author,
      v_business,
      'post_moderation',
      v_title,
      v_body,
      'sent',
      'post_moderation:' || p_post_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('post_id', p_post_id, 'status', p_status, 'notified', v_author is not null);
end;
$$;

revoke all on function public.moderate_post(uuid, text, text) from public, anon;
grant execute on function public.moderate_post(uuid, text, text) to authenticated;
