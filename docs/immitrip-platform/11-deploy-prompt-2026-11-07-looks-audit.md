# Prompt de deploy — os modos verificados em todas as páginas, com o `main` incluído (2026-11-07)

Cole este prompt numa sessão com acesso à produção. A decisão de publicar é do dono, passo a passo e
pela ordem indicada. **Substitui os prompts 09 e 10**: se algum deles ainda não foi publicado, este publica
tudo junto.

O que entra:
- **Os quatro modos e a Acessibilidade** no immitrip.com, no HIMMIH Business e no HIMMIH Ads (prompts 09 e
  10): Escuro, Claro, Pink e Preto e branco; Visão (tamanho do texto, espaço de leitura, contraste alto,
  ajuste padrão com REPOR AJUSTE PADRÃO); o Business e o Ads seguem sempre o modo da conta.
- **A auditoria de todos os modos** (`docs/looks-and-accessibility.md`, "The audit of every look"):
  - as palavras em azul/rosa (links, "Ver tudo") com um tom só para texto que se lê no Claro e no Pink;
  - os títulos escritos sobre fotos — o título das capas do Canvas, o painel das jornadas no feed, o título
    dos artigos do Blog, as etiquetas da publicidade — brancos em todos os modos (no Claro ficavam escuros
    sobre a foto);
  - Descobrir pessoas e Descobrir comunidades seguem o modo;
  - as Mensagens têm Pink e contraste alto;
  - o kit do dashboard (Business, painel do especialista, consola) com cinzentos, verdes e vermelhos legíveis e
    letras pretas sobre o laranja;
  - os tamanhos `sm:`/`md:` e as alturas de linha passam a seguir o tamanho do texto;
  - os modais (44 medidos nos 9 modos): o "Sair" do menu legível no Claro e no Pink; a opção escolhida do filtro
    das Notificações com letras normais (era azul sobre vidro); as caixas do Publicar Alojamento legíveis em
    contraste alto; no cartão de partilha da jornada, "Jornada Interativa" legível no Pink e "Recomendado" branco
    sobre a foto. Em contraste alto os modais ficam sólidos e os fundos ao passar o rato deixam de usar a cor da
    borda.
  Só código do site: nenhuma migração nova para isto.
- **O `main` até `332c6a83` está incluído** (merges `f6064b34`/`4d427156`, `b91917b2` e `662d4fb5`): os seletores
  do menu (aparência e língua, cada opção com a sua cor — o de aparência agora com os quatro modos), o menu
  reorganizado (o "+" e Educação abrem como seletores, o Panfilo escreve-se no menu, o menu nunca rola), a prova
  das transferências, os textos em Kiswahili, a página que fica presa por baixo de uma camada aberta no iPhone e
  os avisos de decisão dos pagamentos (a migração destes, `20261107100000_payment_decision_notices`, **já está
  aplicada em produção** pelo seu dono; não se volta a aplicar). Publicar daqui **não desfaz** nada do que já está
  no `main`.
- **Pagamentos e transferências**: iguais ao `main`; esta publicação não lhes acrescenta nada.

---

## As migrações — sem colidir com as outras

Estado da produção lido em 2026-11-07, depois da última junção do `main` (só leitura,
`supabase_migrations.schema_migrations`): a última é `20261107100000_payment_decision_notices` (avisos de decisão
dos pagamentos, aplicada pelo seu dono), antes dela `20261106200000_profile_theme_pink_mono`. Estão lá a
`20261106170400_transfer_evidence` (do `main`), as do Kiswahili e as duas de dados em dólares
`20261106125000_himmih_ads_usd` e `20261106125100_usd_listings` (aplicadas pelos scripts
`scripts/ops/usd-catalogue*.sql`, que estão neste ramo).

- **A migração deste ramo mudou de número: `20261107100000` → `20261107140000`.** A versão é a chave de
  `schema_migrations`, e `20261107100000` já é a dos avisos de decisão: com o número antigo, o registo falhava
  por chave duplicada. O conteúdo é o mesmo (só a tabela de reversão acompanha o número), e nenhum dos 22 ramos
  do repositório tem outra migração com esta data.
- Este ramo traz duas migrações que o `main` não tem: `20261106200000_profile_theme_pink_mono.sql` **já aplicada**
  (prompt 09; o texto registado em produção tem o mesmo md5 do ficheiro, `c07eaa28…`) — não se volta a aplicar — e
  a seguinte.
- **Esta publicação aplica UMA migração, e só essa:** `supabase/migrations/20261107140000_looks_business_ads.sql`.
  Mexe apenas em `business_bootstrap` e `business_set_preferences` (troca a lista de dois modos pela de quatro, e
  recusa-se se o texto antigo não aparecer exatamente uma vez; as definições antigas ficam guardadas na tabela
  `business_rollback_20261107140000`, com RLS e sem acesso de clientes), cria `ads_account_preferences` e
  `ads_set_account_theme` (só a própria conta, sem `anon`) e atualiza o comentário de `profiles.theme`. Nenhuma
  outra migração recente toca nestas funções (a `transfer_evidence` cria funções `transfer_evidence_*`; a dos
  avisos de decisão, `notice_payment_decision` e `notify_payment_decision*` com os seus gatilhos; as de dólares
  mexem em `ad_accounts`, `ad_campaigns`, `ad_ledger_entries`, `ads_create_account`, `accommodations`,
  `ai_plans` e `journey_budget_items`).
- **NÃO corras `supabase db push` nem um "aplicar todas as pendentes"**: no repositório há
  `20261106120200_payments_contract_drop_stripe.sql` (dos pagamentos, ainda não aplicada, com data anterior às
  já aplicadas). Não faz parte desta publicação e só o dono dos pagamentos decide quando entra.
- Ensaiada em produção em 2026-11-07, já com o número novo, numa transação desfeita no fim, por cima do estado
  acima (com os avisos de decisão aplicados): aplica-se sem erro e dá `rollback_rows = 2`, `bootstrap_has4 = true`,
  `setprefs_has4 = true`, `ads_fns = 2`, `anon_exec = false`, `auth_exec = true`, e as 5 funções
  `notify_payment_decision*` ficam como estavam. Depois do ensaio, a produção ficou igual (última migração
  `20261107100000`, sem as funções novas nem a tabela de reversão).

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/11-deploy-prompt-2026-11-07-looks-audit.md)"`),
por esta ordem, parando em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

1. **Nada se perde do que existe.**
   - O commit publicado da última vez está contido neste: `git merge-base --is-ancestor <commit publicado> HEAD`.
     Se não estiver, **pára e mostra-me** (alguém publicou de outro ramo).
   - O `main` atual está contido neste: `git fetch origin main && git merge-base --is-ancestor origin/main HEAD`.
     Se o `main` avançou entretanto, **pára e mostra-me**: primeiro junta-se o `main` a este ramo (sem apagar
     nada de nenhum dos lados) e repetem-se as portas.
   - `git log --oneline <commit publicado>..HEAD` sem nada que não queiras publicar.
   - `git diff --stat origin/main...HEAD -- worker/billing src/lib/payments* src/business/payments supabase/migrations/*payment* supabase/migrations/*transfer*`
     → vazio.

2. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites em bases descartáveis terminadas em `_test`
   (a do Business corre `looks_business_ads.sql`; a da plataforma, `profile_theme_looks.sql`).

3. **A migração `20261107140000_looks_business_ads.sql`, antes do site.**
   - Antes: `select max(version) from supabase_migrations.schema_migrations` → `20261107100000`
     (`payment_decision_notices`). Se aparecer outra versão mais recente, **pára e mostra-me** (alguém aplicou
     algo entretanto; ensaia-se de novo). E `select count(*) from supabase_migrations.schema_migrations where
     version = '20261107140000'` → `0`.
   - Ensaia em `BEGIN; … ROLLBACK;` e confirma os mesmos valores do ensaio acima. Se disser "refusing to
     replace it", **pára e mostra-me** (alguém alterou essas funções em produção).
   - Aplica **só este ficheiro**, regista-o como as anteriores (`insert into supabase_migrations.schema_migrations
     (version, name, statements) values ('20261107140000', 'looks_business_ads', array[<o conteúdo do ficheiro>])`)
     e ensaia uma segunda vez: não muda nada.

4. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy` (o mesmo build leva immitrip.com, Business e
   Ads). Sem segredos nem bindings novos; o Worker do Ads passa a aceitar as duas funções novas.

5. **Verificar** com uma conta de teste (no fim repõe o modo e as opções que tinha):
   - **Títulos sobre fotos**: no Claro e no Pink, no feed, uma publicação com capa do Canvas mostra o título
     branco sobre a foto (era escuro); o painel de uma jornada no feed é escuro com letras brancas; o título
     de um artigo do Blog sobre a capa é branco.
   - **Menu**: o seletor de Aparência mostra Modo escuro, Modo claro, Modo Pink e Preto e branco, cada um com a
     sua cor; escolher Pink muda o site e a conta.
   - **Links no Claro**: azul mais escuro (`#0a6aad`), os botões continuam azuis com letras pretas.
   - Descobrir pessoas e Descobrir comunidades no Claro: fundo claro e títulos legíveis. Mensagens no Pink:
     rosa. Dashboard do Business no Claro e no Pink: cinzentos legíveis e "Por enviar" com letras pretas sobre o
     laranja.
   - Modais: no Claro, o "Sair" da segunda página do menu lê-se bem; no Escuro, o filtro das Notificações mostra
     "Todas" com letras brancas, moldura azul e o visto. Com contraste alto: o filtro é sólido (a página não se vê
     por trás) e, em Alojamento › Publicar um Quarto, "Despesas Incluídas" e "Contrato de Arrendamento" legíveis.
   - immitrip.com › Definições › Aparência → Pink; abrir o business.immitrip.com pelo immitrip.com → abre em
     Pink. O mesmo no ads.immitrip.com. No Business, Aparência → Preto e branco; o immitrip.com acompanha
     (passado um minuto) e o Ads também. `select theme from public.profiles where id = '<conta de teste>'`
     acompanha cada mudança.
   - Acessibilidade (nos três): "Ajuste padrão para a visão" põe texto a 150%, espaço de leitura e contraste
     alto; REPOR AJUSTE PADRÃO aparece depois de uma mudança e volta ao ajuste. Texto a 200% num telemóvel sem
     deslizar para o lado.
   - Pagamentos, transferências, provas de transferência e planos: exatamente como antes.

6. **Limites conhecidos (não são falhas)**: a Visão fica guardada por dispositivo e por site; a 175–200% num
   telemóvel estreito uma palavra longa pode partir-se em duas linhas; no Preto e branco os erros ficam cinzentos
   como o resto, com o ícone ⚠; o símbolo "Pc" das moedas continua discreto (ecrãs de pagamento, não tocados).

7. **Se algo correr mal**: `wrangler rollback` e a publicação anterior do site. A migração pode ficar (inofensiva
   sem o site novo); o caminho de reversão está no cabeçalho do ficheiro.
