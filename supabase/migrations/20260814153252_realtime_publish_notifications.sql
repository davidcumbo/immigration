-- O frontend subscrevia `notifications` em 4 sitios, mas a tabela nunca esteve na
-- publication supabase_realtime — os badges de notificacao nunca atualizaram sozinhos.
-- Publicada agora que os assinantes foram corrigidos: todos filtram por user_id/business_id
-- e reagem a INSERT (nao a UPDATE, que era um ciclo de feedback com o "marcar como lida").
-- `bookings` fica deliberadamente FORA: baixa frequencia, e os caminhos que a alteram
-- ja fazem refetch explicito.
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
