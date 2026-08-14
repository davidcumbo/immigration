-- services: 9 policies PERMISSIVE -> 4.
-- Achado principal: INSERT/UPDATE/DELETE tinham CADA UM um par literalmente
-- identico, diferindo so no role — uma TO public e outra TO authenticated. Como
-- public ja engloba authenticated, a variante "_authenticated" nunca concedeu
-- nada que a outra nao concedesse: e puro custo de avaliacao. Ficam as TO public.
-- SELECT tinha 3 (publica + approvals + geral) -> 1.
-- RESTRICTIVE compliance_gate_* intocadas.

drop policy if exists "services_delete_owner_authenticated" on public.services;
drop policy if exists "services_insert_owner_authenticated" on public.services;
drop policy if exists "services_update_owner_authenticated" on public.services;

drop policy if exists "services_select_public" on public.services;
drop policy if exists "services_select_worker_approvals" on public.services;
drop policy if exists "services_select_worker_geral" on public.services;

create policy "services_select" on public.services
  for select to public
  using (
    status = 'active'
    or exists (
      select 1 from public.business_profiles bp
      where bp.id = services.business_id
        and bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
    or (select public.worker_has_permission('approvals'))
    or (select public.worker_has_permission('geral'))
  );
