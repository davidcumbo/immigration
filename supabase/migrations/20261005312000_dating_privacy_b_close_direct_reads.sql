-- Relationships ("Namoro & Amizade"), step B of two: the direct reads close.
--
-- !! ORDER MATTERS. Apply this ONLY after the frontend that reads through dating_discover()
-- !! and dating_matches() (step A, 20261005311000) is live. The page before it reads
-- !! `dating_profiles` and `dating_likes` directly; with this applied first, its Discover
-- !! tab and its connections would simply be empty.
--
-- After step A nothing legitimate needs another person's row:
--   * discovery and connections come from the two functions, which apply blocks, account
--     status and the mutual-interest rule;
--   * every other reader (the menu, Settings, the page's own form) asks for the caller's
--     own row.
-- So the table answers only for its owner. This is what actually ends the exposure: until
-- here, anyone signed in could still read every participant's WhatsApp and Instagram with a
-- plain select, whatever the page asked for.

drop policy if exists dating_profiles_select on public.dating_profiles;
create policy dating_profiles_select on public.dating_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

-- An interest someone sent you is not yours to read until it is mutual — and then
-- dating_matches() says so. The sender keeps seeing what they sent (and may withdraw it).
drop policy if exists dating_likes_select on public.dating_likes;
create policy dating_likes_select on public.dating_likes
  for select to authenticated
  using (liker_id = (select auth.uid()));
