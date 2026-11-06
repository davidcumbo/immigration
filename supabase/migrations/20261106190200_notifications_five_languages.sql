-- HIMMIH — every notification and e-mail the database writes, in the reader's language
-- (owner, 2026-11-06: "Ponha tudo nas 5 línguas: as notificações e os e-mails escritos pela base
-- de dados").
--
-- Before this migration 19 of the 24 functions that write a notification wrote it in Portuguese for
-- everyone, and the five that choose a language (bookings and events through
-- render_notification_email, the Panfilo.ai requests, the Modo Panfilo.ai notices, the specialist
-- verification) knew pt/en/fr/es only, falling back to Portuguese for Kiswahili.
--
--   1. notification_translations: every Portuguese template the database writes, by notification
--      type, as an anchored pattern, with the same message in en/fr/es/sw (Kiswahili only for the
--      producers that already write en/fr/es). The parts that are data — a name, a reference, a
--      date, an amount, a staff note — are captured and carried over as they are.
--   2. aa_notifications_localize: BEFORE INSERT on notifications. For a reader whose language is
--      en/fr/es/sw it rewrites the title and the content with the first pattern of that type that
--      matches. A row nothing matches (a community message, a leader's text, a note a reviewer
--      typed) is written exactly as before; any error leaves the row as it came — a notification is
--      never lost or blocked by a translation. It runs before enforce_platform_text_safety_trigger
--      (names sort), so the translated text is checked like any other.
--   3. render_notification_email_sw: the booking, event and journey e-mails in Kiswahili.
--   4. In place, surgically (as 20261106170000): render_notification_email hands a Kiswahili reader
--      to (3); booking_notifications_write keeps 'sw' instead of falling back to Portuguese;
--      request_mfa_reset (the two-factor recovery e-mail) gains its Kiswahili lines. Each edit
--      refuses — and changes nothing — unless its text appears exactly once; run again, it finds
--      the new text and does nothing. Replaced definitions are kept in
--      platform_rollback_20261106180000.
--
-- ROLLBACK (as postgres, in one transaction):
--   drop trigger if exists aa_notifications_localize on public.notifications;
--   drop function if exists public.notifications_localize();
--   do $$ declare d jsonb; begin for d in select definition from public.platform_rollback_20261106180000 loop execute d #>> '{}'; end loop; end $$;
--   drop function if exists public.render_notification_email_sw(text, jsonb);
--   drop table if exists public.notification_translations, public.platform_rollback_20261106180000;
-- Notifications already written stay in the language they were written in.
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
begin
  if to_regclass('public.notifications') is null
     or to_regprocedure('public.render_notification_email(text, text, jsonb)') is null
     or to_regprocedure('public.booking_notifications_write(uuid[], text[])') is null then
    raise exception 'apply the notification and scheduling (20261017130000) migrations first';
  end if;
end
$guard$;

create table if not exists public.platform_rollback_20261106180000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.platform_rollback_20261106180000 enable row level security;
revoke all on public.platform_rollback_20261106180000 from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The catalogue
-- ---------------------------------------------------------------------------
create table if not exists public.notification_translations (
  type text not null,
  field text not null check (field in ('title', 'content')),
  lang text not null check (lang in ('en', 'fr', 'es', 'sw')),
  position integer not null check (position > 0),
  pattern text not null check (left(pattern, 1) = '^' and right(pattern, 1) = '$'),
  template text not null check (char_length(template) between 1 and 1000),
  primary key (type, lang, field, position)
);
comment on table public.notification_translations is
  'Every Portuguese notification template the database writes, as an anchored pattern, with the same message per language. Read only by notifications_localize(); maintained by migrations.';
alter table public.notification_translations enable row level security;
revoke all on public.notification_translations from public, anon, authenticated, service_role;

-- The catalogue is this migration's own data: replaced whole, so running it again is harmless.
delete from public.notification_translations;
insert into public.notification_translations (type, field, lang, position, pattern, template) values
  ('business_plan', 'title', 'en', 1, '^Pedido de créditos recusado$', 'Credit request declined'),
  ('business_plan', 'title', 'fr', 1, '^Pedido de créditos recusado$', 'Demande de crédits refusée'),
  ('business_plan', 'title', 'es', 1, '^Pedido de créditos recusado$', 'Solicitud de créditos rechazada'),
  ('business_plan', 'title', 'sw', 1, '^Pedido de créditos recusado$', 'Ombi la krediti limekataliwa'),
  ('business_plan', 'content', 'en', 1, '^O pedido de créditos \(referência (.+?)\) foi recusado: (.+)$', 'The credit request (reference \1) was declined: \2'),
  ('business_plan', 'content', 'fr', 1, '^O pedido de créditos \(referência (.+?)\) foi recusado: (.+)$', 'La demande de crédits (référence \1) a été refusée : \2'),
  ('business_plan', 'content', 'es', 1, '^O pedido de créditos \(referência (.+?)\) foi recusado: (.+)$', 'La solicitud de créditos (referencia \1) fue rechazada: \2'),
  ('business_plan', 'content', 'sw', 1, '^O pedido de créditos \(referência (.+?)\) foi recusado: (.+)$', 'Ombi la krediti (kumbukumbu \1) limekataliwa: \2'),
  ('business_plan', 'title', 'en', 2, '^Pedido de pagamento do plano recusado$', 'Plan payment request declined'),
  ('business_plan', 'title', 'fr', 2, '^Pedido de pagamento do plano recusado$', 'Demande de paiement du forfait refusée'),
  ('business_plan', 'title', 'es', 2, '^Pedido de pagamento do plano recusado$', 'Solicitud de pago del plan rechazada'),
  ('business_plan', 'title', 'sw', 2, '^Pedido de pagamento do plano recusado$', 'Ombi la malipo ya mpango limekataliwa'),
  ('business_plan', 'content', 'en', 2, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado: (.+)$', 'The request for the \1 plan (reference \2) was declined: \3'),
  ('business_plan', 'content', 'fr', 2, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado: (.+)$', 'La demande du forfait \1 (référence \2) a été refusée : \3'),
  ('business_plan', 'content', 'es', 2, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado: (.+)$', 'La solicitud del plan \1 (referencia \2) fue rechazada: \3'),
  ('business_plan', 'content', 'sw', 2, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado: (.+)$', 'Ombi la mpango \1 (kumbukumbu \2) limekataliwa: \3'),
  ('business_plan', 'title', 'en', 3, '^Créditos do Panfilo\.ai adicionados$', 'Panfilo.ai credits added'),
  ('business_plan', 'title', 'fr', 3, '^Créditos do Panfilo\.ai adicionados$', 'Crédits Panfilo.ai ajoutés'),
  ('business_plan', 'title', 'es', 3, '^Créditos do Panfilo\.ai adicionados$', 'Créditos de Panfilo.ai añadidos'),
  ('business_plan', 'title', 'sw', 3, '^Créditos do Panfilo\.ai adicionados$', 'Krediti za Panfilo.ai zimeongezwa'),
  ('business_plan', 'content', 'en', 3, '^(.+) créditos foram adicionados ao Panfilo\.ai para negócio da sua organização\.$', '\1 credits were added to your organization''s Panfilo.ai for business.'),
  ('business_plan', 'content', 'fr', 3, '^(.+) créditos foram adicionados ao Panfilo\.ai para negócio da sua organização\.$', '\1 crédits ont été ajoutés à Panfilo.ai pour les entreprises de votre organisation.'),
  ('business_plan', 'content', 'es', 3, '^(.+) créditos foram adicionados ao Panfilo\.ai para negócio da sua organização\.$', 'Se añadieron \1 créditos a Panfilo.ai para empresas de su organización.'),
  ('business_plan', 'content', 'sw', 3, '^(.+) créditos foram adicionados ao Panfilo\.ai para negócio da sua organização\.$', 'Krediti \1 zimeongezwa kwenye Panfilo.ai kwa biashara ya shirika lako.'),
  ('business_plan', 'title', 'en', 4, '^Plano (.+) ativo$', '\1 plan active'),
  ('business_plan', 'title', 'fr', 4, '^Plano (.+) ativo$', 'Forfait \1 actif'),
  ('business_plan', 'title', 'es', 4, '^Plano (.+) ativo$', 'Plan \1 activo'),
  ('business_plan', 'title', 'sw', 4, '^Plano (.+) ativo$', 'Mpango wa \1 unatumika'),
  ('business_plan', 'content', 'en', 4, '^O plano (.+?) do HIMMIH Business está ativo até (.+)\.$', 'The HIMMIH Business \1 plan is active until \2.'),
  ('business_plan', 'content', 'fr', 4, '^O plano (.+?) do HIMMIH Business está ativo até (.+)\.$', 'Le forfait \1 de HIMMIH Business est actif jusqu''au \2.'),
  ('business_plan', 'content', 'es', 4, '^O plano (.+?) do HIMMIH Business está ativo até (.+)\.$', 'El plan \1 de HIMMIH Business está activo hasta el \2.'),
  ('business_plan', 'content', 'sw', 4, '^O plano (.+?) do HIMMIH Business está ativo até (.+)\.$', 'Mpango wa \1 wa HIMMIH Business unatumika hadi \2.'),
  ('business_plan', 'title', 'en', 5, '^O seu mês grátis do HIMMIH Business começou$', 'Your free month of HIMMIH Business has started'),
  ('business_plan', 'title', 'fr', 5, '^O seu mês grátis do HIMMIH Business começou$', 'Votre mois gratuit de HIMMIH Business a commencé'),
  ('business_plan', 'title', 'es', 5, '^O seu mês grátis do HIMMIH Business começou$', 'Su mes gratuito de HIMMIH Business ha comenzado'),
  ('business_plan', 'title', 'sw', 5, '^O seu mês grátis do HIMMIH Business começou$', 'Mwezi wako wa bure wa HIMMIH Business umeanza'),
  ('business_plan', 'content', 'en', 5, '^Durante (.+) dias pode convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai para negócio\.$', 'For \1 days you can invite your team, post jobs, see talent and use Panfilo.ai for business.'),
  ('business_plan', 'content', 'fr', 5, '^Durante (.+) dias pode convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai para negócio\.$', 'Pendant \1 jours, vous pouvez inviter l''équipe, publier des offres d''emploi, voir les talents et utiliser Panfilo.ai pour les entreprises.'),
  ('business_plan', 'content', 'es', 5, '^Durante (.+) dias pode convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai para negócio\.$', 'Durante \1 días puede invitar al equipo, publicar empleos, ver talentos y usar Panfilo.ai para empresas.'),
  ('business_plan', 'content', 'sw', 5, '^Durante (.+) dias pode convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai para negócio\.$', 'Kwa siku \1 unaweza kualika timu, kuchapisha nafasi za kazi, kuona vipaji na kutumia Panfilo.ai kwa biashara.'),
  ('business_plan', 'title', 'en', 6, '^Empregos pausados: o plano terminou$', 'Jobs paused: the plan has ended'),
  ('business_plan', 'title', 'fr', 6, '^Empregos pausados: o plano terminou$', 'Offres en pause : le forfait est terminé'),
  ('business_plan', 'title', 'es', 6, '^Empregos pausados: o plano terminou$', 'Empleos en pausa: el plan ha terminado'),
  ('business_plan', 'title', 'sw', 6, '^Empregos pausados: o plano terminou$', 'Nafasi za kazi zimesitishwa: mpango umeisha'),
  ('business_plan', 'content', 'en', 6, '^(.+?): (.+) emprego\(s\) foram pausados porque o plano do HIMMIH Business terminou\. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas\.$', '\1: \2 job(s) were paused because the HIMMIH Business plan ended. Choose a plan to open them again; the applications are kept.'),
  ('business_plan', 'content', 'fr', 6, '^(.+?): (.+) emprego\(s\) foram pausados porque o plano do HIMMIH Business terminou\. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas\.$', '\1 : \2 offre(s) ont été mises en pause car le forfait HIMMIH Business est terminé. Choisissez un forfait pour les rouvrir ; les candidatures restent enregistrées.'),
  ('business_plan', 'content', 'es', 6, '^(.+?): (.+) emprego\(s\) foram pausados porque o plano do HIMMIH Business terminou\. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas\.$', '\1: \2 empleo(s) se pausaron porque el plan de HIMMIH Business terminó. Elija un plan para volver a abrirlos; las candidaturas se conservan.'),
  ('business_plan', 'content', 'sw', 6, '^(.+?): (.+) emprego\(s\) foram pausados porque o plano do HIMMIH Business terminou\. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas\.$', '\1: nafasi \2 za kazi zimesitishwa kwa sababu mpango wa HIMMIH Business umeisha. Chagua mpango ili kuzifungua tena; maombi yanabaki yamehifadhiwa.'),
  ('business_plan', 'title', 'en', 7, '^O mês grátis do HIMMIH Business está a terminar$', 'The free month of HIMMIH Business is ending'),
  ('business_plan', 'title', 'fr', 7, '^O mês grátis do HIMMIH Business está a terminar$', 'Le mois gratuit de HIMMIH Business se termine'),
  ('business_plan', 'title', 'es', 7, '^O mês grátis do HIMMIH Business está a terminar$', 'El mes gratuito de HIMMIH Business está terminando'),
  ('business_plan', 'title', 'sw', 7, '^O mês grátis do HIMMIH Business está a terminar$', 'Mwezi wa bure wa HIMMIH Business unakaribia kuisha'),
  ('business_plan', 'title', 'en', 8, '^O plano do HIMMIH Business está a terminar$', 'The HIMMIH Business plan is ending'),
  ('business_plan', 'title', 'fr', 8, '^O plano do HIMMIH Business está a terminar$', 'Le forfait HIMMIH Business se termine'),
  ('business_plan', 'title', 'es', 8, '^O plano do HIMMIH Business está a terminar$', 'El plan de HIMMIH Business está terminando'),
  ('business_plan', 'title', 'sw', 8, '^O plano do HIMMIH Business está a terminar$', 'Mpango wa HIMMIH Business unakaribia kuisha'),
  ('business_plan', 'content', 'en', 7, '^(.+?): termina amanhã \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: ends tomorrow (\2). Choose a plan to keep inviting your team, posting jobs, seeing talent and using Panfilo.ai.'),
  ('business_plan', 'content', 'fr', 7, '^(.+?): termina amanhã \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1 : se termine demain (\2). Choisissez un forfait pour continuer à inviter l''équipe, publier des offres, voir les talents et utiliser Panfilo.ai.'),
  ('business_plan', 'content', 'es', 7, '^(.+?): termina amanhã \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: termina mañana (\2). Elija un plan para seguir invitando al equipo, publicando empleos, viendo talentos y usando Panfilo.ai.'),
  ('business_plan', 'content', 'sw', 7, '^(.+?): termina amanhã \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: unaisha kesho (\2). Chagua mpango ili uendelee kualika timu, kuchapisha nafasi za kazi, kuona vipaji na kutumia Panfilo.ai.'),
  ('business_plan', 'content', 'en', 8, '^(.+?): termina dentro de 7 dias \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: ends in 7 days (\2). Choose a plan to keep inviting your team, posting jobs, seeing talent and using Panfilo.ai.'),
  ('business_plan', 'content', 'fr', 8, '^(.+?): termina dentro de 7 dias \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1 : se termine dans 7 jours (\2). Choisissez un forfait pour continuer à inviter l''équipe, publier des offres, voir les talents et utiliser Panfilo.ai.'),
  ('business_plan', 'content', 'es', 8, '^(.+?): termina dentro de 7 dias \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: termina dentro de 7 días (\2). Elija un plan para seguir invitando al equipo, publicando empleos, viendo talentos y usando Panfilo.ai.'),
  ('business_plan', 'content', 'sw', 8, '^(.+?): termina dentro de 7 dias \((.+)\)\. Escolha um plano para continuar a convidar a equipa, publicar empregos, ver talentos e usar o Panfilo\.ai\.$', '\1: unaisha baada ya siku 7 (\2). Chagua mpango ili uendelee kualika timu, kuchapisha nafasi za kazi, kuona vipaji na kutumia Panfilo.ai.'),
  ('business_invitation', 'title', 'en', 1, '^Convite para o HIMMIH Business$', 'Invitation to HIMMIH Business'),
  ('business_invitation', 'title', 'fr', 1, '^Convite para o HIMMIH Business$', 'Invitation à HIMMIH Business'),
  ('business_invitation', 'title', 'es', 1, '^Convite para o HIMMIH Business$', 'Invitación a HIMMIH Business'),
  ('business_invitation', 'title', 'sw', 1, '^Convite para o HIMMIH Business$', 'Mwaliko wa HIMMIH Business'),
  ('business_invitation', 'content', 'en', 1, '^(.+) convidou-o para a equipa no HIMMIH Business\.$', '\1 invited you to their team on HIMMIH Business.'),
  ('business_invitation', 'content', 'fr', 1, '^(.+) convidou-o para a equipa no HIMMIH Business\.$', '\1 vous a invité dans son équipe sur HIMMIH Business.'),
  ('business_invitation', 'content', 'es', 1, '^(.+) convidou-o para a equipa no HIMMIH Business\.$', '\1 le invitó a su equipo en HIMMIH Business.'),
  ('business_invitation', 'content', 'sw', 1, '^(.+) convidou-o para a equipa no HIMMIH Business\.$', '\1 amekualika kwenye timu yake katika HIMMIH Business.'),
  ('market_order', 'title', 'en', 1, '^A sua encomenda foi enviada$', 'Your order has been shipped'),
  ('market_order', 'title', 'fr', 1, '^A sua encomenda foi enviada$', 'Votre commande a été expédiée'),
  ('market_order', 'title', 'es', 1, '^A sua encomenda foi enviada$', 'Su pedido ha sido enviado'),
  ('market_order', 'title', 'sw', 1, '^A sua encomenda foi enviada$', 'Agizo lako limetumwa'),
  ('market_order', 'title', 'en', 2, '^Encomenda entregue$', 'Order delivered'),
  ('market_order', 'title', 'fr', 2, '^Encomenda entregue$', 'Commande livrée'),
  ('market_order', 'title', 'es', 2, '^Encomenda entregue$', 'Pedido entregado'),
  ('market_order', 'title', 'sw', 2, '^Encomenda entregue$', 'Agizo limewasilishwa'),
  ('market_order', 'title', 'en', 3, '^Encomenda cancelada e reembolsada$', 'Order cancelled and refunded'),
  ('market_order', 'title', 'fr', 3, '^Encomenda cancelada e reembolsada$', 'Commande annulée et remboursée'),
  ('market_order', 'title', 'es', 3, '^Encomenda cancelada e reembolsada$', 'Pedido cancelado y reembolsado'),
  ('market_order', 'title', 'sw', 3, '^Encomenda cancelada e reembolsada$', 'Agizo limeghairiwa na pesa imerejeshwa'),
  ('market_order', 'title', 'en', 4, '^A sua encomenda está a ser preparada$', 'Your order is being prepared'),
  ('market_order', 'title', 'fr', 4, '^A sua encomenda está a ser preparada$', 'Votre commande est en préparation'),
  ('market_order', 'title', 'es', 4, '^A sua encomenda está a ser preparada$', 'Su pedido se está preparando'),
  ('market_order', 'title', 'sw', 4, '^A sua encomenda está a ser preparada$', 'Agizo lako linaandaliwa'),
  ('market_order', 'title', 'en', 5, '^Nova encomenda no HIMMIH BUY$', 'New order on HIMMIH BUY'),
  ('market_order', 'title', 'fr', 5, '^Nova encomenda no HIMMIH BUY$', 'Nouvelle commande sur HIMMIH BUY'),
  ('market_order', 'title', 'es', 5, '^Nova encomenda no HIMMIH BUY$', 'Nuevo pedido en HIMMIH BUY'),
  ('market_order', 'title', 'sw', 5, '^Nova encomenda no HIMMIH BUY$', 'Agizo jipya kwenye HIMMIH BUY'),
  ('talent_application', 'title', 'en', 1, '^Entrevista cancelada$', 'Interview cancelled'),
  ('talent_application', 'title', 'fr', 1, '^Entrevista cancelada$', 'Entretien annulé'),
  ('talent_application', 'title', 'es', 1, '^Entrevista cancelada$', 'Entrevista cancelada'),
  ('talent_application', 'title', 'sw', 1, '^Entrevista cancelada$', 'Usaili umeghairiwa'),
  ('talent_application', 'content', 'en', 1, '^Uma entrevista foi cancelada\. Veja os detalhes nas suas candidaturas\.$', 'An interview was cancelled. See the details in your applications.'),
  ('talent_application', 'content', 'fr', 1, '^Uma entrevista foi cancelada\. Veja os detalhes nas suas candidaturas\.$', 'Un entretien a été annulé. Consultez les détails dans vos candidatures.'),
  ('talent_application', 'content', 'es', 1, '^Uma entrevista foi cancelada\. Veja os detalhes nas suas candidaturas\.$', 'Se canceló una entrevista. Vea los detalles en sus candidaturas.'),
  ('talent_application', 'content', 'sw', 1, '^Uma entrevista foi cancelada\. Veja os detalhes nas suas candidaturas\.$', 'Usaili umeghairiwa. Tazama maelezo katika maombi yako.'),
  ('talent_application', 'title', 'en', 2, '^Tem uma proposta$', 'You have an offer'),
  ('talent_application', 'title', 'fr', 2, '^Tem uma proposta$', 'Vous avez une offre'),
  ('talent_application', 'title', 'es', 2, '^Tem uma proposta$', 'Tiene una oferta'),
  ('talent_application', 'title', 'sw', 2, '^Tem uma proposta$', 'Una ofa'),
  ('talent_application', 'content', 'en', 2, '^(.+?) quer fazer-lhe uma proposta para (.+)\.$', '\1 wants to make you an offer for \2.'),
  ('talent_application', 'content', 'fr', 2, '^(.+?) quer fazer-lhe uma proposta para (.+)\.$', '\1 souhaite vous faire une offre pour \2.'),
  ('talent_application', 'content', 'es', 2, '^(.+?) quer fazer-lhe uma proposta para (.+)\.$', '\1 quiere hacerle una oferta para \2.'),
  ('talent_application', 'content', 'sw', 2, '^(.+?) quer fazer-lhe uma proposta para (.+)\.$', '\1 wanataka kukupa ofa ya \2.'),
  ('talent_application', 'title', 'en', 3, '^Parabéns!$', 'Congratulations!'),
  ('talent_application', 'title', 'fr', 3, '^Parabéns!$', 'Félicitations !'),
  ('talent_application', 'title', 'es', 3, '^Parabéns!$', '¡Enhorabuena!'),
  ('talent_application', 'title', 'sw', 3, '^Parabéns!$', 'Hongera!'),
  ('talent_application', 'content', 'en', 3, '^(.+?) confirmou a sua contratação para (.+)\.$', '\1 confirmed your hiring for \2.'),
  ('talent_application', 'content', 'fr', 3, '^(.+?) confirmou a sua contratação para (.+)\.$', '\1 a confirmé votre embauche pour \2.'),
  ('talent_application', 'content', 'es', 3, '^(.+?) confirmou a sua contratação para (.+)\.$', '\1 confirmó su contratación para \2.'),
  ('talent_application', 'content', 'sw', 3, '^(.+?) confirmou a sua contratação para (.+)\.$', '\1 wamethibitisha kuajiriwa kwako kwa \2.'),
  ('talent_application', 'title', 'en', 4, '^Atualização da sua candidatura$', 'Update on your application'),
  ('talent_application', 'title', 'fr', 4, '^Atualização da sua candidatura$', 'Mise à jour de votre candidature'),
  ('talent_application', 'title', 'es', 4, '^Atualização da sua candidatura$', 'Actualización de su candidatura'),
  ('talent_application', 'title', 'sw', 4, '^Atualização da sua candidatura$', 'Taarifa mpya kuhusu ombi lako'),
  ('talent_application', 'content', 'en', 4, '^(.+?) não vai avançar com a sua candidatura a (.+)\.$', '\1 will not move forward with your application for \2.'),
  ('talent_application', 'content', 'fr', 4, '^(.+?) não vai avançar com a sua candidatura a (.+)\.$', '\1 ne donnera pas suite à votre candidature pour \2.'),
  ('talent_application', 'content', 'es', 4, '^(.+?) não vai avançar com a sua candidatura a (.+)\.$', '\1 no seguirá adelante con su candidatura a \2.'),
  ('talent_application', 'content', 'sw', 4, '^(.+?) não vai avançar com a sua candidatura a (.+)\.$', '\1 hawataendelea na ombi lako la \2.'),
  ('talent_application', 'title', 'en', 5, '^Entrevista marcada$', 'Interview scheduled'),
  ('talent_application', 'title', 'fr', 5, '^Entrevista marcada$', 'Entretien programmé'),
  ('talent_application', 'title', 'es', 5, '^Entrevista marcada$', 'Entrevista programada'),
  ('talent_application', 'title', 'sw', 5, '^Entrevista marcada$', 'Usaili umepangwa'),
  ('talent_application', 'content', 'en', 5, '^Tem uma entrevista marcada para a vaga (.+)\. Veja os detalhes nas suas candidaturas\.$', 'You have an interview scheduled for the \1 opening. See the details in your applications.'),
  ('talent_application', 'content', 'fr', 5, '^Tem uma entrevista marcada para a vaga (.+)\. Veja os detalhes nas suas candidaturas\.$', 'Vous avez un entretien programmé pour l''offre \1. Consultez les détails dans vos candidatures.'),
  ('talent_application', 'content', 'es', 5, '^Tem uma entrevista marcada para a vaga (.+)\. Veja os detalhes nas suas candidaturas\.$', 'Tiene una entrevista programada para la vacante \1. Vea los detalles en sus candidaturas.'),
  ('talent_application', 'content', 'sw', 5, '^Tem uma entrevista marcada para a vaga (.+)\. Veja os detalhes nas suas candidaturas\.$', 'Una usaili uliopangwa kwa nafasi ya \1. Tazama maelezo katika maombi yako.'),
  ('relocation_case', 'title', 'en', 1, '^(.+) quer acompanhar a tua relocação$', '\1 wants to follow your relocation'),
  ('relocation_case', 'title', 'fr', 1, '^(.+) quer acompanhar a tua relocação$', '\1 souhaite suivre votre relocalisation'),
  ('relocation_case', 'title', 'es', 1, '^(.+) quer acompanhar a tua relocação$', '\1 quiere seguir tu reubicación'),
  ('relocation_case', 'title', 'sw', 1, '^(.+) quer acompanhar a tua relocação$', '\1 wanataka kufuatilia uhamishaji wako'),
  ('relocation_case', 'content', 'en', 1, '^A organização (.+) convidou-te a partilhar o progresso do teu plano \(etapa e tarefas concluídas\)\. Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres\.$', 'The organization \1 invited you to share your plan''s progress (stage and completed tasks). Nothing is shared until you accept; you can decline or revoke whenever you want.'),
  ('relocation_case', 'content', 'fr', 1, '^A organização (.+) convidou-te a partilhar o progresso do teu plano \(etapa e tarefas concluídas\)\. Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres\.$', 'L''organisation \1 vous a invité à partager la progression de votre plan (étape et tâches terminées). Rien n''est partagé tant que vous n''acceptez pas ; vous pouvez refuser ou révoquer quand vous voulez.'),
  ('relocation_case', 'content', 'es', 1, '^A organização (.+) convidou-te a partilhar o progresso do teu plano \(etapa e tarefas concluídas\)\. Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres\.$', 'La organización \1 te invitó a compartir el progreso de tu plan (etapa y tareas completadas). No se comparte nada hasta que aceptes; puedes rechazar o revocar cuando quieras.'),
  ('relocation_case', 'content', 'sw', 1, '^A organização (.+) convidou-te a partilhar o progresso do teu plano \(etapa e tarefas concluídas\)\. Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres\.$', 'Shirika la \1 limekualika kushiriki maendeleo ya mpango wako (hatua na kazi zilizokamilika). Hakuna kinachoshirikiwa hadi ukubali; unaweza kukataa au kubatilisha wakati wowote upendapo.'),
  ('relocation_case', 'title', 'en', 2, '^(.+) deixou de acompanhar a tua relocação$', '\1 stopped following your relocation'),
  ('relocation_case', 'title', 'fr', 2, '^(.+) deixou de acompanhar a tua relocação$', '\1 ne suit plus votre relocalisation'),
  ('relocation_case', 'title', 'es', 2, '^(.+) deixou de acompanhar a tua relocação$', '\1 dejó de seguir tu reubicación'),
  ('relocation_case', 'title', 'sw', 2, '^(.+) deixou de acompanhar a tua relocação$', '\1 wameacha kufuatilia uhamishaji wako'),
  ('relocation_case', 'content', 'en', 2, '^A organização (.+) terminou a ligação ao teu plano\. Nada do teu plano ficou com ela\.$', 'The organization \1 ended its link to your plan. Nothing of your plan stayed with it.'),
  ('relocation_case', 'content', 'fr', 2, '^A organização (.+) terminou a ligação ao teu plano\. Nada do teu plano ficou com ela\.$', 'L''organisation \1 a mis fin au lien avec votre plan. Rien de votre plan n''est resté chez elle.'),
  ('relocation_case', 'content', 'es', 2, '^A organização (.+) terminou a ligação ao teu plano\. Nada do teu plano ficou com ela\.$', 'La organización \1 terminó el vínculo con tu plan. Nada de tu plan quedó con ella.'),
  ('relocation_case', 'content', 'sw', 2, '^A organização (.+) terminou a ligação ao teu plano\. Nada do teu plano ficou com ela\.$', 'Shirika la \1 limesitisha muunganisho na mpango wako. Hakuna chochote cha mpango wako kilichobaki kwake.'),
  ('relocation_case', 'title', 'en', 3, '^(.+) aceitou partilhar o progresso$', '\1 agreed to share their progress'),
  ('relocation_case', 'title', 'fr', 3, '^(.+) aceitou partilhar o progresso$', '\1 a accepté de partager sa progression'),
  ('relocation_case', 'title', 'es', 3, '^(.+) aceitou partilhar o progresso$', '\1 aceptó compartir su progreso'),
  ('relocation_case', 'title', 'sw', 3, '^(.+) aceitou partilhar o progresso$', '\1 amekubali kushiriki maendeleo'),
  ('relocation_case', 'title', 'en', 4, '^(.+) deixou de partilhar o progresso$', '\1 stopped sharing their progress'),
  ('relocation_case', 'title', 'fr', 4, '^(.+) deixou de partilhar o progresso$', '\1 ne partage plus sa progression'),
  ('relocation_case', 'title', 'es', 4, '^(.+) deixou de partilhar o progresso$', '\1 dejó de compartir su progreso'),
  ('relocation_case', 'title', 'sw', 4, '^(.+) deixou de partilhar o progresso$', '\1 ameacha kushiriki maendeleo'),
  ('relocation_case', 'content', 'en', 3, '^Caso de relocação de (.+)\.$', 'Relocation case of \1.'),
  ('relocation_case', 'content', 'fr', 3, '^Caso de relocação de (.+)\.$', 'Dossier de relocalisation de \1.'),
  ('relocation_case', 'content', 'es', 3, '^Caso de relocação de (.+)\.$', 'Caso de reubicación de \1.'),
  ('relocation_case', 'content', 'sw', 3, '^Caso de relocação de (.+)\.$', 'Kesi ya uhamishaji ya \1.'),
  ('community_help_cancelled', 'title', 'en', 1, '^Pedido de ajuda cancelado$', 'Help request cancelled'),
  ('community_help_cancelled', 'title', 'fr', 1, '^Pedido de ajuda cancelado$', 'Demande d''aide annulée'),
  ('community_help_cancelled', 'title', 'es', 1, '^Pedido de ajuda cancelado$', 'Solicitud de ayuda cancelada'),
  ('community_help_cancelled', 'title', 'sw', 1, '^Pedido de ajuda cancelado$', 'Ombi la msaada limeghairiwa'),
  ('community_help_contribution_confirmed', 'title', 'en', 1, '^Contribuição confirmada$', 'Contribution confirmed'),
  ('community_help_contribution_confirmed', 'title', 'fr', 1, '^Contribuição confirmada$', 'Contribution confirmée'),
  ('community_help_contribution_confirmed', 'title', 'es', 1, '^Contribuição confirmada$', 'Contribución confirmada'),
  ('community_help_contribution_confirmed', 'title', 'sw', 1, '^Contribuição confirmada$', 'Mchango umethibitishwa'),
  ('community_help_goal_reached', 'title', 'en', 1, '^Objetivo atingido!$', 'Goal reached!'),
  ('community_help_goal_reached', 'title', 'fr', 1, '^Objetivo atingido!$', 'Objectif atteint !'),
  ('community_help_goal_reached', 'title', 'es', 1, '^Objetivo atingido!$', '¡Objetivo alcanzado!'),
  ('community_help_goal_reached', 'title', 'sw', 1, '^Objetivo atingido!$', 'Lengo limefikiwa!'),
  ('community_help_resolved', 'title', 'en', 1, '^Pedido resolvido$', 'Request resolved'),
  ('community_help_resolved', 'title', 'fr', 1, '^Pedido resolvido$', 'Demande résolue'),
  ('community_help_resolved', 'title', 'es', 1, '^Pedido resolvido$', 'Solicitud resuelta'),
  ('community_help_resolved', 'title', 'sw', 1, '^Pedido resolvido$', 'Ombi limetatuliwa'),
  ('community_help_contribution_rejected', 'title', 'en', 1, '^Contribuição não confirmada$', 'Contribution not confirmed'),
  ('community_help_contribution_rejected', 'title', 'fr', 1, '^Contribuição não confirmada$', 'Contribution non confirmée'),
  ('community_help_contribution_rejected', 'title', 'es', 1, '^Contribuição não confirmada$', 'Contribución no confirmada'),
  ('community_help_contribution_rejected', 'title', 'sw', 1, '^Contribuição não confirmada$', 'Mchango haujathibitishwa'),
  ('community_help_restored', 'title', 'en', 1, '^Pedido de ajuda reativado$', 'Help request reactivated'),
  ('community_help_restored', 'title', 'fr', 1, '^Pedido de ajuda reativado$', 'Demande d''aide réactivée'),
  ('community_help_restored', 'title', 'es', 1, '^Pedido de ajuda reativado$', 'Solicitud de ayuda reactivada'),
  ('community_help_restored', 'title', 'sw', 1, '^Pedido de ajuda reativado$', 'Ombi la msaada limerejeshwa'),
  ('community_help_rejected', 'title', 'en', 1, '^Pedido de ajuda rejeitado$', 'Help request rejected'),
  ('community_help_rejected', 'title', 'fr', 1, '^Pedido de ajuda rejeitado$', 'Demande d''aide rejetée'),
  ('community_help_rejected', 'title', 'es', 1, '^Pedido de ajuda rejeitado$', 'Solicitud de ayuda rechazada'),
  ('community_help_rejected', 'title', 'sw', 1, '^Pedido de ajuda rejeitado$', 'Ombi la msaada limekataliwa'),
  ('community_help_approved', 'title', 'en', 1, '^Pedido de ajuda aprovado$', 'Help request approved'),
  ('community_help_approved', 'title', 'fr', 1, '^Pedido de ajuda aprovado$', 'Demande d''aide approuvée'),
  ('community_help_approved', 'title', 'es', 1, '^Pedido de ajuda aprovado$', 'Solicitud de ayuda aprobada'),
  ('community_help_approved', 'title', 'sw', 1, '^Pedido de ajuda aprovado$', 'Ombi la msaada limeidhinishwa'),
  ('community_help_suspended', 'title', 'en', 1, '^Pedido de ajuda suspenso$', 'Help request suspended'),
  ('community_help_suspended', 'title', 'fr', 1, '^Pedido de ajuda suspenso$', 'Demande d''aide suspendue'),
  ('community_help_suspended', 'title', 'es', 1, '^Pedido de ajuda suspenso$', 'Solicitud de ayuda suspendida'),
  ('community_help_suspended', 'title', 'sw', 1, '^Pedido de ajuda suspenso$', 'Ombi la msaada limesimamishwa'),
  ('community_help_contribution_voided', 'title', 'en', 1, '^Contribuição anulada$', 'Contribution voided'),
  ('community_help_contribution_voided', 'title', 'fr', 1, '^Contribuição anulada$', 'Contribution annulée'),
  ('community_help_contribution_voided', 'title', 'es', 1, '^Contribuição anulada$', 'Contribución anulada'),
  ('community_help_contribution_voided', 'title', 'sw', 1, '^Contribuição anulada$', 'Mchango umebatilishwa'),
  ('community_help_contribution_pending', 'title', 'en', 1, '^Contribuição aguarda confirmação$', 'Contribution awaiting confirmation'),
  ('community_help_contribution_pending', 'title', 'fr', 1, '^Contribuição aguarda confirmação$', 'Contribution en attente de confirmation'),
  ('community_help_contribution_pending', 'title', 'es', 1, '^Contribuição aguarda confirmação$', 'Contribución pendiente de confirmación'),
  ('community_help_contribution_pending', 'title', 'sw', 1, '^Contribuição aguarda confirmação$', 'Mchango unasubiri uthibitisho'),
  ('community_help_submitted', 'title', 'en', 1, '^Novo pedido de ajuda da comunidade$', 'New community help request'),
  ('community_help_submitted', 'title', 'fr', 1, '^Novo pedido de ajuda da comunidade$', 'Nouvelle demande d''aide de la communauté'),
  ('community_help_submitted', 'title', 'es', 1, '^Novo pedido de ajuda da comunidade$', 'Nueva solicitud de ayuda de la comunidad'),
  ('community_help_submitted', 'title', 'sw', 1, '^Novo pedido de ajuda da comunidade$', 'Ombi jipya la msaada la jumuiya'),
  ('community_help_resolved', 'content', 'en', 1, '^O problema de "(.+)" que você contribuiu finalmente já foi resolvido, muito obrigado!$', 'The problem in "\1" that you contributed to has finally been resolved. Thank you very much!'),
  ('community_help_resolved', 'content', 'fr', 1, '^O problema de "(.+)" que você contribuiu finalmente já foi resolvido, muito obrigado!$', 'Le problème de « \1 » auquel vous avez contribué est enfin résolu. Merci beaucoup !'),
  ('community_help_resolved', 'content', 'es', 1, '^O problema de "(.+)" que você contribuiu finalmente já foi resolvido, muito obrigado!$', 'El problema de «\1» al que contribuyó por fin se ha resuelto. ¡Muchas gracias!'),
  ('community_help_resolved', 'content', 'sw', 1, '^O problema de "(.+)" que você contribuiu finalmente já foi resolvido, muito obrigado!$', 'Tatizo la "\1" ulilolichangia hatimaye limetatuliwa. Asante sana!'),
  ('journey_documents_reminder', 'title', 'en', 1, '^Documentos pendentes na sua jornada$', 'Pending documents in your journey'),
  ('journey_documents_reminder', 'title', 'fr', 1, '^Documentos pendentes na sua jornada$', 'Documents en attente dans votre parcours'),
  ('journey_documents_reminder', 'title', 'es', 1, '^Documentos pendentes na sua jornada$', 'Documentos pendientes en su trayecto'),
  ('journey_documents_reminder', 'title', 'sw', 1, '^Documentos pendentes na sua jornada$', 'Nyaraka zinazosubiri katika safari yako'),
  ('journey_documents_reminder', 'content', 'en', 1, '^Tem (.+?) documento\(s\) por concluir na sua jornada: (.+)\.$', 'You have \1 document(s) to complete in your journey: \2.'),
  ('journey_documents_reminder', 'content', 'fr', 1, '^Tem (.+?) documento\(s\) por concluir na sua jornada: (.+)\.$', 'Vous avez \1 document(s) à compléter dans votre parcours : \2.'),
  ('journey_documents_reminder', 'content', 'es', 1, '^Tem (.+?) documento\(s\) por concluir na sua jornada: (.+)\.$', 'Tiene \1 documento(s) por completar en su trayecto: \2.'),
  ('journey_documents_reminder', 'content', 'sw', 1, '^Tem (.+?) documento\(s\) por concluir na sua jornada: (.+)\.$', 'Una nyaraka \1 za kukamilisha katika safari yako: \2.'),
  ('booking_confirmed', 'title', 'en', 1, '^Reserva Confirmada$', 'Booking confirmed'),
  ('booking_confirmed', 'title', 'fr', 1, '^Reserva Confirmada$', 'Réservation confirmée'),
  ('booking_confirmed', 'title', 'es', 1, '^Reserva Confirmada$', 'Reserva confirmada'),
  ('booking_confirmed', 'title', 'sw', 1, '^Reserva Confirmada$', 'Nafasi imethibitishwa'),
  ('booking_confirmed', 'content', 'en', 1, '^Sua reserva para (.+?) em (.+) foi confirmada!$', 'Your booking for \1 at \2 was confirmed!'),
  ('booking_confirmed', 'content', 'fr', 1, '^Sua reserva para (.+?) em (.+) foi confirmada!$', 'Votre réservation pour \1 chez \2 a été confirmée !'),
  ('booking_confirmed', 'content', 'es', 1, '^Sua reserva para (.+?) em (.+) foi confirmada!$', '¡Su reserva de \1 en \2 fue confirmada!'),
  ('booking_confirmed', 'content', 'sw', 1, '^Sua reserva para (.+?) em (.+) foi confirmada!$', 'Nafasi yako ya \1 kwa \2 imethibitishwa!'),
  ('booking_rejected', 'title', 'en', 1, '^Reserva Recusada$', 'Booking declined'),
  ('booking_rejected', 'title', 'fr', 1, '^Reserva Recusada$', 'Réservation refusée'),
  ('booking_rejected', 'title', 'es', 1, '^Reserva Recusada$', 'Reserva rechazada'),
  ('booking_rejected', 'title', 'sw', 1, '^Reserva Recusada$', 'Nafasi imekataliwa'),
  ('booking_rejected', 'content', 'en', 1, '^Sua reserva para (.+?) em (.+) foi recusada\.$', 'Your booking for \1 at \2 was declined.'),
  ('booking_rejected', 'content', 'fr', 1, '^Sua reserva para (.+?) em (.+) foi recusada\.$', 'Votre réservation pour \1 chez \2 a été refusée.'),
  ('booking_rejected', 'content', 'es', 1, '^Sua reserva para (.+?) em (.+) foi recusada\.$', 'Su reserva de \1 en \2 fue rechazada.'),
  ('booking_rejected', 'content', 'sw', 1, '^Sua reserva para (.+?) em (.+) foi recusada\.$', 'Nafasi yako ya \1 kwa \2 imekataliwa.'),
  ('booking_request', 'title', 'en', 1, '^Novo Pedido de Reserva$', 'New booking request'),
  ('booking_request', 'title', 'fr', 1, '^Novo Pedido de Reserva$', 'Nouvelle demande de réservation'),
  ('booking_request', 'title', 'es', 1, '^Novo Pedido de Reserva$', 'Nueva solicitud de reserva'),
  ('booking_request', 'title', 'sw', 1, '^Novo Pedido de Reserva$', 'Ombi jipya la kuweka nafasi'),
  ('booking_request', 'content', 'en', 1, '^Você recebeu um novo pedido de reserva para (.+)$', 'You received a new booking request for \1'),
  ('booking_request', 'content', 'fr', 1, '^Você recebeu um novo pedido de reserva para (.+)$', 'Vous avez reçu une nouvelle demande de réservation pour \1'),
  ('booking_request', 'content', 'es', 1, '^Você recebeu um novo pedido de reserva para (.+)$', 'Ha recibido una nueva solicitud de reserva de \1'),
  ('booking_request', 'content', 'sw', 1, '^Você recebeu um novo pedido de reserva para (.+)$', 'Umepokea ombi jipya la kuweka nafasi ya \1'),
  ('appointment_reminder', 'title', 'en', 1, '^Lembrete de Agendamento$', 'Booking reminder'),
  ('appointment_reminder', 'title', 'fr', 1, '^Lembrete de Agendamento$', 'Rappel de réservation'),
  ('appointment_reminder', 'title', 'es', 1, '^Lembrete de Agendamento$', 'Recordatorio de reserva'),
  ('appointment_reminder', 'title', 'sw', 1, '^Lembrete de Agendamento$', 'Kikumbusho cha nafasi'),
  ('appointment_reminder', 'content', 'en', 1, '^Lembrete: Você tem uma reserva para (.+?) em (.+) em breve\.$', 'Reminder: you have a booking for \1 at \2 soon.'),
  ('appointment_reminder', 'content', 'fr', 1, '^Lembrete: Você tem uma reserva para (.+?) em (.+) em breve\.$', 'Rappel : vous avez bientôt une réservation pour \1 chez \2.'),
  ('appointment_reminder', 'content', 'es', 1, '^Lembrete: Você tem uma reserva para (.+?) em (.+) em breve\.$', 'Recordatorio: pronto tiene una reserva de \1 en \2.'),
  ('appointment_reminder', 'content', 'sw', 1, '^Lembrete: Você tem uma reserva para (.+?) em (.+) em breve\.$', 'Kikumbusho: una nafasi ya \1 kwa \2 hivi karibuni.'),
  ('accommodation_moderation', 'title', 'en', 1, '^Alojamento aprovado$', 'Accommodation approved'),
  ('accommodation_moderation', 'title', 'fr', 1, '^Alojamento aprovado$', 'Hébergement approuvé'),
  ('accommodation_moderation', 'title', 'es', 1, '^Alojamento aprovado$', 'Alojamiento aprobado'),
  ('accommodation_moderation', 'title', 'sw', 1, '^Alojamento aprovado$', 'Malazi yameidhinishwa'),
  ('accommodation_moderation', 'content', 'en', 1, '^O seu anúncio de alojamento foi aprovado e já está visível\.$', 'Your accommodation listing was approved and is now visible.'),
  ('accommodation_moderation', 'content', 'fr', 1, '^O seu anúncio de alojamento foi aprovado e já está visível\.$', 'Votre annonce d''hébergement a été approuvée et est désormais visible.'),
  ('accommodation_moderation', 'content', 'es', 1, '^O seu anúncio de alojamento foi aprovado e já está visível\.$', 'Su anuncio de alojamiento fue aprobado y ya está visible.'),
  ('accommodation_moderation', 'content', 'sw', 1, '^O seu anúncio de alojamento foi aprovado e já está visível\.$', 'Tangazo lako la malazi limeidhinishwa na sasa linaonekana.'),
  ('accommodation_moderation', 'title', 'en', 2, '^Alojamento rejeitado$', 'Accommodation rejected'),
  ('accommodation_moderation', 'title', 'fr', 2, '^Alojamento rejeitado$', 'Hébergement refusé'),
  ('accommodation_moderation', 'title', 'es', 2, '^Alojamento rejeitado$', 'Alojamiento rechazado'),
  ('accommodation_moderation', 'title', 'sw', 2, '^Alojamento rejeitado$', 'Malazi yamekataliwa'),
  ('accommodation_moderation', 'content', 'en', 2, '^O seu anúncio de alojamento não foi aprovado pela equipa\.$', 'Your accommodation listing was not approved by the team.'),
  ('accommodation_moderation', 'content', 'fr', 2, '^O seu anúncio de alojamento não foi aprovado pela equipa\.$', 'Votre annonce d''hébergement n''a pas été approuvée par l''équipe.'),
  ('accommodation_moderation', 'content', 'es', 2, '^O seu anúncio de alojamento não foi aprovado pela equipa\.$', 'Su anuncio de alojamiento no fue aprobado por el equipo.'),
  ('accommodation_moderation', 'content', 'sw', 2, '^O seu anúncio de alojamento não foi aprovado pela equipa\.$', 'Tangazo lako la malazi halikuidhinishwa na timu.'),
  ('accommodation_moderation', 'title', 'en', 3, '^Alojamento em revisão$', 'Accommodation under review'),
  ('accommodation_moderation', 'title', 'fr', 3, '^Alojamento em revisão$', 'Hébergement en révision'),
  ('accommodation_moderation', 'title', 'es', 3, '^Alojamento em revisão$', 'Alojamiento en revisión'),
  ('accommodation_moderation', 'title', 'sw', 3, '^Alojamento em revisão$', 'Malazi yanakaguliwa'),
  ('accommodation_moderation', 'content', 'en', 3, '^O seu anúncio de alojamento voltou para revisão da equipa\.$', 'Your accommodation listing went back to the team for review.'),
  ('accommodation_moderation', 'content', 'fr', 3, '^O seu anúncio de alojamento voltou para revisão da equipa\.$', 'Votre annonce d''hébergement est repassée en révision par l''équipe.'),
  ('accommodation_moderation', 'content', 'es', 3, '^O seu anúncio de alojamento voltou para revisão da equipa\.$', 'Su anuncio de alojamiento volvió a revisión del equipo.'),
  ('accommodation_moderation', 'content', 'sw', 3, '^O seu anúncio de alojamento voltou para revisão da equipa\.$', 'Tangazo lako la malazi limerudishwa kwa timu kwa ukaguzi.'),
  ('business_moderation', 'title', 'en', 1, '^Página de negócio aprovada$', 'Business page approved'),
  ('business_moderation', 'title', 'fr', 1, '^Página de negócio aprovada$', 'Page professionnelle approuvée'),
  ('business_moderation', 'title', 'es', 1, '^Página de negócio aprovada$', 'Página de negocio aprobada'),
  ('business_moderation', 'title', 'sw', 1, '^Página de negócio aprovada$', 'Ukurasa wa biashara umeidhinishwa'),
  ('business_moderation', 'content', 'en', 1, '^A sua página de negócio foi aprovada e já está visível na plataforma\.$', 'Your business page was approved and is now visible on the platform.'),
  ('business_moderation', 'content', 'fr', 1, '^A sua página de negócio foi aprovada e já está visível na plataforma\.$', 'Votre page professionnelle a été approuvée et est désormais visible sur la plateforme.'),
  ('business_moderation', 'content', 'es', 1, '^A sua página de negócio foi aprovada e já está visível na plataforma\.$', 'Su página de negocio fue aprobada y ya está visible en la plataforma.'),
  ('business_moderation', 'content', 'sw', 1, '^A sua página de negócio foi aprovada e já está visível na plataforma\.$', 'Ukurasa wako wa biashara umeidhinishwa na sasa unaonekana kwenye jukwaa.'),
  ('business_moderation', 'title', 'en', 2, '^Página de negócio rejeitada$', 'Business page rejected'),
  ('business_moderation', 'title', 'fr', 2, '^Página de negócio rejeitada$', 'Page professionnelle refusée'),
  ('business_moderation', 'title', 'es', 2, '^Página de negócio rejeitada$', 'Página de negocio rechazada'),
  ('business_moderation', 'title', 'sw', 2, '^Página de negócio rejeitada$', 'Ukurasa wa biashara umekataliwa'),
  ('business_moderation', 'content', 'en', 2, '^A sua página de negócio não foi aprovada pela equipa\.$', 'Your business page was not approved by the team.'),
  ('business_moderation', 'content', 'fr', 2, '^A sua página de negócio não foi aprovada pela equipa\.$', 'Votre page professionnelle n''a pas été approuvée par l''équipe.'),
  ('business_moderation', 'content', 'es', 2, '^A sua página de negócio não foi aprovada pela equipa\.$', 'Su página de negocio no fue aprobada por el equipo.'),
  ('business_moderation', 'content', 'sw', 2, '^A sua página de negócio não foi aprovada pela equipa\.$', 'Ukurasa wako wa biashara haukuidhinishwa na timu.'),
  ('business_moderation', 'title', 'en', 3, '^Página de negócio em revisão$', 'Business page under review'),
  ('business_moderation', 'title', 'fr', 3, '^Página de negócio em revisão$', 'Page professionnelle en révision'),
  ('business_moderation', 'title', 'es', 3, '^Página de negócio em revisão$', 'Página de negocio en revisión'),
  ('business_moderation', 'title', 'sw', 3, '^Página de negócio em revisão$', 'Ukurasa wa biashara unakaguliwa'),
  ('business_moderation', 'content', 'en', 3, '^A sua página de negócio voltou para revisão da equipa\.$', 'Your business page went back to the team for review.'),
  ('business_moderation', 'content', 'fr', 3, '^A sua página de negócio voltou para revisão da equipa\.$', 'Votre page professionnelle est repassée en révision par l''équipe.'),
  ('business_moderation', 'content', 'es', 3, '^A sua página de negócio voltou para revisão da equipa\.$', 'Su página de negocio volvió a revisión del equipo.'),
  ('business_moderation', 'content', 'sw', 3, '^A sua página de negócio voltou para revisão da equipa\.$', 'Ukurasa wako wa biashara umerudishwa kwa timu kwa ukaguzi.'),
  ('menu_moderation', 'title', 'en', 1, '^Menu de serviços aprovado$', 'Service menu approved'),
  ('menu_moderation', 'title', 'fr', 1, '^Menu de serviços aprovado$', 'Menu de services approuvé'),
  ('menu_moderation', 'title', 'es', 1, '^Menu de serviços aprovado$', 'Menú de servicios aprobado'),
  ('menu_moderation', 'title', 'sw', 1, '^Menu de serviços aprovado$', 'Menyu ya huduma imeidhinishwa'),
  ('menu_moderation', 'content', 'en', 1, '^O seu menu de serviços foi aprovado e já está visível\.$', 'Your service menu was approved and is now visible.'),
  ('menu_moderation', 'content', 'fr', 1, '^O seu menu de serviços foi aprovado e já está visível\.$', 'Votre menu de services a été approuvé et est désormais visible.'),
  ('menu_moderation', 'content', 'es', 1, '^O seu menu de serviços foi aprovado e já está visível\.$', 'Su menú de servicios fue aprobado y ya está visible.'),
  ('menu_moderation', 'content', 'sw', 1, '^O seu menu de serviços foi aprovado e já está visível\.$', 'Menyu yako ya huduma imeidhinishwa na sasa inaonekana.'),
  ('menu_moderation', 'title', 'en', 2, '^Menu de serviços rejeitado$', 'Service menu rejected'),
  ('menu_moderation', 'title', 'fr', 2, '^Menu de serviços rejeitado$', 'Menu de services refusé'),
  ('menu_moderation', 'title', 'es', 2, '^Menu de serviços rejeitado$', 'Menú de servicios rechazado'),
  ('menu_moderation', 'title', 'sw', 2, '^Menu de serviços rejeitado$', 'Menyu ya huduma imekataliwa'),
  ('menu_moderation', 'content', 'en', 2, '^O seu menu de serviços não foi aprovado pela equipa\.$', 'Your service menu was not approved by the team.'),
  ('menu_moderation', 'content', 'fr', 2, '^O seu menu de serviços não foi aprovado pela equipa\.$', 'Votre menu de services n''a pas été approuvé par l''équipe.'),
  ('menu_moderation', 'content', 'es', 2, '^O seu menu de serviços não foi aprovado pela equipa\.$', 'Su menú de servicios no fue aprobado por el equipo.'),
  ('menu_moderation', 'content', 'sw', 2, '^O seu menu de serviços não foi aprovado pela equipa\.$', 'Menyu yako ya huduma haikuidhinishwa na timu.'),
  ('menu_moderation', 'title', 'en', 3, '^Menu de serviços em revisão$', 'Service menu under review'),
  ('menu_moderation', 'title', 'fr', 3, '^Menu de serviços em revisão$', 'Menu de services en révision'),
  ('menu_moderation', 'title', 'es', 3, '^Menu de serviços em revisão$', 'Menú de servicios en revisión'),
  ('menu_moderation', 'title', 'sw', 3, '^Menu de serviços em revisão$', 'Menyu ya huduma inakaguliwa'),
  ('menu_moderation', 'content', 'en', 3, '^O seu menu de serviços voltou para revisão da equipa\.$', 'Your service menu went back to the team for review.'),
  ('menu_moderation', 'content', 'fr', 3, '^O seu menu de serviços voltou para revisão da equipa\.$', 'Votre menu de services est repassé en révision par l''équipe.'),
  ('menu_moderation', 'content', 'es', 3, '^O seu menu de serviços voltou para revisão da equipa\.$', 'Su menú de servicios volvió a revisión del equipo.'),
  ('menu_moderation', 'content', 'sw', 3, '^O seu menu de serviços voltou para revisão da equipa\.$', 'Menyu yako ya huduma imerudishwa kwa timu kwa ukaguzi.'),
  ('post_moderation', 'title', 'en', 1, '^Publicação aprovada$', 'Post approved'),
  ('post_moderation', 'title', 'fr', 1, '^Publicação aprovada$', 'Publication approuvée'),
  ('post_moderation', 'title', 'es', 1, '^Publicação aprovada$', 'Publicación aprobada'),
  ('post_moderation', 'title', 'sw', 1, '^Publicação aprovada$', 'Chapisho limeidhinishwa'),
  ('post_moderation', 'content', 'en', 1, '^A sua publicação foi aprovada e já está visível no feed\.$', 'Your post was approved and is now visible in the feed.'),
  ('post_moderation', 'content', 'fr', 1, '^A sua publicação foi aprovada e já está visível no feed\.$', 'Votre publication a été approuvée et est désormais visible dans le fil.'),
  ('post_moderation', 'content', 'es', 1, '^A sua publicação foi aprovada e já está visível no feed\.$', 'Su publicación fue aprobada y ya está visible en el feed.'),
  ('post_moderation', 'content', 'sw', 1, '^A sua publicação foi aprovada e já está visível no feed\.$', 'Chapisho lako limeidhinishwa na sasa linaonekana kwenye mlisho.'),
  ('post_moderation', 'title', 'en', 2, '^Publicação rejeitada$', 'Post rejected'),
  ('post_moderation', 'title', 'fr', 2, '^Publicação rejeitada$', 'Publication refusée'),
  ('post_moderation', 'title', 'es', 2, '^Publicação rejeitada$', 'Publicación rechazada'),
  ('post_moderation', 'title', 'sw', 2, '^Publicação rejeitada$', 'Chapisho limekataliwa'),
  ('post_moderation', 'content', 'en', 2, '^A sua publicação não foi aprovada pela equipa\.$', 'Your post was not approved by the team.'),
  ('post_moderation', 'content', 'fr', 2, '^A sua publicação não foi aprovada pela equipa\.$', 'Votre publication n''a pas été approuvée par l''équipe.'),
  ('post_moderation', 'content', 'es', 2, '^A sua publicação não foi aprovada pela equipa\.$', 'Su publicación no fue aprobada por el equipo.'),
  ('post_moderation', 'content', 'sw', 2, '^A sua publicação não foi aprovada pela equipa\.$', 'Chapisho lako halikuidhinishwa na timu.'),
  ('post_moderation', 'title', 'en', 3, '^Publicação em revisão$', 'Post under review'),
  ('post_moderation', 'title', 'fr', 3, '^Publicação em revisão$', 'Publication en révision'),
  ('post_moderation', 'title', 'es', 3, '^Publicação em revisão$', 'Publicación en revisión'),
  ('post_moderation', 'title', 'sw', 3, '^Publicação em revisão$', 'Chapisho linakaguliwa'),
  ('post_moderation', 'content', 'en', 3, '^A sua publicação voltou para revisão da equipa\.$', 'Your post went back to the team for review.'),
  ('post_moderation', 'content', 'fr', 3, '^A sua publicação voltou para revisão da equipa\.$', 'Votre publication est repassée en révision par l''équipe.'),
  ('post_moderation', 'content', 'es', 3, '^A sua publicação voltou para revisão da equipa\.$', 'Su publicación volvió a revisión del equipo.'),
  ('post_moderation', 'content', 'sw', 3, '^A sua publicação voltou para revisão da equipa\.$', 'Chapisho lako limerudishwa kwa timu kwa ukaguzi.'),
  ('service_moderation', 'title', 'en', 1, '^Serviço aprovado$', 'Service approved'),
  ('service_moderation', 'title', 'fr', 1, '^Serviço aprovado$', 'Service approuvé'),
  ('service_moderation', 'title', 'es', 1, '^Serviço aprovado$', 'Servicio aprobado'),
  ('service_moderation', 'title', 'sw', 1, '^Serviço aprovado$', 'Huduma imeidhinishwa'),
  ('service_moderation', 'content', 'en', 1, '^O seu serviço foi aprovado e já está visível\.$', 'Your service was approved and is now visible.'),
  ('service_moderation', 'content', 'fr', 1, '^O seu serviço foi aprovado e já está visível\.$', 'Votre service a été approuvé et est désormais visible.'),
  ('service_moderation', 'content', 'es', 1, '^O seu serviço foi aprovado e já está visível\.$', 'Su servicio fue aprobado y ya está visible.'),
  ('service_moderation', 'content', 'sw', 1, '^O seu serviço foi aprovado e já está visível\.$', 'Huduma yako imeidhinishwa na sasa inaonekana.'),
  ('service_moderation', 'title', 'en', 2, '^Serviço rejeitado$', 'Service rejected'),
  ('service_moderation', 'title', 'fr', 2, '^Serviço rejeitado$', 'Service refusé'),
  ('service_moderation', 'title', 'es', 2, '^Serviço rejeitado$', 'Servicio rechazado'),
  ('service_moderation', 'title', 'sw', 2, '^Serviço rejeitado$', 'Huduma imekataliwa'),
  ('service_moderation', 'content', 'en', 2, '^O seu serviço não foi aprovado pela equipa\.$', 'Your service was not approved by the team.'),
  ('service_moderation', 'content', 'fr', 2, '^O seu serviço não foi aprovado pela equipa\.$', 'Votre service n''a pas été approuvé par l''équipe.'),
  ('service_moderation', 'content', 'es', 2, '^O seu serviço não foi aprovado pela equipa\.$', 'Su servicio no fue aprobado por el equipo.'),
  ('service_moderation', 'content', 'sw', 2, '^O seu serviço não foi aprovado pela equipa\.$', 'Huduma yako haikuidhinishwa na timu.'),
  ('service_moderation', 'title', 'en', 3, '^Serviço em revisão$', 'Service under review'),
  ('service_moderation', 'title', 'fr', 3, '^Serviço em revisão$', 'Service en révision'),
  ('service_moderation', 'title', 'es', 3, '^Serviço em revisão$', 'Servicio en revisión'),
  ('service_moderation', 'title', 'sw', 3, '^Serviço em revisão$', 'Huduma inakaguliwa'),
  ('service_moderation', 'content', 'en', 3, '^O seu serviço voltou para revisão da equipa\.$', 'Your service went back to the team for review.'),
  ('service_moderation', 'content', 'fr', 3, '^O seu serviço voltou para revisão da equipa\.$', 'Votre service est repassé en révision par l''équipe.'),
  ('service_moderation', 'content', 'es', 3, '^O seu serviço voltou para revisão da equipa\.$', 'Su servicio volvió a revisión del equipo.'),
  ('service_moderation', 'content', 'sw', 3, '^O seu serviço voltou para revisão da equipa\.$', 'Huduma yako imerudishwa kwa timu kwa ukaguzi.'),
  ('short_moderation', 'title', 'en', 1, '^Short aprovado$', 'Short approved'),
  ('short_moderation', 'title', 'fr', 1, '^Short aprovado$', 'Short approuvé'),
  ('short_moderation', 'title', 'es', 1, '^Short aprovado$', 'Short aprobado'),
  ('short_moderation', 'title', 'sw', 1, '^Short aprovado$', 'Short imeidhinishwa'),
  ('short_moderation', 'content', 'en', 1, '^O teu Short foi aprovado e já está visível na plataforma\.$', 'Your Short was approved and is now visible on the platform.'),
  ('short_moderation', 'content', 'fr', 1, '^O teu Short foi aprovado e já está visível na plataforma\.$', 'Votre Short a été approuvé et est désormais visible sur la plateforme.'),
  ('short_moderation', 'content', 'es', 1, '^O teu Short foi aprovado e já está visível na plataforma\.$', 'Tu Short fue aprobado y ya está visible en la plataforma.'),
  ('short_moderation', 'content', 'sw', 1, '^O teu Short foi aprovado e já está visível na plataforma\.$', 'Short yako imeidhinishwa na sasa inaonekana kwenye jukwaa.'),
  ('short_moderation', 'title', 'en', 2, '^Short recusado$', 'Short declined'),
  ('short_moderation', 'title', 'fr', 2, '^Short recusado$', 'Short refusé'),
  ('short_moderation', 'title', 'es', 2, '^Short recusado$', 'Short rechazado'),
  ('short_moderation', 'title', 'sw', 2, '^Short recusado$', 'Short imekataliwa'),
  ('short_moderation', 'content', 'en', 2, '^O teu Short foi recusado pela moderação\.$', 'Your Short was declined by moderation.'),
  ('short_moderation', 'content', 'fr', 2, '^O teu Short foi recusado pela moderação\.$', 'Votre Short a été refusé par la modération.'),
  ('short_moderation', 'content', 'es', 2, '^O teu Short foi recusado pela moderação\.$', 'Tu Short fue rechazado por la moderación.'),
  ('short_moderation', 'content', 'sw', 2, '^O teu Short foi recusado pela moderação\.$', 'Short yako imekataliwa na udhibiti wa maudhui.'),
  ('short_moderation', 'title', 'en', 3, '^Short removido$', 'Short removed'),
  ('short_moderation', 'title', 'fr', 3, '^Short removido$', 'Short retiré'),
  ('short_moderation', 'title', 'es', 3, '^Short removido$', 'Short eliminado'),
  ('short_moderation', 'title', 'sw', 3, '^Short removido$', 'Short imeondolewa'),
  ('short_moderation', 'content', 'en', 3, '^O teu Short foi removido pela moderação\.$', 'Your Short was removed by moderation.'),
  ('short_moderation', 'content', 'fr', 3, '^O teu Short foi removido pela moderação\.$', 'Votre Short a été retiré par la modération.'),
  ('short_moderation', 'content', 'es', 3, '^O teu Short foi removido pela moderação\.$', 'Tu Short fue eliminado por la moderación.'),
  ('short_moderation', 'content', 'sw', 3, '^O teu Short foi removido pela moderação\.$', 'Short yako imeondolewa na udhibiti wa maudhui.'),
  ('short_moderation', 'title', 'en', 4, '^Short em revisão$', 'Short under review'),
  ('short_moderation', 'title', 'fr', 4, '^Short em revisão$', 'Short en révision'),
  ('short_moderation', 'title', 'es', 4, '^Short em revisão$', 'Short en revisión'),
  ('short_moderation', 'title', 'sw', 4, '^Short em revisão$', 'Short inakaguliwa'),
  ('short_moderation', 'content', 'en', 4, '^O teu Short voltou para revisão da equipa\.$', 'Your Short went back to the team for review.'),
  ('short_moderation', 'content', 'fr', 4, '^O teu Short voltou para revisão da equipa\.$', 'Votre Short est repassé en révision par l''équipe.'),
  ('short_moderation', 'content', 'es', 4, '^O teu Short voltou para revisão da equipa\.$', 'Tu Short volvió a revisión del equipo.'),
  ('short_moderation', 'content', 'sw', 4, '^O teu Short voltou para revisão da equipa\.$', 'Short yako imerudishwa kwa timu kwa ukaguzi.'),
  ('short_moderation', 'title', 'en', 5, '^Short reposto$', 'Short restored'),
  ('short_moderation', 'title', 'fr', 5, '^Short reposto$', 'Short rétabli'),
  ('short_moderation', 'title', 'es', 5, '^Short reposto$', 'Short restablecido'),
  ('short_moderation', 'title', 'sw', 5, '^Short reposto$', 'Short imerejeshwa'),
  ('short_moderation', 'content', 'en', 5, '^O teu Short foi reposto e está novamente visível\.$', 'Your Short was restored and is visible again.'),
  ('short_moderation', 'content', 'fr', 5, '^O teu Short foi reposto e está novamente visível\.$', 'Votre Short a été rétabli et est de nouveau visible.'),
  ('short_moderation', 'content', 'es', 5, '^O teu Short foi reposto e está novamente visível\.$', 'Tu Short fue restablecido y vuelve a estar visible.'),
  ('short_moderation', 'content', 'sw', 5, '^O teu Short foi reposto e está novamente visível\.$', 'Short yako imerejeshwa na inaonekana tena.'),
  ('event_published', 'title', 'en', 1, '^Novo Evento em (.+)$', 'New event in \1'),
  ('event_published', 'title', 'fr', 1, '^Novo Evento em (.+)$', 'Nouvel événement : \1'),
  ('event_published', 'title', 'es', 1, '^Novo Evento em (.+)$', 'Nuevo evento en \1'),
  ('event_published', 'title', 'sw', 1, '^Novo Evento em (.+)$', 'Tukio jipya: \1'),
  ('event_published', 'content', 'en', 1, '^(.+?) — (.+?) em (.+)$', '\1 — \2 in \3'),
  ('event_published', 'content', 'fr', 1, '^(.+?) — (.+?) em (.+)$', '\1 — \2 à \3'),
  ('event_published', 'content', 'es', 1, '^(.+?) — (.+?) em (.+)$', '\1 — \2 en \3'),
  ('event_published', 'content', 'sw', 1, '^(.+?) — (.+?) em (.+)$', '\1 — \2 mjini \3'),
  ('new_companion', 'title', 'en', 1, '^Novo companheiro$', 'New companion'),
  ('new_companion', 'title', 'fr', 1, '^Novo companheiro$', 'Nouveau compagnon'),
  ('new_companion', 'title', 'es', 1, '^Novo companheiro$', 'Nuevo compañero'),
  ('new_companion', 'title', 'sw', 1, '^Novo companheiro$', 'Mwandani mpya'),
  ('new_companion', 'content', 'en', 1, '^(.+) começou a acompanhar-te\.$', '\1 started accompanying you.'),
  ('new_companion', 'content', 'fr', 1, '^(.+) começou a acompanhar-te\.$', '\1 a commencé à vous accompagner.'),
  ('new_companion', 'content', 'es', 1, '^(.+) começou a acompanhar-te\.$', '\1 empezó a acompañarte.'),
  ('new_companion', 'content', 'sw', 1, '^(.+) começou a acompanhar-te\.$', '\1 ameanza kukuandamana.'),
  ('specialist_verification_approved', 'title', 'sw', 1, '^Página verificada$', 'Ukurasa umethibitishwa'),
  ('specialist_verification_rejected', 'title', 'sw', 1, '^Verificação não aprovada$', 'Uthibitishaji haukuidhinishwa'),
  ('specialist_verification_revoked', 'title', 'sw', 1, '^Verificação retirada$', 'Uthibitishaji umeondolewa'),
  ('specialist_verification_approved', 'content', 'sw', 1, '^O HIMMIH confirmou a sua identidade\. A sua página mostra agora o selo de verificação\.$', 'HIMMIH imethibitisha utambulisho wako. Ukurasa wako sasa unaonyesha beji ya uthibitishaji.'),
  ('specialist_verification_rejected', 'content', 'sw', 1, '^O pedido não foi aprovado\. Pode corrigir os dados e enviar outro pedido\.$', 'Ombi halikuidhinishwa. Unaweza kusahihisha maelezo na kutuma ombi jingine.'),
  ('specialist_verification_rejected', 'content', 'sw', 2, '^(.+) Pode corrigir os dados e enviar outro pedido\.$', '\1 Unaweza kusahihisha maelezo na kutuma ombi jingine.'),
  ('panfilo_mode_intro', 'title', 'sw', 1, '^Modo Panfilo\.ai: ligado na sua página$', 'Modo Panfilo.ai: imewashwa kwenye ukurasa wako'),
  ('panfilo_mode_intro', 'content', 'sw', 1, '^O Panfilo\.ai vai poder pedir-lhe propostas para casos que precisam de um especialista humano: serviços que não existem na plataforma, análise de documentos e casos jurídicos\. O Modo Panfilo\.ai está disponível apenas para especialistas verificados e vem ligado por defeito\. No seu painel profissional, em Panfilo\.ai, pode desligá-lo, escolher os formatos, limitar os pedidos por semana ou pausá-lo\. Os pedidos começam assim que a funcionalidade estiver pronta\.$', 'Panfilo.ai itaweza kukuomba mapendekezo kwa kesi zinazohitaji mtaalamu wa kibinadamu: huduma ambazo hazipo kwenye jukwaa, ukaguzi wa nyaraka na kesi za kisheria. Modo Panfilo.ai inapatikana kwa wataalamu waliothibitishwa pekee na imewashwa kwa chaguo-msingi. Katika dashibodi yako ya kitaaluma, chini ya Panfilo.ai, unaweza kuizima, kuchagua miundo, kuwekea kikomo maombi kwa wiki au kuisitisha. Maombi yanaanza mara tu kipengele kitakapokuwa tayari.'),
  ('panfilo_mode_open', 'title', 'sw', 1, '^Os pedidos do Panfilo\.ai estão abertos$', 'Maombi ya Panfilo.ai yamefunguliwa'),
  ('panfilo_mode_open', 'content', 'sw', 1, '^Os membros já podem pedir-lhe propostas através do Panfilo\.ai\. Cada pedido chega ao seu Hub Profissional, em Panfilo\.ai, na app, com 48 horas para enviar uma proposta ou recusar\. Aí pode desligar o modo, escolher os formatos, limitar os pedidos por semana ou pausá-lo\.$', 'Wanachama sasa wanaweza kukuomba mapendekezo kupitia Panfilo.ai. Kila ombi linafika kwenye Kitovu chako cha Kitaaluma, chini ya Panfilo.ai, ndani ya programu, likiwa na saa 48 za kutuma pendekezo au kukataa. Hapo unaweza kuzima hali hii, kuchagua miundo, kuwekea kikomo maombi kwa wiki au kuisitisha.'),
  ('panfilo_request', 'title', 'sw', 1, '^Novo pedido via Panfilo\.ai · (.+)$', 'Ombi jipya kupitia Panfilo.ai · \1'),
  ('panfilo_request_reminder', 'title', 'sw', 1, '^Pedido (.+): faltam 12 horas para responder$', 'Ombi \1: zimebaki saa 12 za kujibu'),
  ('panfilo_request_closed', 'title', 'sw', 1, '^O membro encerrou o pedido (.+)$', 'Mwanachama amefunga ombi \1'),
  ('panfilo_adjustment_asked', 'title', 'sw', 1, '^Pedido (.+): o membro pede um ajuste à sua proposta$', 'Ombi \1: mwanachama anaomba marekebisho ya pendekezo lako'),
  ('panfilo_quote', 'title', 'sw', 1, '^Proposta de o especialista para o pedido (.+)$', 'Pendekezo la mtaalamu kwa ombi \1'),
  ('panfilo_quote', 'title', 'sw', 2, '^Proposta de (.+?) para o pedido (.+)$', 'Pendekezo la \1 kwa ombi \2'),
  ('panfilo_quote_revised', 'title', 'sw', 1, '^Nova proposta de o especialista para o pedido (.+)$', 'Pendekezo jipya la mtaalamu kwa ombi \1'),
  ('panfilo_quote_revised', 'title', 'sw', 2, '^Nova proposta de (.+?) para o pedido (.+)$', 'Pendekezo jipya la \1 kwa ombi \2'),
  ('panfilo_recipient_declined', 'title', 'sw', 1, '^Um especialista não pode aceitar o pedido (.+)$', 'Mtaalamu mmoja hawezi kukubali ombi \1'),
  ('panfilo_quote_expired', 'title', 'sw', 1, '^Uma proposta do pedido (.+) expirou$', 'Muda wa pendekezo moja la ombi \1 umeisha'),
  ('panfilo_adjustment_kept', 'title', 'sw', 1, '^o especialista mantém a proposta do pedido (.+)$', 'Mtaalamu amebaki na pendekezo la ombi \1'),
  ('panfilo_adjustment_kept', 'title', 'sw', 2, '^(.+?) mantém a proposta do pedido (.+)$', '\1 amebaki na pendekezo la ombi \2'),
  ('panfilo_request_expired', 'title', 'sw', 1, '^O pedido (.+) fechou sem proposta aceite$', 'Ombi \1 limefungwa bila pendekezo lililokubaliwa'),
  ('panfilo_request', 'content', 'sw', 1, '^Responda até (.+) no seu Hub Profissional, em Panfilo\.ai\.$', 'Jibu kabla ya \1 katika Kitovu chako cha Kitaaluma, chini ya Panfilo.ai.'),
  ('panfilo_request_reminder', 'content', 'sw', 1, '^O pedido fecha às (.+)\. Envie uma proposta ou recuse-o no seu Hub Profissional\.$', 'Ombi linafungwa \1. Tuma pendekezo au ulikatae katika Kitovu chako cha Kitaaluma.'),
  ('panfilo_request_closed', 'content', 'sw', 1, '^O pedido já não precisa de resposta\. Fica no seu arquivo, sem o texto do membro\.$', 'Ombi halihitaji jibu tena. Linabaki kwenye kumbukumbu yako, bila maandishi ya mwanachama.'),
  ('panfilo_adjustment_asked', 'content', 'sw', 1, '^Responda até (.+): envie uma nova proposta, mantenha a sua ou recuse\.$', 'Jibu kabla ya \1: tuma pendekezo jipya, baki na lako au kataa.'),
  ('panfilo_quote', 'content', 'sw', 1, '^Gratuito · (.+?), válida até (.+)\. Compare as propostas em As minhas marcações, Propostas\.$', 'Bure · \1, halali hadi \2. Linganisha mapendekezo katika Nafasi nilizoweka, Mapendekezo.'),
  ('panfilo_quote', 'content', 'sw', 2, '^(.+?) · (.+?), válida até (.+)\. Compare as propostas em As minhas marcações, Propostas\.$', '\1 · \2, halali hadi \3. Linganisha mapendekezo katika Nafasi nilizoweka, Mapendekezo.'),
  ('panfilo_quote_revised', 'content', 'sw', 1, '^Gratuito · (.+?), válida até (.+)\. Substitui a anterior\.$', 'Bure · \1, halali hadi \2. Linachukua nafasi ya lile la awali.'),
  ('panfilo_quote_revised', 'content', 'sw', 2, '^(.+?) · (.+?), válida até (.+)\. Substitui a anterior\.$', '\1 · \2, halali hadi \3. Linachukua nafasi ya lile la awali.'),
  ('panfilo_recipient_declined', 'content', 'sw', 1, '^Pode pedir ao Panfilo\.ai outros especialistas\.$', 'Unaweza kuiomba Panfilo.ai wataalamu wengine.'),
  ('panfilo_quote_expired', 'content', 'sw', 1, '^A proposta de o especialista já não pode ser aceite\. Pode pedir ao Panfilo\.ai outros especialistas\.$', 'Pendekezo la mtaalamu haliwezi kukubaliwa tena. Unaweza kuiomba Panfilo.ai wataalamu wengine.'),
  ('panfilo_quote_expired', 'content', 'sw', 2, '^A proposta de (.+) já não pode ser aceite\. Pode pedir ao Panfilo\.ai outros especialistas\.$', 'Pendekezo la \1 haliwezi kukubaliwa tena. Unaweza kuiomba Panfilo.ai wataalamu wengine.'),
  ('panfilo_adjustment_kept', 'content', 'sw', 1, '^Gratuito · (.+?), válida até (.+)\. Pode aceitá-la ou pedir ao Panfilo\.ai outros especialistas\.$', 'Bure · \1, halali hadi \2. Unaweza kulikubali au kuiomba Panfilo.ai wataalamu wengine.'),
  ('panfilo_adjustment_kept', 'content', 'sw', 2, '^(.+?) · (.+?), válida até (.+)\. Pode aceitá-la ou pedir ao Panfilo\.ai outros especialistas\.$', '\1 · \2, halali hadi \3. Unaweza kulikubali au kuiomba Panfilo.ai wataalamu wengine.'),
  ('panfilo_request_expired', 'content', 'sw', 1, '^Pode pedir ao Panfilo\.ai outros especialistas\.$', 'Unaweza kuiomba Panfilo.ai wataalamu wengine.');

-- ---------------------------------------------------------------------------
-- 2. The trigger
-- ---------------------------------------------------------------------------
create or replace function public.notifications_localize()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lang text;
  v_title text := new.title;
  v_content text := new.content;
  v_title_done boolean := new.title is null;
  v_content_done boolean := new.content is null;
  r record;
begin
  if new.user_id is null or new.type is null then
    return new;
  end if;
  select lower(left(coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), ''), 'pt'), 2))
    into v_lang
    from public.profiles p
   where p.id = new.user_id;
  if v_lang is null or v_lang not in ('en', 'fr', 'es', 'sw') then
    return new;
  end if;

  for r in
    select t.field, t.pattern, t.template
      from public.notification_translations t
     where t.type = new.type and t.lang = v_lang
     order by t.field, t.position
  loop
    if r.field = 'title' and not v_title_done and v_title ~ r.pattern then
      v_title := regexp_replace(v_title, r.pattern, r.template);
      v_title_done := true;
    elsif r.field = 'content' and not v_content_done and v_content ~ r.pattern then
      v_content := regexp_replace(v_content, r.pattern, r.template);
      v_content_done := true;
    end if;
  end loop;

  new.title := v_title;
  new.content := v_content;
  return new;
exception when others then
  -- A translation never costs a notification: the row goes out as it came.
  return new;
end;
$$;
revoke all on function public.notifications_localize() from public, anon, authenticated;

drop trigger if exists aa_notifications_localize on public.notifications;
create trigger aa_notifications_localize
  before insert on public.notifications
  for each row execute function public.notifications_localize();

-- ---------------------------------------------------------------------------
-- 3. E-mails (and the booking and event notices rendered with them) in Kiswahili
-- ---------------------------------------------------------------------------
-- The same messages render_notification_email writes in en/pt/fr/es, from the same parameters.
-- render_notification_email hands a Kiswahili reader to this function (section 4).
create or replace function public.render_notification_email_sw(p_kind text, p_params jsonb)
returns table(subject text, body text, cta_text text)
language plpgsql
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_customer text := coalesce(nullif(p_params->>'customer_name', ''), 'Mteja');
  v_service text := coalesce(nullif(p_params->>'service_title', ''), 'huduma');
  v_business text := coalesce(nullif(p_params->>'business_name', ''), 'mtaalamu');
  v_slot text := nullif(p_params->>'when_local', '') || coalesce(' (' || nullif(p_params->>'zone', '') || ')', '');
  v_duration text := nullif(p_params->>'duration', '');
  v_video boolean := p_params->>'mode' = 'video';
  v_reason text := nullif(btrim(coalesce(p_params->>'reason', '')), '');
  v_when_line text;
  v_session_lines text;
  v_reason_line text;
  v_missing_count text := coalesce(p_params->>'missing_count', '0');
  v_titles text := coalesce(p_params->>'titles', '');
  v_event text := coalesce(nullif(p_params->>'event_title', ''), 'tukio');
  v_city text := nullif(p_params->>'event_city', '');
  v_date text := nullif(p_params->>'event_date', '');
  v_time text := nullif(p_params->>'event_time', '');
  v_venue text := nullif(p_params->>'event_venue', '');
  v_tz text := nullif(p_params->>'event_timezone', '');
  v_when text;
  v_where text;
begin
  v_when_line := 'Tarehe: ' || v_slot || '.';
  v_session_lines := nullif(concat_ws(' ',
    'Muda: dakika ' || v_duration || '.',
    case when v_video then 'Kipindi ni simu ya video kwenye HIMMIH.' end), '');
  v_reason_line := 'Sababu: ' || v_reason;

  v_when := coalesce(v_date, '');
  if v_time is not null and v_when <> '' then
    v_when := v_when || ' saa ' || v_time;
  elsif v_time is not null then
    v_when := v_time;
  end if;
  if v_tz is not null and v_when <> '' then
    v_when := v_when || ' (' || v_tz || ')';
  end if;
  v_where := concat_ws(', ', v_venue, v_city);

  cta_text := 'Tazama kwenye HIMMIH';

  case p_kind
    when 'booking_request' then
      subject := 'Ombi jipya la kuweka nafasi';
      body := concat_ws(' ', v_customer || ' ameomba kuweka nafasi ya ' || v_service || '.', v_when_line, v_session_lines, 'Likubali au ulikatae kwenye Dashibodi yako.');
    when 'booking_confirmed_owner' then
      subject := 'Nafasi mpya imethibitishwa';
      body := concat_ws(' ', v_customer || ' ameweka nafasi ya ' || v_service || '. Nafasi imethibitishwa kiotomatiki.', v_when_line, v_session_lines);
    when 'booking_confirmed_customer' then
      subject := 'Nafasi imethibitishwa';
      body := concat_ws(' ', 'Nafasi yako ya ' || v_service || ' na ' || v_business || ' imethibitishwa.', v_when_line, v_session_lines);
    when 'booking_approved' then
      subject := 'Ombi la kuweka nafasi limekubaliwa';
      body := concat_ws(' ', 'Ombi lako la kuweka nafasi ya ' || v_service || ' limekubaliwa na ' || v_business || '.', v_when_line, v_session_lines);
    when 'booking_rejected' then
      subject := 'Ombi la kuweka nafasi limekataliwa';
      body := concat_ws(' ', 'Ombi lako la kuweka nafasi ya ' || v_service || ' limekataliwa na ' || v_business || '.', v_when_line, v_reason_line, 'Unaweza kuchagua wakati mwingine.');
    when 'booking_cancelled_owner' then
      subject := 'Nafasi imeghairiwa na mteja';
      body := concat_ws(' ', v_customer || ' ameghairi nafasi ya ' || v_service || '.', v_when_line, v_reason_line);
    when 'booking_cancelled_customer' then
      subject := 'Nafasi imeghairiwa';
      body := concat_ws(' ', 'Nafasi yako ya ' || v_service || ' na ' || v_business || ' imeghairiwa.', v_when_line, v_reason_line);
    when 'booking_expired' then
      subject := 'Muda wa ombi la kuweka nafasi umeisha';
      body := concat_ws(' ', 'Muda wa ombi lako la kuweka nafasi ya ' || v_service || ' na ' || v_business || ' umeisha bila jibu.', v_when_line, 'Unaweza kuchagua wakati mwingine.');
    when 'reminder_1h_customer' then
      subject := 'Kikumbusho: nafasi baada ya saa 1';
      body := concat_ws(' ', 'Nafasi yako ya ' || v_service || ' na ' || v_business || ' inaanza baada ya saa 1.', v_when_line, v_session_lines);
    when 'reminder_24h_customer' then
      subject := 'Kikumbusho: nafasi ndani ya saa 24';
      body := concat_ws(' ', 'Una nafasi ya ' || v_service || ' na ' || v_business || ' ndani ya saa 24 zijazo.', v_when_line, v_session_lines);
    when 'reminder_1h_owner' then
      subject := 'Kikumbusho: nafasi baada ya saa 1';
      body := concat_ws(' ', v_customer || ' ana nafasi ya ' || v_service || ' nawe baada ya saa 1.', v_when_line, v_session_lines);
    when 'reminder_24h_owner' then
      subject := 'Kikumbusho: nafasi ndani ya saa 24';
      body := concat_ws(' ', v_customer || ' ana nafasi ya ' || v_service || ' nawe ndani ya saa 24 zijazo.', v_when_line, v_session_lines);
    when 'scheduling_setup' then
      subject := 'Weka ratiba yako ya kuweka nafasi';
      body := 'Weka saa za eneo lako na uthibitishe ratiba yako ya kila wiki ili upokee nafasi tena.';
    when 'journey_docs' then
      subject := 'Nyaraka zinazosubiri katika safari yako';
      body := 'Una nyaraka ' || v_missing_count || ' za kukamilisha katika safari yako: ' || v_titles || '.';
    when 'event_registered' then
      subject := 'Usajili umethibitishwa: ' || v_event;
      body := 'Ushiriki wako katika ' || v_event || ' umethibitishwa.'
           || case when v_when <> '' then ' Tarehe: ' || v_when || '.' else '' end
           || case when v_where <> '' then ' Mahali: ' || v_where || '.' else '' end
           || ' Tutakutumia kikumbusho siku moja kabla.';
    when 'event_rejected' then
      subject := 'Ombi halikukubaliwa: ' || v_event;
      body := 'Ombi lako la kushiriki katika ' || v_event || ' halikukubaliwa wakati huu.'
           || case when v_when <> '' then ' Tarehe ya tukio: ' || v_when || '.' else '' end
           || ' Hakuna kiasi kilichorekodiwa. Unaweza kuzungumza na uongozi wa jumuiya au kutafuta matukio mengine.';
    when 'event_reminder' then
      subject := 'Kesho: ' || v_event;
      body := 'Kikumbusho: ' || v_event || ' ni kesho.'
           || case when v_when <> '' then ' Tarehe: ' || v_when || '.' else '' end
           || case when v_where <> '' then ' Mahali: ' || v_where || '.' else '' end
           || ' Beba tiketi yako ya QR kwa ajili ya kuingia.';
    else
      subject := null; body := null;
  end case;

  return next;
end;
$function$;
revoke all on function public.render_notification_email_sw(text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The in-place edits
-- ---------------------------------------------------------------------------
do $functions$
declare
  v_edit record;
  v_body text;
  v_def text;
  v_old_count int;
  v_new_count int;
begin
  for v_edit in
    select e.signature, e.old_text, e.new_text
      from (values
        ($e$public.render_notification_email(text, text, jsonb)$e$, $e$BEGIN
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt'$e$, $e$BEGIN
  -- Kiswahili (20261106180000): the same messages, from render_notification_email_sw.
  IF lower(left(coalesce(p_lang, ''), 2)) = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt'$e$),
        ($e$public.booking_notifications_write(uuid[], text[])$e$, $e$when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang$e$, $e$when lc.code in ('en', 'pt', 'fr', 'es', 'sw') then lc.code else 'pt' end as lang$e$),
        ($e$public.request_mfa_reset()$e$, $e$    when 'fr' then 'Reinitialiser votre authentification a deux facteurs'
$e$, $e$    when 'fr' then 'Reinitialiser votre authentification a deux facteurs'
    when 'sw' then 'Weka upya uthibitishaji wako wa hatua mbili'
$e$),
        ($e$public.request_mfa_reset()$e$, $e$    when 'fr' then 'Vous avez demande a reinitialiser l''authentification a deux facteurs de votre compte IMMIH. Cliquez sur le bouton pour la desactiver, puis connectez-vous et reconfigurez-la.'
$e$, $e$    when 'fr' then 'Vous avez demande a reinitialiser l''authentification a deux facteurs de votre compte IMMIH. Cliquez sur le bouton pour la desactiver, puis connectez-vous et reconfigurez-la.'
    when 'sw' then 'Uliomba kuweka upya uthibitishaji wa hatua mbili wa akaunti yako ya HIMMIH. Bofya kitufe hapa chini ili kuuzima, kisha uingie na uuweke tena.'
$e$),
        ($e$public.request_mfa_reset()$e$, $e$    when 'fr' then 'Desactiver l''authentification a deux facteurs'
$e$, $e$    when 'fr' then 'Desactiver l''authentification a deux facteurs'
    when 'sw' then 'Zima uthibitishaji wa hatua mbili'
$e$),
        ($e$public.request_mfa_reset()$e$, $e$    when 'fr' then 'Ce lien fonctionne une seule fois et expire dans 30 minutes.'
$e$, $e$    when 'fr' then 'Ce lien fonctionne une seule fois et expire dans 30 minutes.'
    when 'sw' then 'Kiungo hiki kinafanya kazi mara moja tu na muda wake unaisha baada ya dakika 30.'
$e$),
        ($e$public.request_mfa_reset()$e$, $e$    when 'fr' then 'Si vous n''etes pas a l''origine de cette demande, ignorez cet e-mail : votre compte reste inchange et la double authentification reste active.'
$e$, $e$    when 'fr' then 'Si vous n''etes pas a l''origine de cette demande, ignorez cet e-mail : votre compte reste inchange et la double authentification reste active.'
    when 'sw' then 'Ikiwa si wewe uliyeomba, puuza barua pepe hii — akaunti yako haijabadilika na uthibitishaji wa hatua mbili unabaki umewashwa.'
$e$)
      ) as e(signature, old_text, new_text)
  loop
    -- The two-factor recovery e-mail (20260903160000) is edited where it exists; the others must.
    if to_regprocedure(v_edit.signature) is null then
      if v_edit.signature = 'public.request_mfa_reset()' then
        continue;
      end if;
      raise exception '% does not exist', v_edit.signature;
    end if;
    select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_edit.signature);
    v_new_count := (length(v_body) - length(replace(v_body, v_edit.new_text, ''))) / length(v_edit.new_text);
    if v_new_count = 1 then
      continue; -- already applied
    end if;
    v_old_count := (length(v_body) - length(replace(v_body, v_edit.old_text, ''))) / length(v_edit.old_text);
    if not (v_old_count = 1 and v_new_count = 0) then
      raise exception '% does not hold the text 20261106180000 edits exactly once (found % old, % new), refusing to replace it',
        v_edit.signature, v_old_count, v_new_count;
    end if;

    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_edit.signature));
    insert into public.platform_rollback_20261106180000 (signature, definition)
    values (v_edit.signature, to_jsonb(v_def))
    on conflict (signature) do nothing;
    execute replace(v_def, v_edit.old_text, v_edit.new_text);
  end loop;
end
$functions$;

NOTIFY pgrst, 'reload schema';
