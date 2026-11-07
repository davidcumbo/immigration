# Prompt de deploy — os quatro modos e a Acessibilidade no HIMMIH Business e no HIMMIH Ads (2026-11-07)

> **Substituído pelo prompt 11** (`11-deploy-prompt-2026-11-07-looks-audit.md`): use esse, que publica isto e o resto.
> A migração passou a `20261107140000_looks_business_ads.sql` (a versão `20261107100000` é a dos avisos de
> decisão dos pagamentos, já aplicada em produção).

Cole este prompt numa sessão com acesso à produção. A decisão de publicar é do dono, passo a passo e
pela ordem indicada. Inclui o trabalho do prompt 09 (modos Pink e Preto e branco e Acessibilidade no
immitrip.com): se o 09 ainda não foi publicado, este publica os dois juntos.

O que entra:
- **immitrip.com:** os quatro modos e Acessibilidade › Visão (prompt 09). A migração
  `20261106200000_profile_theme_pink_mono.sql` **já está aplicada em produção** e registada.
- **HIMMIH Business e HIMMIH Ads:** os mesmos quatro modos (Escuro, Claro, Pink, Preto e branco) e a mesma
  Visão (tamanho do texto, espaço de leitura, contraste alto, reduzir movimento), em duas páginas no menu
  da conta: **Aparência** (`/appearance`, os modos) e **Acessibilidade** (`/accessibility`). **Seguem sempre o modo da conta**: ao
  abrir e sempre que o separador volta a ficar visível; escolher um modo lá muda o modo da conta (e o
  immitrip.com passa a mostrá-lo também).
- Uma migração: `supabase/migrations/20261107140000_looks_business_ads.sql` — o Business aceita e devolve os
  quatro modos; o Ads ganha `ads_account_preferences` e `ads_set_account_theme` (só a própria conta).
- **Pagamentos e transferências não são tocados** (iguais ao `main`).

Detalhes em `docs/looks-and-accessibility.md`.

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/10-deploy-prompt-2026-11-07-looks-business-ads.md)"`),
por esta ordem, parando em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

1. **Nada além disto em cima do que está publicado**: o commit publicado da última vez está contido neste
   (`git merge-base --is-ancestor <commit publicado> HEAD`); `git log --oneline <commit publicado>..HEAD` sem
   nada que não queiras publicar (senão **pára e mostra-me**);
   `git diff --stat origin/main...HEAD -- worker/billing src/lib/payments* src/business/payments supabase/migrations/*payment* supabase/migrations/*transfer*`
   → vazio.

2. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites em bases descartáveis terminadas em `_test`
   (a do Business corre `looks_business_ads.sql`; a da plataforma, `profile_theme_looks.sql`).

3. **Migração `20261107140000_looks_business_ads.sql` ANTES do site** (sem ela o Business e o Ads mostram o
   modo mas não o conseguem ler nem gravar na conta). Ensaia primeiro em `BEGIN; … ROLLBACK;` e confirma:
   - `select count(*) from public.business_rollback_20261107140000` → 2;
   - `select pg_get_functiondef('public.business_bootstrap()'::regprocedure) like '%p.theme in (''dark'', ''light'', ''pink'', ''mono'')%'` → `t`;
   - `select has_function_privilege('anon', 'public.ads_set_account_theme(text)', 'execute')` → `f`, e
     `… 'authenticated' …` → `t`.
   Se disser "refusing to replace it", **pára e mostra-me** (alguém alterou essas funções em produção).
   Aplica, regista em `supabase_migrations.schema_migrations` (versão `20261107140000`) e ensaia uma segunda
   vez: não muda nada.

4. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy` (o mesmo build leva immitrip.com, Business
   e Ads). Sem segredos nem bindings novos; o Worker do Ads passa a aceitar as duas funções novas.

5. **Verificar** com uma conta de teste (no fim repõe o modo e as opções que tinha):
   - immitrip.com › Definições › Aparência → Pink; abrir business.immitrip.com pelo immitrip.com → abre em
     Pink. O mesmo no ads.immitrip.com.
   - No Business, menu da conta › Aparência → Preto e branco; voltar ao separador do
     immitrip.com (passado um minuto) → também em Preto e branco; o Ads também.
   - `select theme from public.profiles where id = '<conta de teste>'` acompanha cada mudança.
   - Aparência (nos três): o cartão "Precisa de ajuste para a visão?" abre Acessibilidade. Em Acessibilidade,
     ligar "Ajuste padrão para a visão" põe texto a 150%, espaço de leitura e contraste alto; mudar o tamanho faz
     aparecer REPOR AJUSTE PADRÃO, que volta ao ajuste; desligá-lo volta ao normal.
   - Business e Ads, menu da conta › Acessibilidade: tamanho do texto a 150% e 200% sem deslizar para o lado; contraste alto e espaço de
     leitura ligam e desligam; num telemóvel com "Aumentar contraste" o contraste alto aparece ligado.
   - Pagamentos, transferências e planos: exatamente como antes.

6. **Limites conhecidos (não são falhas)**: a Visão fica guardada por dispositivo e por site (o immitrip.com,
   o Business e o Ads guardam cada um a sua); a 175–200% num telemóvel estreito uma palavra longa pode partir-se
   em duas linhas; no Preto e branco os erros ficam cinzentos como o resto, com o ícone ⚠.

7. **Se algo correr mal**: `wrangler rollback` e a publicação anterior do site. A migração pode ficar
   (inofensiva sem o site novo); o caminho de reversão está no cabeçalho do ficheiro.
