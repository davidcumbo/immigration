-- L2 create gate (20261229160000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f101'),
  ('00000000-0000-4000-8000-00000000f102');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f101', 'Basic', 'user'),
  ('00000000-0000-4000-8000-00000000f102', 'Trusted', 'user');
update public.trust_levels set level = 1 where user_id = '00000000-0000-4000-8000-00000000f101';
update public.trust_levels set level = 2 where user_id = '00000000-0000-4000-8000-00000000f102';

do $$
begin
  begin
    insert into public.events (id, organizer_id, title)
    values ('00000000-0000-4000-8000-00000000f1a1', '00000000-0000-4000-8000-00000000f101', 'Meetup');
    raise exception 'L1 created an event';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.accommodations (id, owner_id, price, images, status)
    values ('00000000-0000-4000-8000-00000000f1b1', '00000000-0000-4000-8000-00000000f101', 200, '{}', 'pending');
    raise exception 'L1 created an accommodation';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.market_items (id, seller_id, name, description, price, image, status)
    values ('00000000-0000-4000-8000-00000000f1c1', '00000000-0000-4000-8000-00000000f101', 'Bag', 'A bag', 12, '/media/x.jpg', 'draft');
    raise exception 'L1 created a product';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.events (id, organizer_id, title)
  values ('00000000-0000-4000-8000-00000000f1a2', '00000000-0000-4000-8000-00000000f102', 'Meetup');
  insert into public.accommodations (id, owner_id, price, images, status)
  values ('00000000-0000-4000-8000-00000000f1b2', '00000000-0000-4000-8000-00000000f102', 200, '{}', 'pending');
  insert into public.market_items (id, seller_id, name, description, price, image, status)
  values ('00000000-0000-4000-8000-00000000f1c2', '00000000-0000-4000-8000-00000000f102', 'Bag', 'A bag', 12, '/media/x.jpg', 'draft');
end $$;

do $$ begin raise notice 'PASSED l2_create'; end $$;
rollback;
