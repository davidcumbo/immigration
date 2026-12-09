-- E-mail has its own channel control: notification_wanted(…, 'email') reads
-- email_enabled + muted categories (Settings › Notificações › e-mail). The
-- batch already asked; gate the sender itself so every e-mail leaves only
-- through that same path (same idea as push_announce_notification).

create or replace function public.dispatch_notification_email(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_key text;
  v_row record;
  v_rendered record;
  v_claimed uuid;
  v_user uuid;
  v_type text;
begin
  update public.notifications
  set email_status = 'sending'
  where id = p_notification_id and email_status = 'pending'
  returning id into v_claimed;

  if v_claimed is null then
    return;
  end if;

  select n.user_id, n.type into v_user, v_type
  from public.notifications n
  where n.id = p_notification_id;

  -- Same control path as the batch: email_enabled + muted categories.
  if v_user is null or not public.notification_wanted(v_user, v_type, 'email') then
    update public.notifications set email_status = 'skip' where id = p_notification_id;
    return;
  end if;

  select decrypted_secret into v_key
  from vault.decrypted_secrets where name = 'resend_api_key';

  select n.id, n.email_params, n.link_path, p.email as recipient_email,
         coalesce(n.email_params->>'lang', p.preferred_language) as lang
  into v_row
  from public.notifications n
  join public.profiles p on p.id = n.user_id
  where n.id = p_notification_id;

  if v_key is null or v_row.recipient_email is null or v_row.email_params is null then
    update public.notifications set email_status = 'failed' where id = p_notification_id;
    return;
  end if;

  select * into v_rendered
  from public.render_notification_email(v_row.email_params->>'kind', v_row.lang, v_row.email_params);

  if v_rendered.subject is null then
    update public.notifications set email_status = 'failed' where id = p_notification_id;
    return;
  end if;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'from', 'HIMMIH <noreply@immitrip.com>',
      'to', jsonb_build_array(v_row.recipient_email),
      'subject', replace(replace(v_rendered.subject, E'\r', ' '), E'\n', ' '),
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || public.html_escape(v_rendered.body) || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com' || public.html_escape(case when v_row.link_path ~ '^/([^/\\]|$)' then v_row.link_path else '/notifications' end) || '" style="color:#0f766e">' || public.html_escape(v_rendered.cta_text) || '</a></p>' ||
        '</div>'
    )
  );

  update public.notifications
  set email_status = 'sent', email_sent_at = now()
  where id = p_notification_id;
exception when others then
  update public.notifications set email_status = 'failed' where id = p_notification_id;
end;
$function$;

revoke all on function public.dispatch_notification_email(uuid) from public, anon, authenticated;
grant execute on function public.dispatch_notification_email(uuid) to service_role;

comment on function public.dispatch_notification_email(uuid) is
  'Sends one pending notification by e-mail (Resend) only when notification_wanted(user, type, ''email'') — Settings › e-mail / email_enabled + muted categories. Marks skip when the member declined; otherwise sent/failed. Service role only.';

do $$
declare
  v_src text;
begin
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.dispatch_notification_email(uuid)'::regprocedure;
  if v_src is null or v_src !~ 'notification_wanted' or v_src !~ '''email''' then
    raise exception 'dispatch_notification_email must gate on notification_wanted(…, email)';
  end if;
end $$;
