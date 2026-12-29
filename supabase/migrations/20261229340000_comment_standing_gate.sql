-- A comment insert checks comment standing. The Worker already refuses; the table
-- still accepted a direct insert from a restricted account.
-- Never edit 20261222180000.

create or replace function public.enforce_comment_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.author_id);
begin
  if v_uid is not null and public.trust_feature_restricted('comment', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Comments are restricted on this account.","hint":"trust_restricted_comment"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_comment_standing() from public, anon, authenticated;

drop trigger if exists enforce_comment_standing on public.comments;
create trigger enforce_comment_standing
  before insert on public.comments
  for each row execute function public.enforce_comment_standing();
