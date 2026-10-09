-- Person-name normalization (migration 20261007150000). Same cases as src/lib/personName.test.ts.
-- Runs inside one transaction that is rolled back; ends with the PASSED notice the runner greps for.
begin;

do $$
declare
  cases text[][] := array[
    array['JOÃO SILVA', 'João Silva'],
    array['joão silva', 'João Silva'],
    array['  maria   da   silva ', 'Maria da Silva'],
    array['MARIA DA SILVA', 'Maria da Silva'],
    array['Maria da Silva', 'Maria da Silva'],
    array['joão Silva', 'João Silva'],
    array['João SILVA', 'João Silva'],
    array['ana-rita costa', 'Ana-Rita Costa'],
    array['o''neil', 'O''Neil'],
    array['JOANA D''ARC', 'Joana d''Arc'],
    array['Pedro d''Ávila', 'Pedro d''Ávila'],
    array['McDonald', 'McDonald'],
    array['Vincent van Gogh', 'Vincent van Gogh'],
    array['JOÃO PAULO II', 'João Paulo II'],
    array['João Paulo II', 'João Paulo II'],
    array['WANG LI', 'Wang Li'],
    array['Wang LI', 'Wang Li'],
    array['ÉLODIE ÇA', 'Élodie Ça'],
    array['de souza', 'De Souza'],
    array['محمد علي', 'محمد علي'],
    array['王小明', '王小明'],
    array['', '']
  ];
  i int;
  got text;
begin
  for i in 1 .. array_length(cases, 1) loop
    got := public.normalize_person_name(cases[i][1]);
    if got is distinct from cases[i][2] then
      raise exception 'normalize_person_name(%) = %, expected %', cases[i][1], got, cases[i][2];
    end if;
    -- Idempotent: a normalized name never changes again.
    if public.normalize_person_name(cases[i][2]) is distinct from cases[i][2] then
      raise exception 'not idempotent for %', cases[i][2];
    end if;
  end loop;
  if public.normalize_person_name(null) is not null then
    raise exception 'null must stay null';
  end if;
end;
$$;

-- The trigger: every write path to profiles.full_name follows the rule.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000a1', 'JOÃO   SILVA');
do $$
begin
  if (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') <> 'João Silva' then
    raise exception 'insert was not normalized';
  end if;
end;
$$;

update public.profiles set full_name = 'maria da silva' where id = '00000000-0000-0000-0000-0000000000a1';
do $$
begin
  if (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') <> 'Maria da Silva' then
    raise exception 'update was not normalized';
  end if;
end;
$$;

-- A row written before this rule keeps its value until its name is edited.
alter table public.profiles disable trigger profiles_normalize_full_name;
update public.profiles set full_name = 'LEGACY NAME' where id = '00000000-0000-0000-0000-0000000000a1';
alter table public.profiles enable trigger profiles_normalize_full_name;
update public.profiles set role = 'user' where id = '00000000-0000-0000-0000-0000000000a1';
do $$
begin
  if (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') <> 'LEGACY NAME' then
    raise exception 'an update of another column must not rewrite the name';
  end if;
end;
$$;

-- Not part of the API surface.
do $$
begin
  if has_function_privilege('anon', 'public.normalize_person_name(text)', 'execute')
     or has_function_privilege('authenticated', 'public.normalize_person_name(text)', 'execute')
     or has_function_privilege('authenticated', 'public.person_name_title_word(text, boolean)', 'execute') then
    raise exception 'helper functions must not be executable by API roles';
  end if;
end;
$$;

do $$ begin raise notice 'ALL PERSON NAME TESTS PASSED'; end $$;
rollback;
