-- Specialist verification requires private document keys (20261222160000). Rolled back.
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000d301');
insert into public.profiles (id, full_name, role)
values ('00000000-0000-4000-8000-00000000d301', 'Specialist', 'user');
insert into public.business_profiles (id, owner_id, status, is_verified)
values ('00000000-0000-4000-8000-00000000d3b1', '00000000-0000-4000-8000-00000000d301', 'active', false);

do $$
declare
  v_count integer;
begin
  if not public.specialist_doc_key_ok(
    'private/specialist-docs/00000000-0000-4000-8000-00000000d301/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
    '00000000-0000-4000-8000-00000000d301'
  ) then
    raise exception 'own private key should be accepted';
  end if;
  if public.specialist_doc_key_ok(
    'private/specialist-docs/00000000-0000-4000-8000-00000000d302/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
    '00000000-0000-4000-8000-00000000d301'
  ) then
    raise exception 'another account key should be refused';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d301', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000d301', 'role', 'authenticated')::text, true);
  begin
    perform public.specialist_request_verification(
      '00000000-0000-4000-8000-00000000d3b1',
      'Nome Legal',
      'PT',
      '123456789',
      null, null, null, null, null, null,
      null, null, null
    );
    raise exception 'verification without private docs should fail';
  exception
    when others then
      if sqlerrm is distinct from 'specialist: send the identity document, the selfie and the profession proof'
         and sqlerrm not like '%docs_required%' then
        raise;
      end if;
  end;

  begin
    perform public.specialist_request_verification(
      '00000000-0000-4000-8000-00000000d3b1',
      'Nome Legal',
      'PT',
      '123456789',
      null, null, null, null, null, null,
      'private/specialist-docs/00000000-0000-4000-8000-00000000d302/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
      'private/specialist-docs/00000000-0000-4000-8000-00000000d301/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
      'private/specialist-docs/00000000-0000-4000-8000-00000000d301/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg'
    );
    raise exception 'another account document key should fail';
  exception
    when others then
      if sqlerrm is distinct from 'specialist: send the identity document, the selfie and the profession proof'
         and sqlerrm not like '%docs_required%' then
        raise;
      end if;
  end;

  begin
    perform public.specialist_request_verification(
      '00000000-0000-4000-8000-00000000d3b1',
      'Nome Legal',
      'PT',
      '123456789',
      null, null, null, null, null, null,
      'https://example.invalid/id.jpg',
      'private/specialist-docs/00000000-0000-4000-8000-00000000d301/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
      'private/specialist-docs/00000000-0000-4000-8000-00000000d301/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg'
    );
    raise exception 'a public document URL should fail';
  exception
    when others then
      if sqlerrm is distinct from 'specialist: send the identity document, the selfie and the profession proof'
         and sqlerrm not like '%docs_required%' then
        raise;
      end if;
  end;

  select count(*) into v_count from public.specialist_verifications
   where business_id = '00000000-0000-4000-8000-00000000d3b1';
  if v_count <> 0 then
    raise exception 'a refused verification was stored';
  end if;

  perform public.specialist_request_verification(
    '00000000-0000-4000-8000-00000000d3b1',
    'Nome Legal',
    'PT',
    '123456789',
    null, null, null, null, null, null,
    'private/specialist-docs/00000000-0000-4000-8000-00000000d301/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
    'private/specialist-docs/00000000-0000-4000-8000-00000000d301/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
    'private/specialist-docs/00000000-0000-4000-8000-00000000d301/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg'
  );

  select count(*) into v_count
    from public.specialist_verifications
   where business_id = '00000000-0000-4000-8000-00000000d3b1'
     and id_document_key = 'private/specialist-docs/00000000-0000-4000-8000-00000000d301/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg'
     and selfie_key = 'private/specialist-docs/00000000-0000-4000-8000-00000000d301/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg'
     and profession_key = 'private/specialist-docs/00000000-0000-4000-8000-00000000d301/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
  if v_count <> 1 then
    raise exception 'accepted verification did not keep the private document keys';
  end if;
end $$;

do $$ begin raise notice 'PASSED specialist_private_docs'; end $$;
rollback;
