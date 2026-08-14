-- last_analyze/last_autoanalyze eram NULL em quase toda a schema public — o planeador
-- nunca teve estatisticas reais (n_live_tup mostrava 0 nalgumas tabelas com dados).
-- Inofensivo hoje (tabelas de poucas linhas), mas garante planos corretos quando crescerem.
ANALYZE;

-- Nas tabelas que vao crescer com uso real, baixar o limiar de autoanalyze para que
-- o autovacuum recolha estatisticas mais cedo em vez de esperar 10% de mudanca relativa
-- (que em tabelas pequenas demora a disparar, e em tabelas grandes é tarde demais).
ALTER TABLE public.posts SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.profiles SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.messages SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.direct_messages SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.notifications SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.bookings SET (autovacuum_analyze_scale_factor = 0.02);
ALTER TABLE public.admin_user_messages SET (autovacuum_analyze_scale_factor = 0.02);
