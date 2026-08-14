-- As condicoes das policies RLS entram em cada consulta como filtro, por isso as
-- colunas que elas testam devem estar indexadas. Auditei as 6 tabelas
-- consolidadas: owner_id/author_id/user_id/business_id ja estavam cobertas, e os
-- helpers tambem (user_roles_pkey em user_id para is_admin(); workers_active_idx
-- parcial para worker_has_permission()). Faltavam apenas estas duas colunas de
-- status. Composto com created_at DESC porque a consulta real e sempre
-- "status = <publico> ORDER BY created_at DESC" — mesmo padrao do indice ja
-- existente posts_status_created_at_idx.
create index if not exists business_profiles_status_created_at_idx
  on public.business_profiles (status, created_at desc);

create index if not exists turismo_journeys_status_created_at_idx
  on public.turismo_journeys (status, created_at desc);

analyze public.accommodations;
analyze public.services;
analyze public.bookings;
analyze public.turismo_journeys;
analyze public.business_profiles;
analyze public.posts;
