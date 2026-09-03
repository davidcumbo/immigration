-- Self-service two-factor (TOTP) recovery, the way mainstream platforms do it: the user who
-- lost their authenticator asks for a recovery link, and it is emailed to THEIR OWN account
-- address. Clicking it disables 2FA so they can sign in and enrol again.
--
-- Why this is safe (and not a backdoor around MFA):
--   * Requesting requires an authenticated (aal1) session — i.e. the password is already known.
--     A stranger cannot make recovery mail land in someone's inbox.
--   * The link goes only to auth.users.email, the address that already governs password reset.
--     Email is therefore not being made a weaker root of trust than it already is.
--   * The token is 32 random bytes (256-bit), stored only as a SHA-256 hash, single-use, and
--     expires in 30 minutes. Issuing a new link immediately invalidates any earlier one.
--   * Budget: at most 2 recoveries per rolling 24h AND at least 5h between them, so the flow
--     cannot be used to spam a user's inbox or to grind at the account.

create table if not exists public.mfa_reset_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists mfa_reset_tokens_user_created_idx
  on public.mfa_reset_tokens (user_id, created_at desc);

alter table public.mfa_reset_tokens enable row level security;

-- No RLS policies on purpose: nothing may read or write this table directly — only the two
-- SECURITY DEFINER functions below. Supabase's ALTER DEFAULT PRIVILEGES grants ALL on new public
-- tables to anon AND authenticated, so RLS alone would not be enough; revoke explicitly.
revoke all on table public.mfa_reset_tokens from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1. Request a recovery link. Called by the signed-in-but-2FA-blocked user.
-- ---------------------------------------------------------------------------------------------
create or replace function public.request_mfa_reset()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_email   text;
  v_lang    text;
  v_count   int;
  v_last    timestamptz;
  v_oldest  timestamptz;
  v_token   text;
  v_key     text;
  v_link    text;
  v_subject text;
  v_html    text;
  v_intro   text;
  v_cta     text;
  v_note    text;
  v_ignore  text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Nothing to recover if two-factor is not actually enabled.
  if not exists (
    select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified'
  ) then
    return jsonb_build_object('sent', false, 'reason', 'no_factor');
  end if;

  select count(*), max(created_at), min(created_at)
    into v_count, v_last, v_oldest
    from public.mfa_reset_tokens
   where user_id = v_uid and created_at > now() - interval '24 hours';

  -- At most 2 per rolling 24h.
  if v_count >= 2 then
    return jsonb_build_object(
      'sent', false, 'reason', 'daily_limit',
      'retry_after_seconds', greatest(0, ceil(extract(epoch from (v_oldest + interval '24 hours' - now())))::int)
    );
  end if;

  -- ...and never two inside 5 hours.
  if v_last is not null and v_last > now() - interval '5 hours' then
    return jsonb_build_object(
      'sent', false, 'reason', 'cooldown',
      'retry_after_seconds', greatest(0, ceil(extract(epoch from (v_last + interval '5 hours' - now())))::int)
    );
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then
    return jsonb_build_object('sent', false, 'reason', 'no_email');
  end if;

  select coalesce(nullif(p.language, ''), 'pt') into v_lang from public.profiles p where p.id = v_uid;
  v_lang := coalesce(v_lang, 'pt');

  -- Issuing a new link retires every earlier unused one.
  update public.mfa_reset_tokens set used_at = now()
   where user_id = v_uid and used_at is null;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.mfa_reset_tokens (user_id, token_hash, expires_at)
  values (v_uid, encode(digest(v_token, 'sha256'), 'hex'), now() + interval '30 minutes');

  v_link := 'https://immitrip.com/mfa-reset?token=' || v_token;

  v_subject := case v_lang
    when 'en' then 'Reset your two-factor authentication'
    when 'es' then 'Restablecer tu autenticacion de dos factores'
    when 'fr' then 'Reinitialiser votre authentification a deux facteurs'
    else 'Repor a sua autenticacao de dois fatores' end;
  v_intro := case v_lang
    when 'en' then 'You asked to reset two-factor authentication on your IMMIH account. Click the button below to turn it off, then sign in and set it up again.'
    when 'es' then 'Has solicitado restablecer la autenticacion de dos factores de tu cuenta IMMIH. Pulsa el boton para desactivarla, luego inicia sesion y vuelve a configurarla.'
    when 'fr' then 'Vous avez demande a reinitialiser l''authentification a deux facteurs de votre compte IMMIH. Cliquez sur le bouton pour la desactiver, puis connectez-vous et reconfigurez-la.'
    else 'Pediu para repor a autenticacao de dois fatores da sua conta IMMIH. Clique no botao abaixo para a desativar, depois inicie sessao e volte a configura-la.' end;
  v_cta := case v_lang
    when 'en' then 'Disable two-factor authentication'
    when 'es' then 'Desactivar la autenticacion de dos factores'
    when 'fr' then 'Desactiver l''authentification a deux facteurs'
    else 'Desativar autenticacao de dois fatores' end;
  v_note := case v_lang
    when 'en' then 'This link works once and expires in 30 minutes.'
    when 'es' then 'Este enlace funciona una sola vez y caduca en 30 minutos.'
    when 'fr' then 'Ce lien fonctionne une seule fois et expire dans 30 minutes.'
    else 'Este link funciona uma unica vez e expira em 30 minutos.' end;
  v_ignore := case v_lang
    when 'en' then 'If you did not request this, ignore this email — your account is unchanged and two-factor stays on.'
    when 'es' then 'Si no lo solicitaste, ignora este correo: tu cuenta no cambia y la verificacion en dos pasos sigue activa.'
    when 'fr' then 'Si vous n''etes pas a l''origine de cette demande, ignorez cet e-mail : votre compte reste inchange et la double authentification reste active.'
    else 'Se nao foi voce a pedir, ignore este email — a sua conta fica inalterada e a verificacao em dois passos continua ativa.' end;

  v_html :=
    '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:520px">' ||
    '<p>' || v_intro || '</p>' ||
    '<p style="margin:28px 0"><a href="' || v_link || '" style="background:#2E6194;color:#fff;padding:12px 20px;border-radius:4px;text-decoration:none;display:inline-block">' || v_cta || '</a></p>' ||
    '<p style="color:#555;font-size:13px">' || v_note || '</p>' ||
    '<p style="color:#555;font-size:13px">' || v_ignore || '</p>' ||
    '</div>';

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then
    return jsonb_build_object('sent', false, 'reason', 'mail_unavailable');
  end if;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', 'IMMIH <noreply@immitrip.com>',
      'to', jsonb_build_array(v_email),
      'subject', v_subject,
      'html', v_html
    )
  );

  -- Masked so the UI can say exactly where it went without exposing the address.
  return jsonb_build_object(
    'sent', true,
    'email_masked', left(v_email, 1) || '***@' || split_part(v_email, '@', 2)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Redeem the link. Reachable by anon: the recovery mail is often opened on a device where the
--    person is not signed in. The 256-bit single-use token is the only credential it accepts.
-- ---------------------------------------------------------------------------------------------
create or replace function public.redeem_mfa_reset(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_row public.mfa_reset_tokens;
begin
  -- Shape check first so a malformed value never reaches the hash/lookup.
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_row
    from public.mfa_reset_tokens
   where token_hash = encode(digest(p_token, 'sha256'), 'hex')
     and used_at is null
     and expires_at > now()
   for update;

  -- One generic answer for expired, already-used and never-existed, so the endpoint cannot be
  -- used to probe which tokens are real.
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  delete from auth.mfa_factors where user_id = v_row.user_id;
  update public.mfa_reset_tokens set used_at = now() where id = v_row.id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.request_mfa_reset() from public, anon;
grant execute on function public.request_mfa_reset() to authenticated;

revoke all on function public.redeem_mfa_reset(text) from public;
grant execute on function public.redeem_mfa_reset(text) to anon, authenticated;
