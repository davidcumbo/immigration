-- Group moderation — who may delete a topic, remove a member, delete a message (migrations
-- 20261009260000 and 20261229220000). Runs inside one transaction that is rolled back; ends with the PASSED notice
-- the runner greps. Impersonates people the way PostgREST does (set local role authenticated +
-- request.jwt.claims), so it exercises the same path a request from the group page takes.
begin;

-- The topic owner may delete a message in that topic (20261229220000).
-- Applied by the runner before this suite when the migration is on the branch.

-- Production's own select on group_members ("Anyone can view group members"); the discovery
-- shim narrows it for its suite, and a DELETE only reaches rows the caller can see.
create policy group_members_select_production on public.group_members for select using (true);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000b3');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'Bento Autor', 'user'),
  ('00000000-0000-0000-0000-0000000000b2', 'Carla Membro', 'user'),
  ('00000000-0000-0000-0000-0000000000b3', 'Dário Membro', 'user');

insert into public.community_groups (id, name) values
  ('00000000-0000-0000-0000-00000000c001', 'Angolanos em Portugal');
insert into public.group_members (group_id, user_id) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000b3');
insert into public.group_topics (id, group_id, name, created_by) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001', 'Vistos', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c001', 'Trabalho', '00000000-0000-0000-0000-0000000000b2');
insert into public.messages (id, group_id, topic_id, sender_id, user_id, text) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'pergunta'),
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b2', 'resposta'),
  ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000c001', null, '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b3', 'no geral'),
  ('00000000-0000-0000-0000-00000000e004', '00000000-0000-0000-0000-00000000c001', null, '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b2', 'outra'),
  ('00000000-0000-0000-0000-00000000e005', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b3', 'no tema');


-- ── 1. A topic: its author or an admin — nobody else ──────────────────────────────────────
do $$
declare n int;
begin
  set local role authenticated;
  -- Carla did not open "Vistos": nothing is deleted, and nothing says otherwise.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
  with d as (delete from public.group_topics where id = '00000000-0000-0000-0000-00000000d001' returning 1)
  select count(*) into n from d;
  if n <> 0 then raise exception 'a member deleted another member''s topic'; end if;

  -- Bento opened it: he may close it, and its messages go with it.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
  with d as (delete from public.group_topics where id = '00000000-0000-0000-0000-00000000d001' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'the author could not delete his own topic (% rows)', n; end if;

  -- The admin may delete any topic — Carla's "Trabalho".
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  with d as (delete from public.group_topics where id = '00000000-0000-0000-0000-00000000d002' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'the admin could not delete a topic (% rows)', n; end if;
  reset role;

  select count(*) into n from public.messages where topic_id = '00000000-0000-0000-0000-00000000d001';
  if n <> 0 then raise exception 'a deleted topic kept % messages', n; end if;
end $$;

-- ── 2. Membership: yourself, or an admin ──────────────────────────────────────────────────
do $$
declare n int;
begin
  set local role authenticated;
  -- Carla cannot remove Dário…
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
  with d as (delete from public.group_members
              where group_id = '00000000-0000-0000-0000-00000000c001'
                and user_id = '00000000-0000-0000-0000-0000000000b3' returning 1)
  select count(*) into n from d;
  if n <> 0 then raise exception 'a member removed another member'; end if;

  -- …but she can leave.
  with d as (delete from public.group_members
              where group_id = '00000000-0000-0000-0000-00000000c001'
                and user_id = '00000000-0000-0000-0000-0000000000b2' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'a member could not leave the group (% rows)', n; end if;

  -- The admin removes Dário.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  with d as (delete from public.group_members
              where group_id = '00000000-0000-0000-0000-00000000c001'
                and user_id = '00000000-0000-0000-0000-0000000000b3' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'the admin could not remove a member (% rows)', n; end if;
  reset role;
end $$;

-- ── 3. A message: its sender, an admin, or the topic owner ───────────────────────────────
do $$
declare n int;
begin
  set local role authenticated;
  -- Bento (still a member) can read Carla's message but cannot delete it.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
  with d as (delete from public.messages where id = '00000000-0000-0000-0000-00000000e004' returning 1)
  select count(*) into n from d;
  if n <> 0 then raise exception 'a member deleted another member''s message'; end if;

  -- The admin deletes Dário's message in the group.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  with d as (delete from public.messages where id = '00000000-0000-0000-0000-00000000e003' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'the admin could not delete a group message (% rows)', n; end if;

  -- And Carla — no longer a member — still deletes her own.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
  with d as (delete from public.messages where id = '00000000-0000-0000-0000-00000000e004' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'a sender could not delete her own message (% rows)', n; end if;

  reset role;
  -- Section 1 already closed the first topics, so this check uses a new one.
  insert into public.group_topics (id, group_id, name, created_by) values
    ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000c001', 'Documentos', '00000000-0000-0000-0000-0000000000b1');
  insert into public.messages (id, group_id, topic_id, sender_id, user_id, text) values
    ('00000000-0000-0000-0000-00000000e006', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b3', 'neste tema');
  set local role authenticated;

  -- The topic owner deletes a message that is not theirs, in that topic only.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
  with d as (delete from public.messages where id = '00000000-0000-0000-0000-00000000e006' returning 1)
  select count(*) into n from d;
  if n <> 0 then raise exception 'a member who did not create the topic deleted its message'; end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
  with d as (delete from public.messages where id = '00000000-0000-0000-0000-00000000e006' returning 1)
  select count(*) into n from d;
  if n <> 1 then raise exception 'the topic owner could not delete a message in that topic (% rows)', n; end if;
  reset role;
end $$;

-- ── 4. Nothing else became deletable ──────────────────────────────────────────────────────
do $$
declare n int;
begin
  select count(*) into n from pg_policy
   where polrelid in ('public.group_topics'::regclass, 'public.group_members'::regclass, 'public.messages'::regclass)
     and polcmd = 'd';
  -- group_topics: author-or-admin · group_members: leave, admin · messages: own, admin, topic owner.
  if n <> 6 then raise exception 'expected 6 delete policies on the group tables, found %', n; end if;
end $$;

do $$ begin raise notice 'ALL GROUP MODERATION TESTS PASSED'; end $$;
rollback;
