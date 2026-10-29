-- Modo PANFILO.ai, phase 1: the one-time notice to the specialists, in the app.
--
-- WHY. Every specialist with an active page is told that Modo Panfilo.ai is on for their page, that
-- it is for verified specialists, and where to switch it off, choose the formats, limit or pause it
-- (the owner approved the text, 2026-10-29). In the app only: the platform has no way to stop e-mails
-- yet (the owner, 2026-10-25), so none is sent.
--
-- WHAT. panfilo_mode_intro_queue(p_send_at): one notification per active page whose owner is not
-- blocked, in the owner's language (preferred_language, then language, else Portuguese), with
-- email_status 'skip' (dispatch_pending_notification_emails never picks it), visible from p_send_at
-- (the members' read policy hides a row until scheduled_for), linking the Hub section. One row per
-- page for ever (dedupe_key), and one ledger row each. Only postgres may call it — the SQL editor or
-- the Management API, by hand, after the frontend that knows the section is live
-- (docs/runbooks/panfilo-mode.md). This migration itself queues nothing.
--
-- ROLLBACK (as postgres):
--   drop function if exists public.panfilo_mode_intro_queue(timestamptz);
--   delete from public.notifications where type = 'panfilo_mode_intro';   -- recalls the notice
--   delete from supabase_migrations.schema_migrations where version = '20261029101000';

set local lock_timeout = '5s';

create or replace function public.panfilo_mode_intro_queue(p_send_at timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  if p_send_at < now() - interval '1 minute' then
    raise exception 'p_send_at is in the past' using errcode = '22023';
  end if;
  with recipients as (
    select bp.id as business_id, bp.owner_id,
           case when coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), '')) in ('en', 'pt', 'fr', 'es')
                then coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), ''))
                else 'pt' end as lang
      from public.business_profiles bp
      join public.profiles p on p.id = bp.owner_id
     where bp.status = 'active'
       and not public.business_account_blocked(bp.owner_id)
  ), ins as (
    insert into public.notifications (user_id, business_id, type, title, content, status, scheduled_for, dedupe_key, email_status, link_path)
    select r.owner_id, r.business_id, 'panfilo_mode_intro',
           case r.lang
             when 'en' then 'Modo Panfilo.ai: on for your page'
             when 'fr' then 'Modo Panfilo.ai : activé sur votre page'
             when 'es' then 'Modo Panfilo.ai: activado en su página'
             else 'Modo Panfilo.ai: ligado na sua página'
           end,
           case r.lang
             when 'en' then 'Panfilo.ai will be able to ask you for proposals for cases that need a human specialist: services the platform does not list, document reviews and legal cases. Modo Panfilo.ai is available only to verified specialists and comes on by default. In your professional dashboard, under Panfilo.ai, you can switch it off, choose the formats, limit the requests per week or pause it. Requests begin as soon as the feature is ready.'
             when 'fr' then 'Panfilo.ai pourra vous demander des propositions pour des cas qui demandent un spécialiste humain : des services que la plateforme ne propose pas, l''analyse de documents et des cas juridiques. Le Modo Panfilo.ai est disponible uniquement pour les spécialistes vérifiés et il est activé par défaut. Dans votre tableau de bord professionnel, sous Panfilo.ai, vous pouvez le désactiver, choisir les formats, limiter les demandes par semaine ou le mettre en pause. Les demandes commencent dès que la fonctionnalité est prête.'
             when 'es' then 'Panfilo.ai podrá pedirle propuestas para casos que necesitan un especialista humano: servicios que la plataforma no ofrece, análisis de documentos y casos jurídicos. El Modo Panfilo.ai está disponible solo para especialistas verificados y viene activado por defecto. En su panel profesional, en Panfilo.ai, puede desactivarlo, elegir los formatos, limitar las solicitudes por semana o pausarlo. Las solicitudes empiezan en cuanto la funcionalidad esté lista.'
             else 'O Panfilo.ai vai poder pedir-lhe propostas para casos que precisam de um especialista humano: serviços que não existem na plataforma, análise de documentos e casos jurídicos. O Modo Panfilo.ai está disponível apenas para especialistas verificados e vem ligado por defeito. No seu painel profissional, em Panfilo.ai, pode desligá-lo, escolher os formatos, limitar os pedidos por semana ou pausá-lo. Os pedidos começam assim que a funcionalidade estiver pronta.'
           end,
           'pending', p_send_at, 'panfilo_mode_intro:' || r.business_id::text, 'skip', '/dashboard?section=panfilo'
      from recipients r
    on conflict (dedupe_key) do nothing
    returning business_id, user_id
  ), logged as (
    insert into public.panfilo_mode_events (business_id, actor_id, actor_kind, action, after)
    select i.business_id, null, 'system', 'intro_notice_queued', jsonb_build_object('user_id', i.user_id, 'scheduled_for', p_send_at)
      from ins i
    returning 1
  )
  select count(*) into v_count from logged;
  return v_count;
end;
$$;
-- postgres alone: not the Worker's service role, not a member, nobody.
revoke all on function public.panfilo_mode_intro_queue(timestamptz) from public, anon, authenticated, service_role;

do $check$
declare
  v_callers text[];
begin
  select array_agg(distinct coalesce(r.rolname::text, 'public') order by coalesce(r.rolname::text, 'public'))
    into v_callers
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = 'public.panfilo_mode_intro_queue(timestamptz)'::regprocedure and a.privilege_type = 'EXECUTE';
  if v_callers is distinct from array['postgres'] then
    raise exception 'panfilo_mode_intro_queue may be called by %, not by postgres alone', v_callers;
  end if;
end
$check$;

notify pgrst, 'reload schema';
