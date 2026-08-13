-- profiles.status was constrained to ('ativado', 'destivado') — the rest of the
-- app (AdminPage.tsx, AdminUserDetail.tsx, translations, and now
-- worker_manage_user) has always used the English vocabulary
-- ('active' | 'deactivated' | 'banned'), so every ban/activate/deactivate on a
-- USER (business_profiles was unaffected — its own status column has always
-- used the English values) has been silently rejected by this constraint
-- since before this feature. Confirmed no function body or RLS policy
-- referenced the old Portuguese values before changing this.

-- Drop the old constraint FIRST: it still only allows ativado/destivado, so
-- rewriting the data to the English vocabulary before dropping it would be
-- rejected by the very constraint being replaced.
alter table public.profiles drop constraint if exists profiles_status_check;

update public.profiles set status = 'active' where status = 'ativado';
update public.profiles set status = 'deactivated' where status = 'destivado';

alter table public.profiles alter column status set default 'active';

alter table public.profiles add constraint profiles_status_check
  check (status = any (array['active', 'deactivated', 'banned']));
