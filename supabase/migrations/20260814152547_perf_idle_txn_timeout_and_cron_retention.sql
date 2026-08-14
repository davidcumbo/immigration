-- idle_in_transaction_session_timeout estava desligado (0) globalmente. Uma transacao
-- esquecida a meio (ex: cliente que abre uma transacao e nunca fecha) segurava uma
-- conexao para sempre numa instancia com apenas 60 conexoes disponiveis.
ALTER ROLE authenticated SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE anon SET idle_in_transaction_session_timeout = '15s';

-- cron.job_run_details tinha 42806 linhas / 7.6MB, nunca purgado — a maior tabela
-- do banco, e a unica sem indice util (seq scan de 38533 linhas medido no advisor).
-- Adiciona um job diario que mantem so os ultimos 7 dias de historico.
select cron.schedule(
  'purge-cron-job-run-details',
  '30 5 * * *',  -- diario as 05:30 UTC, fora dos horarios dos outros jobs
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
