-- Names are written the way names are written: every name starts with a capital letter, and a
-- name typed all in capitals ("JOÃO SILVA") or all in lower case ("joão silva") becomes
-- "João Silva". Owner's rule, 2026-10-07.
--
-- The SAME rule as src/lib/personName.ts (the auth form and the Worker gateway). It is applied
-- here, on every write to profiles.full_name, so a name that reaches the table by any path —
-- the sign-up trigger (handle_new_user_profile, including Google sign-in), the profile editor
-- (a direct PostgREST update) — follows it. supabase/tests/person_name_normalization.sql and
-- src/lib/personName.test.ts share their cases; change one, change both.
--
-- It only ever rewrites letter case and whitespace and never refuses a value: refusing here would
-- also refuse the INSERT that creates a Google member's profile. Which characters a name may
-- contain is checked by the Worker gateway on the registration form; length and control
-- characters by enforce_platform_text_safety, which already guards this column.
--
-- What a careful person typed is respected: in a mixed-case name only a word typed entirely in
-- capitals is rewritten and a lower-case first letter is raised, so "Maria da Silva", "McDonald",
-- "van Gogh" and "João Paulo II" stay exactly as written.

create or replace function public.person_name_upper_first(value text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select upper(left(value, 1)) || substr(value, 2)
$$;

-- "maria-josé" → "Maria-José", "o'neil" → "O'Neil", "d'arc" (not first) → "d'Arc".
create or replace function public.person_name_title_word(word text, is_first boolean)
returns text
language plpgsql
immutable
parallel safe
set search_path = pg_catalog
as $$
declare
  lowered text := lower(word);
  part text;
  parts text[] := '{}';
  apostrophe int;
  prefix text;
begin
  if not is_first and lowered = any (array['da','das','de','del','della','delle','den','der','des','di','do','dos','du',
                                           'e','la','le','ten','ter','van','von','y','zu']) then
    return lowered;
  end if;
  -- Generational suffixes only; a general Roman-numeral pattern would catch surnames like Li or Xi.
  if not is_first and upper(word) = any (array['II','III','IV','VI','VII','VIII','IX']) then
    return upper(word);
  end if;
  foreach part in array string_to_array(lowered, '-') loop
    apostrophe := least(nullif(strpos(part, ''''), 0), nullif(strpos(part, '’'), 0), nullif(strpos(part, 'ʼ'), 0));
    if apostrophe = 2 then
      prefix := left(part, 1);
      parts := parts || ((case when not is_first and prefix in ('d', 'l') then prefix else upper(prefix) end)
                         || substr(part, 2, 1)
                         || public.person_name_upper_first(substr(part, 3)));
    else
      parts := parts || public.person_name_upper_first(part);
    end if;
  end loop;
  return array_to_string(parts, '-');
end;
$$;

create or replace function public.normalize_person_name(raw text)
returns text
language plpgsql
immutable
parallel safe
set search_path = pg_catalog
as $$
declare
  collapsed text;
  words text[];
  word text;
  result text[] := '{}';
  i int;
begin
  if raw is null then
    return null;
  end if;
  collapsed := btrim(regexp_replace(normalize(raw, nfc), '\s+', ' ', 'g'));
  if collapsed = '' then
    return '';
  end if;
  words := string_to_array(collapsed, ' ');

  -- Typed all in capitals or all in lower case: rewrite every word.
  if collapsed = upper(collapsed) or collapsed = lower(collapsed) then
    for i in 1 .. array_length(words, 1) loop
      result := result || public.person_name_title_word(words[i], i = 1);
    end loop;
    return array_to_string(result, ' ');
  end if;

  -- Mixed case: keep the member's own casing, fixing only shouted words and a lower-case start.
  for i in 1 .. array_length(words, 1) loop
    word := words[i];
    if length(regexp_replace(word, '[^[:alpha:]]', '', 'g')) >= 2
       and word = upper(word)
       and not (word = any (array['II','III','IV','VI','VII','VIII','IX'])) then
      result := result || public.person_name_title_word(word, i = 1);
    elsif i = 1 then
      result := result || public.person_name_upper_first(word);
    elsif (word = lower(word) and word = any (array['da','das','de','del','della','delle','den','der','des','di','do','dos','du',
                                                     'e','la','le','ten','ter','van','von','y','zu']))
          or word ~ '^[dl][''’ʼ]' then
      result := result || word;
    elsif left(word, 1) <> upper(left(word, 1)) then
      result := result || public.person_name_upper_first(word);
    else
      result := result || word;
    end if;
  end loop;
  return array_to_string(result, ' ');
end;
$$;

-- SECURITY DEFINER so the helpers above can stay closed to the API roles: the trigger only
-- rewrites NEW.full_name of the row being written, nothing else.
create or replace function public.profiles_normalize_full_name()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.full_name is not null and (tg_op = 'INSERT' or new.full_name is distinct from old.full_name) then
    new.full_name := public.normalize_person_name(new.full_name);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_normalize_full_name on public.profiles;
create trigger profiles_normalize_full_name
  before insert or update of full_name on public.profiles
  for each row execute function public.profiles_normalize_full_name();

-- Names already stored follow the same rule. Measured in production on 2026-10-07 (rehearsed
-- inside a rolled-back transaction): 8 of 28 — 3 with only trailing spaces, 3 with a word typed
-- in capitals, 2 with lower-case words. Letter case and spacing only, as above.
update public.profiles
   set full_name = public.normalize_person_name(full_name)
 where full_name is not null
   and full_name <> public.normalize_person_name(full_name);

-- Pure helpers: not part of the API surface (anon has no database access at all).
revoke all on function public.person_name_upper_first(text) from public, anon, authenticated;
revoke all on function public.person_name_title_word(text, boolean) from public, anon, authenticated;
revoke all on function public.normalize_person_name(text) from public, anon, authenticated;
revoke all on function public.profiles_normalize_full_name() from public, anon, authenticated;
