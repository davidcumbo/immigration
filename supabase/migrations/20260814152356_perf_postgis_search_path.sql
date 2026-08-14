-- As RPCs geograficas tinham search_path=public (sem `extensions`), obrigando o
-- PostGIS a resolver extensions.spatial_ref_sys sem o apanhar pelo search_path.
--
-- Medicao (EXPLAIN ANALYZE, BUFFERS) em ligacao FRIA: ~220-300 ms e 893-1171
-- buffers para devolver ZERO linhas — exatamente o tamanho de spatial_ref_sys
-- (7144 kB / 893 paginas). Repetindo a mesma chamada na MESMA ligacao, cai para
-- 0.66 ms / 2 buffers.
--
-- Ou seja: o grosso do custo era resolucao de catalogo/plano por ligacao nova,
-- nao trabalho por pedido em regime estavel. O fix continua certo (evita esse
-- trabalho de todo), mas nao esperar dele ~300 ms de ganho em cada chamada em
-- producao, onde o PostgREST reutiliza ligacoes.
ALTER FUNCTION public.get_nearby_geo_pins(double precision, double precision, double precision)
  SET search_path = public, extensions;

ALTER FUNCTION public.get_nearby_turismo_stories(double precision, double precision, double precision)
  SET search_path = public, extensions;
