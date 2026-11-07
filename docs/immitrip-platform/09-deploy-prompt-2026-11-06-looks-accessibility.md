# Prompt de deploy — modos Pink e Preto e branco, e Acessibilidade › Visão (trabalho de 2026-11-06)

> **Substituído pelo prompt 11** (`11-deploy-prompt-2026-11-07-looks-audit.md`): use esse, que publica isto e o resto.

Cole este prompt numa sessão com acesso à produção. A decisão de publicar é do dono, passo a passo e
pela ordem indicada.

O que entra (só immitrip.com e a app; o HIMMIH Ads e o HIMMIH Business ficam como estão):
- **Aparência** com quatro modos: Escuro, Claro, **Pink** (o layout claro em rosa) e **Preto e branco**
  (o tema escuro sem nenhuma cor — fotos e vídeos incluídos — só no ecrã de quem o escolhe).
- **Acessibilidade › Visão**: tamanho do texto de 100% a 200% (só as letras mudam), espaço de leitura,
  contraste alto (também ligado quando o dispositivo pede mais contraste) e o "reduzir movimento" que já
  existia. A página pública `/accessibility` descreve-o nas cinco línguas.
- Uma migração: `supabase/migrations/20261106200000_profile_theme_pink_mono.sql` (a coluna
  `profiles.theme` passa a aceitar `pink` e `mono`). **Pagamentos e transferências não são tocados.**

Detalhes em `docs/looks-and-accessibility.md`.

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/09-deploy-prompt-2026-11-06-looks-accessibility.md)"`),
por esta ordem, parando em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

1. **Nada além disto em cima do que está publicado**:
   - `git fetch origin main` e confirma que o commit de onde publicaste da última vez está contido neste
     (`git merge-base --is-ancestor <commit publicado> HEAD` → sucesso); se `git log --oneline <commit publicado>..HEAD`
     mostrar algo que não queiras publicar, **pára e mostra-me**.
   - `git diff --stat origin/main...HEAD -- worker/billing src/lib/payments* supabase/migrations/*payment* supabase/migrations/*transfer*`
     → vazio.

2. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites em bases descartáveis terminadas em `_test`
   (`run_ads_db_tests.sh`, `run_business_db_tests.sh`, `run_platform_db_tests.sh` — esta última corre
   `profile_theme_looks.sql`).

3. **Migração `20261106200000_profile_theme_pink_mono.sql` ANTES do site** (sem ela, o Pink e o Preto e
   branco funcionam no dispositivo mas não ficam guardados na conta, e o próximo início de sessão volta ao
   modo antigo). Ensaia primeiro dentro de `BEGIN; … ROLLBACK;` e confirma:
   - `select pg_get_constraintdef(oid) from pg_constraint where conname = 'profiles_theme_check'` →
     `CHECK ((theme = ANY (ARRAY['dark'::text, 'light'::text, 'pink'::text, 'mono'::text])))`;
   - nenhuma linha mudou: `select theme, count(*) from public.profiles group by 1` igual antes e depois.
   Depois aplica-a e regista-a no histórico (`supabase_migrations.schema_migrations`, versão
   `20261106200000`). É idempotente e segura com o site antigo no ar (só alarga a regra).

4. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy`. Sem segredos nem bindings novos.

5. **Verificar** com uma conta de teste (no fim repõe o modo e as opções que tinha):
   - Definições › Aparência mostra 4 cartões (Escuro, Claro, Pink, Preto e branco); ao escolher Pink o ecrã
     fica rosa (fundo `#FDE7F0`, botões rosa com letras pretas) e a escolha fica guardada:
     `select theme from public.profiles where id = '<conta de teste>'` → `pink`.
   - Preto e branco: feed, fotos, vídeos (Shorts) e histórias sem cor nenhuma; ao voltar a Escuro tudo
     recupera a cor.
   - O menu (Aparência) passa pelos quatro modos.
   - Definições › Acessibilidade: o tamanho do texto a 150% e 200% aumenta as letras sem deslocar a página
     para o lado; espaço de leitura e contraste alto ligam e desligam; num iPhone com "Aumentar contraste"
     ligado, o contraste alto aparece ligado e bloqueado com a explicação.
   - `/accessibility` em pt/en/fr/es/sw descreve o tamanho do texto e o contraste alto.
   - business.immitrip.com e ads.immitrip.com: continuam em escuro/claro (uma conta em Pink entra no Business
     em claro; em Preto e branco, em escuro).
   - Pagamentos, transferências e planos: exatamente como antes.

6. **Limites conhecidos (não são falhas)**: a 175–200% num telemóvel estreito, uma palavra longa numa caixa
   estreita pode partir-se em duas linhas (nada fica cortado); o zoom com dois dedos continua limitado como
   antes (o tamanho do texto é a alternativa); no Preto e branco as mensagens de erro ficam cinzentas como
   tudo o resto, com o ícone ⚠ e o texto; as cores de conteúdo (cores de grupos, histórias, mapas,
   gráficos) ficam como as pessoas as escolheram.

7. **Se algo correr mal**: `wrangler rollback` e a publicação anterior do site. A migração pode ficar (é
   inofensiva sem o site novo); para a reverter, só enquanto nenhuma conta tiver `pink` ou `mono`, o caminho
   está no cabeçalho do ficheiro.
