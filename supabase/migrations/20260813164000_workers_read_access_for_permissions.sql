-- Reaching the moderate_*/admin_grant_credits RPCs isn't enough on its own —
-- the admin UI first has to SELECT the pending queue / wallet rows to show
-- them. Those SELECT policies were is_admin()-only (posts/services/menus/
-- accommodations/business_profiles for pending items; ai_credit_wallets/
-- transactions/purchases for other users' rows), so a worker with the
-- matching permission could already approve or grant via RPC but would see
-- an empty list in the UI. Adding one new permissive policy per table rather
-- than editing the existing admin/owner/public ones, matching the pattern
-- already in use on these tables (multiple small policies OR'd together).

create policy posts_select_worker_approvals on public.posts for select to authenticated
  using (public.worker_has_permission('approvals'));

create policy services_select_worker_approvals on public.services for select to authenticated
  using (public.worker_has_permission('approvals'));

create policy interactive_menus_select_worker_approvals on public.interactive_menus for select to authenticated
  using (public.worker_has_permission('approvals'));

create policy accommodations_select_worker_approvals on public.accommodations for select to authenticated
  using (public.worker_has_permission('approvals'));

create policy business_profiles_select_worker_approvals on public.business_profiles for select to authenticated
  using (public.worker_has_permission('approvals'));

create policy ai_credit_wallets_select_worker on public.ai_credit_wallets for select to authenticated
  using (public.worker_has_permission('ai_credits'));

create policy ai_credit_transactions_select_worker on public.ai_credit_transactions for select to authenticated
  using (public.worker_has_permission('ai_credits'));

create policy ai_credit_purchases_select_worker on public.ai_credit_purchases for select to authenticated
  using (public.worker_has_permission('ai_credits'));
