-- Shorts completion and attachment take only the Worker's proof.
--
-- APPLY ONLY AFTER the Worker that calls shorts_complete_upload_signed() and shorts_attach_media_signed()
-- (20261107190500_member_integrity_and_privacy.sql) is deployed: the Worker deployed before that change
-- calls shorts_complete_upload() and shorts_attach_media() with the member's token, and this file closes
-- both to clients. Applied too early, every Short upload would fail at its last step until the deploy, so
-- the file refuses to run until at least one upload session was completed through the signed path
-- (short_uploads.completed_signed_at, set by shorts_complete_upload_signed). After the deploy, one Short
-- uploaded through the app is enough.
--
-- WHY. Both functions accept the caller's "measured" facts (duration, dimensions, codecs, the final object
-- paths). The Worker measures the assembled bytes (probeMp4, checkDeliveryProfile) and the database re-checks
-- the ranges, but a member calling the RPCs directly could publish a Short the Worker never measured, or race
-- the Worker's own completion with a 0.01-second duration that saturates the ranking's watch ratio. The signed
-- twins run the same bodies after verifying the Worker's HMAC, so nothing but the entry point changes. No
-- legitimate caller needs the unsigned entry points once the Worker signs: the site never calls them, and the
-- signed twins reach them as their owner.
--
-- ROLLBACK: grant execute on function public.shorts_complete_upload(uuid, bigint, jsonb),
--   public.shorts_attach_media(uuid, text, text, text, text, bigint) to authenticated;

set local lock_timeout = '5s';

do $guard$
begin
  if to_regprocedure('public.shorts_complete_upload_signed(uuid,bigint,text,bigint,text)') is null
     or to_regprocedure('public.shorts_attach_media_signed(uuid,text,text,text,text,bigint,bigint,text)') is null then
    raise exception 'shorts: the signed functions are missing; apply 20261107190500 first';
  end if;
  if not exists (select 1 from public.short_uploads u where u.completed_signed_at is not null) then
    raise exception 'shorts: no upload has been completed through shorts_complete_upload_signed yet; deploy the Worker that signs, upload one Short, then apply this file';
  end if;
end;
$guard$;

revoke execute on function public.shorts_complete_upload(uuid, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.shorts_attach_media(uuid, text, text, text, text, bigint) from public, anon, authenticated;
-- The service role keeps them, as production grants it today.
grant execute on function public.shorts_complete_upload(uuid, bigint, jsonb),
  public.shorts_attach_media(uuid, text, text, text, text, bigint) to service_role;

do $check$
begin
  if has_function_privilege('authenticated', 'public.shorts_complete_upload(uuid,bigint,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.shorts_attach_media(uuid,text,text,text,text,bigint)', 'execute')
     or has_function_privilege('anon', 'public.shorts_complete_upload(uuid,bigint,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.shorts_attach_media(uuid,text,text,text,text,bigint)', 'execute') then
    raise exception 'shorts: the unsigned completion functions are still executable by clients';
  end if;
  if not has_function_privilege('service_role', 'public.shorts_complete_upload(uuid,bigint,jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.shorts_attach_media(uuid,text,text,text,text,bigint)', 'execute') then
    raise exception 'shorts: the service role lost the unsigned completion functions';
  end if;
  if not has_function_privilege('authenticated', 'public.shorts_complete_upload_signed(uuid,bigint,text,bigint,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.shorts_attach_media_signed(uuid,text,text,text,text,bigint,bigint,text)', 'execute') then
    raise exception 'shorts: the signed functions are not granted to members; apply 20261107190500 first';
  end if;
end;
$check$;
