-- Comment dislike desired-state toggles for the Worker social pipeline.
-- Like and dislike clear each other so a refresh matches the sheet.

create or replace function public.social_apply_desired_state(
  p_user_id uuid,
  p_kind text,
  p_entity_id uuid,
  p_desired boolean,
  p_message_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_kind text := lower(coalesce(p_kind, ''));
  v_receipt uuid;
begin
  if p_user_id is null or p_entity_id is null or p_desired is null then
    return jsonb_build_object('status', 'failed', 'reason', 'args');
  end if;

  if p_message_id is not null then
    insert into public.social_toggle_receipts(message_id) values (p_message_id)
    on conflict (message_id) do nothing
    returning message_id into v_receipt;
    if v_receipt is null then
      return jsonb_build_object('status', 'duplicate');
    end if;
  end if;

  if p_desired and v_kind in ('save', 'follow', 'shortlike', 'shortsave') then
    if exists (
      select 1 from public.compliance_demands d
      where d.user_id = p_user_id and d.status = 'pending'
      limit 1
    ) then
      return jsonb_build_object('status', 'forbidden', 'reason', 'compliance');
    end if;
  end if;

  case v_kind
    when 'stamp' then
      if p_desired then
        insert into public.stamps(post_id, author_id) values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.stamps where post_id = p_entity_id and author_id = p_user_id;
      end if;
    when 'repost' then
      if p_desired then
        insert into public.reposts(post_id, author_id) values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.reposts where post_id = p_entity_id and author_id = p_user_id;
      end if;
    when 'save' then
      if p_desired then
        insert into public.saved_items(post_id, user_id, item_type)
        values (p_entity_id, p_user_id, 'post')
        on conflict do nothing;
      else
        delete from public.saved_items
        where post_id = p_entity_id and user_id = p_user_id and item_type = 'post';
      end if;
    when 'follow' then
      if p_desired then
        insert into public.business_followers(business_id, user_id)
        values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.business_followers
        where business_id = p_entity_id and user_id = p_user_id;
      end if;
    when 'shortlike' then
      if p_desired then
        insert into public.short_likes(short_id, user_id) values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.short_likes where short_id = p_entity_id and user_id = p_user_id;
      end if;
    when 'shortsave' then
      if p_desired then
        insert into public.saved_items(short_id, user_id, item_type)
        values (p_entity_id, p_user_id, 'short')
        on conflict do nothing;
      else
        delete from public.saved_items
        where short_id = p_entity_id and user_id = p_user_id and item_type = 'short';
      end if;
    when 'commentlike' then
      if p_desired then
        delete from public.comment_dislikes
        where comment_id = p_entity_id and author_id = p_user_id;
        insert into public.comment_likes(comment_id, author_id) values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.comment_likes where comment_id = p_entity_id and author_id = p_user_id;
      end if;
    when 'journeycommentlike' then
      if p_desired then
        delete from public.turismo_journey_comment_dislikes
        where comment_id = p_entity_id and author_id = p_user_id;
        insert into public.turismo_journey_comment_likes(comment_id, author_id)
        values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.turismo_journey_comment_likes
        where comment_id = p_entity_id and author_id = p_user_id;
      end if;
    when 'commentdislike' then
      if p_desired then
        delete from public.comment_likes
        where comment_id = p_entity_id and author_id = p_user_id;
        insert into public.comment_dislikes(comment_id, author_id) values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.comment_dislikes where comment_id = p_entity_id and author_id = p_user_id;
      end if;
    when 'journeycommentdislike' then
      if p_desired then
        delete from public.turismo_journey_comment_likes
        where comment_id = p_entity_id and author_id = p_user_id;
        insert into public.turismo_journey_comment_dislikes(comment_id, author_id)
        values (p_entity_id, p_user_id)
        on conflict do nothing;
      else
        delete from public.turismo_journey_comment_dislikes
        where comment_id = p_entity_id and author_id = p_user_id;
      end if;
    else
      return jsonb_build_object('status', 'failed', 'reason', 'kind');
  end case;

  return jsonb_build_object('status', 'applied', 'state', p_desired);
exception
  when others then
    return jsonb_build_object('status', 'failed', 'reason', SQLSTATE);
end;
$function$;

revoke all on function public.social_apply_desired_state(uuid, text, uuid, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.social_apply_desired_state(uuid, text, uuid, boolean, uuid)
  to service_role;

comment on function public.social_apply_desired_state(uuid, text, uuid, boolean, uuid) is
  'Applies one social desired-state write for the Worker social-toggles queue. service_role only. Comment like/dislike clear each other.';
