-- turismo_journeys: 8 policies PERMISSIVE -> 4. Aqui nao ha fusao logica nenhuma:
-- cada comando tinha DUAS policies com qual literalmente identico (uma nomeada em
-- portugues, outra em ingles, de migrations diferentes). Basta largar a duplicada.
-- Mantidos os nomes em ingles. RESTRICTIVE compliance_gate_* intocadas.
-- NOTA: as policies de UPDATE tinham with_check NULL — nesse caso o Postgres
-- reutiliza a expressao do USING, por isso a recriada mantem with_check NULL.

drop policy if exists "Permitir exclusão pelo proprietário" on public.turismo_journeys;
drop policy if exists "Permitir inserção por usuários autenticados" on public.turismo_journeys;
drop policy if exists "Permitir leitura pública de jornadas publicadas" on public.turismo_journeys;
drop policy if exists "Permitir atualização pelo proprietário" on public.turismo_journeys;
