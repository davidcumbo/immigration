# Prompt de deploy — a auditoria de segurança de 2026-11-07, a secção HIMMIH Business e o vocabulário próprio

Cole este prompt na sessão da máquina (com `wrangler` autenticado e acesso à produção). A decisão de publicar
é do dono, passo a passo e pela ordem indicada. **Inclui tudo o que o `main` tem até `059f209`** (o guia da
primeira vez e a fila das transferências do Business e do Ads), por isso publicar daqui não desfaz nada.

## O que entra

- **Worker (`immigration`)** — as correções de código da auditoria:
  - `/media/` deixa de servir vídeos de Shorts e de stories e as cópias em quarentena (só pelas rotas com
    token); corpos de pedido lidos sempre com limite; o leitor de MP4 recusa caixas truncadas ou gigantes;
    capas de Shorts e stories passam pelo perfil de imagem; `/api/delete` recusa as selfies das provas de
    transferência; limites por conta nas leituras partilhadas (feed, comentários de stories, perfil,
    sugestões) e no cursor do feed inicial; tokens de reprodução com orçamento por conta.
  - Panfilo.ai: as rondas de ferramentas pagam-se em todas as saídas; nenhuma chamada passa o que a reserva
    cobre; nomes de outros membros fora do que o modelo lê; **o reembolso de uma chamada falhada passa a ser
    assinado pelo Worker** (`refund_ai_usage_signed`, chave `AI_REVIEW_SIGNING_KEY`, que já existe).
  - Imagens das ofertas de parceiros pelo armazenamento medido.
  - A consola: `/api/console/signout` só numa navegação de página.
- **Site (`immi7`)** — o mesmo build serve immitrip.com, Business e Ads:
  - links e endereços de media julgados pelo que o navegador resolve; o microfone do chat de grupo libertado;
  - os nomes próprios da plataforma (nenhum nome de outra plataforma fora dos pontos de integração);
  - textos novos do Ads e do Business para as recusas das migrações de hoje;
  - **Pages Functions**: qualquer pedido num endereço `*.pages.dev` é redirecionado para immitrip.com.
- **Consola (`himmih-console`)** — a secção **HIMMIH Business** (todos os pedidos do Business e do Ads:
  pagamentos de planos e créditos, depósitos do Ads, verificações, parceiros e ofertas, campanhas,
  anunciantes, denúncias) e a permissão de funcionário **HIMMIH Business**; a fila das transferências sai de
  Financeiro › Pagamentos para esta secção; Financeiro volta a ser só do administrador.

## As migrações — TODAS JÁ ESTÃO APLICADAS. Não se aplica nenhuma.

Estado da produção lido em 2026-11-07 (`supabase_migrations.schema_migrations`), a mais recente é
**`20261107210000`**. Aplicadas por esta sessão, cada uma ensaiada antes numa transação desfeita:

| Versão | O que fecha |
|---|---|
| `20261107150000_security_emergency_lockdown` | reembolsos de IA abertos a membros; reinserir o próprio perfil como administrador; reescrever mensagens; comentários em nome de outro |
| `20261107160000_ai_refund_worker_signed` | o reembolso passa a exigir a assinatura do Worker |
| `20261107190500_member_integrity_and_privacy` | contadores falsificáveis, data de nascimento e género visíveis, bloqueios ignorados, mensagens de "suporte" falsas, convites que revelam e-mails, entradas sem limite, quotas de IA |
| `20261107191000_second_factor_member_functions` | apagar conta, registar telemóvel e repor o 2FA exigem sessão válida e segundo fator |
| `20261107192000_database_performance` | 26 políticas avaliadas uma vez por consulta; índices |
| `20261107193000_staff_powers` | funcionários sobre o administrador ou sobre si próprios; créditos sem limite; separação de funções nas finanças; banimentos efetivos |
| `20261107194000_staff_second_factor` | todas as funções de staff exigem o segundo fator quando a conta o tem |
| `20261107195000_himmih_ads_money_inventory_hardening` | depósitos reembolsados a pagar anúncios; administrador a confirmar o próprio depósito; inventário público com lances |
| `20261107195100_himmih_business_talent_hardening` | vagas abertas depois de perder a verificação; candidaturas fora da plataforma |
| `20261107210000_console_business_requests` | a permissão HIMMIH Business: só as 21 funções da secção |

As de outras sessões também já estão aplicadas (`20261107140000`, `20261107180000`, `20261107190000`,
`20261107200000`).

- **NÃO corras `supabase db push` nem "aplicar todas as pendentes".** `20261106120200_payments_contract_drop_stripe.sql`
  continua por aplicar e só o dono dos pagamentos decide quando entra.
- **`supabase/pending/` fica como está**: `20261107190600` (fecha as funções de Shorts sem assinatura) e
  `20261107191100` (segundo fator nas tabelas dos membros) esperam por alterações de código que ainda não
  existem; aplicá-las agora partiria os envios de Shorts e o início de sessão. O `README.md` dessa pasta diz o
  que cada uma espera.

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/13-deploy-prompt-2026-11-07-security-audit.md)"`),
por esta ordem, parando em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

1. **Nada se perde do que existe.**
   - O commit publicado da última vez está contido neste: `git merge-base --is-ancestor <commit publicado> HEAD`.
     Se não estiver, **pára e mostra-me**.
   - O `main` atual está contido neste: `git fetch origin main && git merge-base --is-ancestor origin/main HEAD`.
     Se o `main` avançou, **pára e mostra-me**: junta-se primeiro o `main` a este ramo e repetem-se as portas.
   - `git log --oneline <commit publicado>..HEAD` sem nada que não queiras publicar.

2. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check` (inclui a verificação do
   vocabulário), `npm test`, `npm run build`, `npm run build:app`, `npm run console:build`, e as três suites em
   bases descartáveis terminadas em `_test` (`run_ads_db_tests.sh`, `run_business_db_tests.sh` — corre também
   `console_business_requests.sql` — e `run_platform_db_tests.sh`). Nesta sessão passaram todas: 663 ficheiros,
   10 620 testes.

3. **Confirmar as migrações (só leitura)**: `select max(version) from supabase_migrations.schema_migrations`
   → `20261107210000`; e as dez versões da tabela acima existem. Se aparecer uma versão mais recente que não
   conheces, **pára e mostra-me**. Não se aplica nada.

4. **Worker, site e consola**:
   - `npm run cf:deploy` (o Worker `immigration`). Sem segredos nem bindings novos: o reembolso assinado usa
     `AI_REVIEW_SIGNING_KEY`, que já existe. Os Workers `immigration-chatbot`, `immigration-social` e
     `immigration-realtime` não mudam (só comentários): não se publicam.
   - `npm run pages:deploy` (immitrip.com, Business, Ads e as Pages Functions com o redirecionamento de `*.pages.dev`).
   - `npm run console:build && npm run console:deploy` (a consola com a secção HIMMIH Business).

5. **Verificar** com uma conta de teste e com a tua conta de administrador (com o segundo fator):
   - **Consola**: aparece o separador **HIMMIH Business** com as sete subsecções e as contagens; Financeiro ›
     Pagamentos já não tem a fila do Business/Ads. Em Funcionários, a permissão **HIMMIH Business** existe;
     dá-a a um funcionário de teste: ele vê só esta secção (não vê Financeiro) e consegue aprovar um pedido de
     teste; uma organização ou conta de anúncios a que ele pertença é recusada com a mensagem a vermelho.
   - **Media**: um Short e uma story em vídeo continuam a tocar no feed; `https://immitrip.com/media/shorts/final/<id>/video.mp4`
     responde 404. Uma imagem de perfil e a capa de uma publicação continuam a aparecer.
   - **Panfilo.ai**: uma conversa no Painel de Viagem responde e desconta a utilização; uma chamada falhada
     devolve a unidade (o registo de uso fica com `refunded_at`).
   - **pages.dev**: `https://immi7.pages.dev/media/<um ficheiro público>` redireciona (301) para o mesmo caminho em
     immitrip.com.
   - **Mensagens**: abrir uma conversa marca-a como lida; enviar ao suporte chega à equipa.
   - **Conta com 2FA**: apagar a conta pede uma sessão que passou o segundo fator (não apagues a conta real).
   - Os quatro modos (Escuro, Claro, Pink, Preto e branco) e o texto a 200% na secção HIMMIH Business.

6. **Limites conhecidos (não são falhas)**:
   - Funcionários com 2FA ativo só agem de uma sessão que o passou; quem ainda não tem 2FA continua a trabalhar
     até o administrador marcar uma data (`admin_set_staff_second_factor_deadline`).
   - Campanhas que pedem revisor sénior e verificações ENTERPRISE ficam com um administrador do Ads: o
     funcionário da secção vê-as, mas a função recusa.
   - Os nomes de eventos dos registos da IA mudaram (`primary:premium`, `fallback:second-tier`,
     `fallback:third-tier`, `GENERATION_UPSTREAM_ERROR`, `THIRD_TIER_FALLBACK_NOT_CONFIGURED`): um alerta que use
     os nomes antigos tem de ser atualizado.

7. **Se algo correr mal**: `wrangler rollback` (Worker e consola) e a publicação anterior do site. As migrações
   ficam: são compatíveis com o código anterior.

## Passos que só o dono faz (fora deste deploy)

- Cloudflare › My Profile › Authentication: ativar o 2FA; depois, exigir 2FA a todos os membros da conta.
- Nas definições do ambiente da sessão REVISÃO DO CÓDIGO: substituir o segredo "API cloudflare" pelo token novo
  (para criar o Access de `*.immi7.pages.dev` e ler o DNS); no fim, revogar esse token.
- Google Cloud › APIs & Services › Credentials: revogar a chave Gemini que esteve pública no projeto
  `edximmigration` (o projeto já foi apagado).
- Dizer o que é o IP `88.214.172.116` na lista de acesso à base de dados; se não for teu, retira-se.
