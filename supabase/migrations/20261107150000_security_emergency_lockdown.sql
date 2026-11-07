-- Emergency lockdown of four privilege gaps found in the 2026-11-07 production audit. Each one was
-- reproduced against the live catalog (grants, policies and function bodies), and none of them shows
-- signs of use: no usage was ever refunded twice, no profile carries role 'admin' outside user_roles,
-- and the only self-assigned leadership row is the administrator's own revoked backfill.
--
-- 1. AI refunds. refund_ai_usage() and refund_ai_credits() were executable by every signed-in member.
--    Members can read their own ai_usage_events and ai_credit_transactions, so anyone could hand any
--    of their own usages back after a successful answer — and refund_ai_credits() never checked that a
--    usage had already been refunded, so the same purchase-backed credits could be restored again and
--    again. Both are now closed to clients. refund_ai_credits() also refuses a second refund of the
--    same usage, whoever calls it. The Worker's best-effort refund of a failed upstream call (worker/
--    index.ts refundUsage) is answered with "permission denied" until it moves to a refund bound to a
--    secret only the Worker holds; a failed call then costs the member its unit, never the platform.
--
-- 2. profiles. authenticated held INSERT and DELETE on public.profiles, and the guard on privileged
--    columns (enforce_admin_status_changes) runs on UPDATE only. A member could delete their own row
--    and insert it again with role 'admin' or platform_role 'leader', which several legacy policies
--    trust, and lift their own ban the same way. Rows are created only by handle_new_user*() and
--    removed only by account_delete_self() / worker_manage_user(), all SECURITY DEFINER, so no client
--    needs either privilege. The legacy policies that read profiles.role now read user_roles through
--    is_admin(), the platform's single source for that question (the one administrator is in both).
--
-- 3. Chat rows. direct_messages, admin_user_messages and messages were updatable column by column,
--    so a receiver could rewrite a message's sender_id and content, and a group author could attribute
--    a message to another member. The only client update is marking a conversation read
--    (src/pages/MessagesPage.tsx); it keeps working through a column grant on is_read. Nothing updates
--    group messages. Deletes are unchanged.
--
-- 4. Comments. comments_story_insert_visibility was created PERMISSIVE, so it was OR'ed with the
--    author check and let any member post a comment under another member's author_id. It and its read
--    twin are RESTRICTIVE, as intended (they mirror comments_short_insert_visibility).
--
-- ROLLBACK: none is planned — every step only removes access no legitimate caller uses. The admin
-- policies keep their meaning (is_admin() and profiles.role = 'admin' name the same single account),
-- and the comment policies keep their predicates, now combined with AND as designed.

set local lock_timeout = '5s';

-- 1. AI refunds ---------------------------------------------------------------------------------

create or replace function public.refund_ai_credits(p_transaction_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
    v_user_id uuid;
    v_amount int;
    v_refund_amount int;
    v_new_balance int;
    v_refund_id uuid;
begin
    v_user_id := auth.uid();
    if v_user_id is null then
        raise exception 'Não autorizado.' using errcode = '42501';
    end if;

    select amount into v_amount
    from public.ai_credit_transactions
    where id = p_transaction_id and user_id = v_user_id and type = 'usage'
    for update;

    if not found then
        raise exception 'Transação de uso não encontrada.' using errcode = 'P0002';
    end if;

    -- A usage is refunded at most once: the row lock above serialises concurrent attempts.
    if exists (
        select 1 from public.ai_credit_transactions r
        where r.related_transaction_id = p_transaction_id and r.type = 'refund'
    ) then
        raise exception 'Esta utilização já foi devolvida.' using errcode = 'P0001';
    end if;

    v_refund_amount := abs(v_amount);

    perform 1 from public.ai_credit_wallets where id = v_user_id for update;

    update public.ai_credit_wallets
    set balance = balance + v_refund_amount
    where id = v_user_id
    returning balance into v_new_balance;

    insert into public.ai_credit_transactions (user_id, type, amount, balance_after, related_transaction_id, reason, actor_id)
    values (v_user_id, 'refund', v_refund_amount, v_new_balance, p_transaction_id, p_reason, v_user_id)
    returning id into v_refund_id;

    return jsonb_build_object('success', true, 'new_balance', v_new_balance, 'refund_transaction_id', v_refund_id);
end;
$function$;

revoke all on function public.refund_ai_credits(uuid, text) from public, anon, authenticated;
revoke all on function public.refund_ai_usage(uuid, text) from public, anon, authenticated;

-- 2. profiles -----------------------------------------------------------------------------------

revoke insert, delete, truncate, references, trigger, maintain on table public.profiles from anon, authenticated;

alter policy accommodation_photos_delete_admin on public.accommodation_photos
  using ((select public.is_admin()));
alter policy accommodation_photos_select_admin on public.accommodation_photos
  using ((select public.is_admin()));
alter policy "Admins can view all activation requests" on public.activation_requests
  using ((select public.is_admin()));
alter policy "Admins can update activation requests" on public.activation_requests
  using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Admins can manage community groups" on public.community_groups
  using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy reports_select_admin on public.reports
  using ((select public.is_admin()));
alter policy reports_update_admin on public.reports
  using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy reviews_admin_all on public.reviews
  using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy scholarships_admin_full_access on public.scholarships
  using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy stories_admin_insert_authenticated on public.stories
  with check ((user_id = (select auth.uid())) and (select public.is_admin()));

-- 3. Chat rows ----------------------------------------------------------------------------------

revoke update on table public.direct_messages from anon, authenticated;
revoke update on table public.admin_user_messages from anon, authenticated;
revoke update on table public.messages from anon, authenticated;
grant update (is_read) on public.direct_messages to authenticated;
grant update (is_read) on public.admin_user_messages to authenticated;

-- 4. Comments -----------------------------------------------------------------------------------

drop policy if exists comments_story_insert_visibility on public.comments;
create policy comments_story_insert_visibility on public.comments
  as restrictive for insert to anon, authenticated
  with check (
    story_id is null
    or exists (select 1 from public.turismo_posts tp where tp.id = comments.story_id and tp.expires_at > now())
  );

drop policy if exists comments_story_visibility on public.comments;
create policy comments_story_visibility on public.comments
  as restrictive for select to anon, authenticated
  using (
    story_id is null
    or exists (select 1 from public.turismo_posts tp where tp.id = comments.story_id and tp.expires_at > now())
  );

-- Self-check: the migration aborts unless every gap is closed.
do $check$
begin
  if has_function_privilege('authenticated', 'public.refund_ai_usage(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.refund_ai_credits(uuid,text)', 'execute') then
    raise exception 'lockdown: AI refunds are still executable by clients';
  end if;
  if has_table_privilege('authenticated', 'public.profiles', 'insert')
     or has_table_privilege('authenticated', 'public.profiles', 'delete') then
    raise exception 'lockdown: profiles still accept client insert/delete';
  end if;
  if has_column_privilege('authenticated', 'public.direct_messages', 'sender_id', 'update')
     or has_column_privilege('authenticated', 'public.messages', 'sender_id', 'update')
     or has_column_privilege('authenticated', 'public.admin_user_messages', 'receiver_id', 'update') then
    raise exception 'lockdown: chat rows are still rewritable';
  end if;
  if not has_column_privilege('authenticated', 'public.direct_messages', 'is_read', 'update') then
    raise exception 'lockdown: marking a conversation read would break';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'comments'
             and policyname in ('comments_story_insert_visibility', 'comments_story_visibility')
             and permissive <> 'RESTRICTIVE') then
    raise exception 'lockdown: story comment policies are still permissive';
  end if;
end
$check$;
