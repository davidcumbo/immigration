-- External video posts keep a watch URL and refuse guarantee claims (20261222150000). Rolled back.
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000a201');
insert into public.profiles (id, full_name, role)
values ('00000000-0000-4000-8000-00000000a201', 'Poster', 'user');
update public.trust_levels set level = 2 where user_id = '00000000-0000-4000-8000-00000000a201';

do $$
declare
  v_issued bigint;
  v_signature text;
begin
  begin
    insert into public.posts (id, author_id, content, title, status, youtube_url)
    values (
      '00000000-0000-4000-8000-00000000a2a1',
      '00000000-0000-4000-8000-00000000a201',
      'watch',
      'Trip',
      'approved',
      'https://example.invalid/embed'
    );
    raise exception 'a non-watch video URL should fail';
  exception
    when sqlstate 'PGRST' then null;
  end;

  begin
    insert into public.posts (id, author_id, content, title, status, youtube_url)
    values (
      '00000000-0000-4000-8000-00000000a2a2',
      '00000000-0000-4000-8000-00000000a201',
      'Guaranteed visa this month',
      'Trip',
      'approved',
      'https://www.youtube.com/watch?v=abcdefghijk'
    );
    raise exception 'a guarantee claim should fail';
  exception
    when sqlstate 'PGRST' then null;
  end;

  begin
    insert into public.posts (id, author_id, content, title, status, youtube_url)
    values (
      '00000000-0000-4000-8000-00000000a2a3',
      '00000000-0000-4000-8000-00000000a201',
      'A normal trip note',
      'Trip',
      'approved',
      'https://www.youtube.com/watch?v=abcdefghijk'
    );
    raise exception 'a watch URL without a Worker check should fail';
  exception
    when sqlstate 'PGRST' then null;
  end;

  v_issued := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_signature := encode(extensions.hmac(
    convert_to(concat_ws(
      '|',
      'himmih-external-video-v1',
      '00000000-0000-4000-8000-00000000a201',
      'abcdefghijk',
      v_issued::text
    ), 'UTF8'),
    convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'journey_ai_review_signing_key'), 'UTF8'),
    'sha256'
  ), 'hex');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a201', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000a201', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_record_external_video_check('abcdefghijk', v_issued, repeat('0', 64));
    raise exception 'a video check without the Worker signature should fail';
  exception
    when sqlstate 'PGRST' then null;
  end;
  perform public.trust_record_external_video_check('abcdefghijk', v_issued, v_signature);
  reset role;

  insert into public.posts (id, author_id, content, title, status, youtube_url)
  values (
    '00000000-0000-4000-8000-00000000a2a3',
    '00000000-0000-4000-8000-00000000a201',
    'A normal trip note',
    'Trip',
    'approved',
    'https://www.youtube.com/watch?v=abcdefghijk'
  );

  if exists (
    select 1 from public.external_video_checks
     where user_id = '00000000-0000-4000-8000-00000000a201'
       and video_id = 'abcdefghijk'
  ) then
    raise exception 'the video check must be consumed by the insert';
  end if;
end $$;

do $$ begin raise notice 'PASSED external_video_guard'; end $$;
rollback;
