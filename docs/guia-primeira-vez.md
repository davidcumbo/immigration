# Guia da primeira vez — plano

Plano de 2026-11-07. Um guia que acompanha o membro na sua primeira vez em cada ecrã difícil da
plataforma, com balões de vidro que apontam para o sítio exacto onde tocar. Nada está construído
ainda: o código não tem tour, dicas nem marca de "já visto" (só o `WelcomeStamp` e a coluna
`user_content_preferences.onboarded_at`, que nada lê). Este documento diz como vai ser, o que se
constrói e por que ordem.

## 1. Os cinco princípios

1. **Uma vez, e nunca mais.** Cada capítulo do guia aparece na primeira vez que o membro abre
   aquela página (decisão do dono: os capítulos vêm quando a página abre, não por ordem nem por
   sessão). Concluído ou saltado, fica registado **na base de dados** (não só no aparelho):
   não volta noutro telemóvel, noutro browser nem depois de reinstalar a app.
2. **Ensina fazendo.** O guia não tem botão "Seguinte". O balão aponta para o controlo real; o
   passo só avança quando o membro faz a acção (abre o menu, escolhe a foto, publica). O guia
   ouve a aplicação, não adivinha cliques.
3. **Um balão de cada vez, curto.** Uma frase, imperativa, até ~60 caracteres. Nunca dois balões
   no ecrã, nunca um balão por cima de outro diálogo que não seja o do passo.
4. **Começa igual para todos** (dono, 2026-11-07). Membros novos e antigos fazem o mesmo
   capítulo desde o primeiro passo, mesmo quem já publicou uma story ou já falou com o Panfilo.ai.
5. **Na dúvida, não mostra.** Se o estado do guia não puder ser lido (rede, migração por aplicar),
   o guia fica calado. Repetir um guia a quem já o viu é pior do que não o mostrar.

## 2. Os balões

### 2.1 Que forma da imagem vai para onde

Da folha de nove balões usamos **quatro**. Os ovais e redondos da primeira linha ficam de fora:
desperdiçam área à volta do texto e ficam pouco sérios num ecrã de trabalho.

| Forma (posição na imagem) | Nome no código | Onde se usa |
|---|---|---|
| Pílula larga e baixa (linha 2, direita) | `pill` | Dica de uma linha junto a um botão pequeno: o **+**, o enviar, um ícone da barra. É a forma mais usada. |
| Rectângulo arredondado (linha 2, esquerda) | `card` | Instrução de duas linhas, ou quando o alvo é largo (um campo, uma lista, um separador). |
| Quadrado arredondado (linha 3, centro) | `tile` | Alvo pequeno com mais texto: publicar a story, o menu "…". |
| Nuvem (linha 3, esquerda) | `cloud` | **Só nos passos do Panfilo.ai** (decidido): é "o pensamento" do assistente. Em vez da cauda, duas bolinhas que levam ao alvo, como num balão de pensamento. |

A cauda é sempre a da imagem (um bico curvo, não um triângulo), e **aponta sempre para o alvo**: o
componente calcula se o balão vai acima, abaixo, à esquerda ou à direita e espelha a cauda.

### 2.2 O vidro

- O corpo do balão é o mesmo material do menu: `ui-liquid` (`src/components/ui/surface.css`),
  com o véu e o contorno de 1 px do menu (mais claro nos lados). Por levar frases e não ícones,
  desfoca mais (18 px, brilho 0,6): no protótipo, com os 7 px do menu, o texto ficava por cima das
  fotos do feed e lia-se mal.
- Texto branco `#ffffff`, `font-bold`, 15 px; o "Mais tarde" em cinza `#818384`, pequeno.
- A forma exacta da imagem (corpo + cauda num só contorno) é desenhada como um `path` SVG; a
  camada de desfoque recorta-se por esse mesmo `path` (`clip-path: path(...)`), para que o vidro
  siga a nuvem ou a cauda e não fique um rectângulo por trás. O `clip-path` vai **no próprio
  elemento que desfoca**: num antepassado, o Chromium deixa de ver o que está por trás (verificado
  no protótipo). O contorno é o mesmo `path` num SVG, recortado por máscara para ficar só por fora.
- Regra do `surface.css` que o guia tem de respeitar: **nenhum antepassado do vidro com
  `opacity < 1`, `filter` ou máscara.** Por isso a entrada suave não anima a opacidade do balão:
  anima a escala (0,96 → 1) e a posição (4 px) do balão, e a opacidade só do texto lá dentro.
- Sem `backdrop-filter` ou com `prefers-reduced-transparency`, o balão cai para o sólido do menu
  (`--lg-solid`), como o resto da plataforma.
- Nada de dourado, vermelho, gradientes ou brilhos coloridos (AGENTS.md).

### 2.3 Destacar o alvo

- O resto do ecrã fica **só desfocado**, sem escurecer (dono, 2026-11-07: "Não deixe o resto do
  ecrã escuro, apenas desfocado"), com um **recorte** à volta do alvo: o alvo é o único sítio nítido.
- À volta do alvo, um anel de 2 px no azul da plataforma `#1d9bf0`, com o raio do próprio
  controlo (redondo no **+**, pílula na pílula). Sem sombra colorida.
- O anel "respira" devagar (escala 1 → 1,06, 1,6 s). Com movimento reduzido
  (`usePlatformReducedMotion()`), fica parado.
- **O desfoque não bloqueia nada**: `pointer-events: none` e `aria-hidden`. O membro toca no
  alvo verdadeiro; se tocar fora, o guia não fecha a página nem engole o toque. Por ser
  `aria-hidden`, também não arma o bloqueio de scroll (ver `WelcomeStamp.tsx`).

### 2.4 Como aparece e como sai

- Aparece 600 ms depois de o ecrã assentar (dados carregados, alvo visível e parado), com a
  entrada da §2.2 em `motionSprings.panel`.
- Muda de passo deslizando para o alvo seguinte; sai com a mesma animação ao contrário.
- Se o alvo sair do ecrã (scroll, teclado aberto), o balão esconde-se e volta quando o alvo volta.
  Reposiciona-se em mudanças de tamanho e de orientação.
- **Nenhuma acção do + se salta** (dono, 2026-11-07). O balão não tem "Saltar": tem só **"Mais
  tarde"**, que tira o guia do caminho sem bloquear o membro. O capítulo fica em curso e volta
  **no mesmo passo** na próxima vez que o membro abrir aquela página, até ser feito. Esc faz o
  mesmo que "Mais tarde". Um passo de dentro de um ecrã (editor da story, campo do Panfilo.ai)
  retoma pelo + que o abre.

### 2.5 Acessibilidade

- O balão é um diálogo **não modal** (`role="dialog"`, `aria-modal="false"`), ligado ao alvo por
  `aria-describedby`; o texto é anunciado uma vez (`aria-live="polite"`).
- Não rouba o foco ao alvo; Tab chega ao "Mais tarde" a seguir ao alvo.
- Contraste do texto sobre o vidro medido nos dois temas (AA, mínimo 4,5:1). No tema claro, o
  vidro claro do menu e texto preto.

## 3. Capítulo 1 — o Feed (o primeiro)

Abre a primeira vez que o membro chega a `/`, depois de passar o perfil por completar, o MFA e o
`WelcomeStamp` (o carimbo de boas-vindas acaba primeiro; o guia espera por ele).

| # | Alvo (código) | Balão | Texto (pt) | Avança quando |
|---|---|---|---|---|
| F1 | Botão **+** da barra do feed (`Feed.tsx:582`) | `pill`, abaixo | Toque em + para criar. | o menu de criação abre |
| F2 | Pílula "Postar Story" (`CREATE_ACTIONS`, `Feed.tsx:536`) | `pill`, acima | Comece pela sua primeira story. | o `StoryComposer` abre |
| F3 | "Selecionar foto ou vídeo" no início da story (`StoryComposer.tsx:651`) | `card`, acima | Escolha uma foto ou um vídeo — ou escreva um texto. | o editor passa para foto, vídeo ou texto |
| F4 | Botão de publicar `.story-ed-send` (`StoryComposer.tsx:821`) | `tile`, ao lado | Tudo pronto? Toque para publicar. | `publish()` é chamado |
| F5 | Botão **+** outra vez (com a story a subir no `PublishTray`) | `pill`, abaixo | Story publicada. Agora, a sua viagem: toque em +. | o menu de criação abre |
| F6 | Pílula "Organizar o meu processo de viagem" (`PanfiloStartBox.tsx`) | `cloud`, acima | Toque aqui para falar com o Panfilo.ai. | o campo do Panfilo abre |
| F7 | Campo e enviar do `PanfiloComposer` (`.pf-composer-field`, `.pf-send`) | `cloud`, acima | Diga para onde quer ir e toque em enviar. | a mensagem é enviada (vai para `/my-journey`) |

Casos que não são o caminho feliz:

- **Fecha a story sem publicar** (descartar): a story não se salta, o guia volta ao F1.
- **Já tem uma story** (ou já falou com o Panfilo.ai): faz o capítulo igual, desde o F1.
- **Sai a meio** (fecha a app no F3): da próxima vez retoma no primeiro passo ainda por fazer,
  não no início.
- **Usa o "+" do menu (Control Center) em vez do da barra:** o guia aceita — os sinais são os
  mesmos (`requestCreate` → `onCreateRequested`).
- **Desktop:** os mesmos passos; a barra do feed é a mesma, só a posição dos balões muda.

## 4. Os capítulos (22 na rede social, 8 no Ads, 10 no Business)

Cada um abre na primeira visita à sua página. "Verificado" = visto a funcionar na App real (Vite,
membro com sessão, servidor simulado); os outros dependem de dados que o teste não simula (listas
de países, sugestões, papel de líder) e estão cobertos pelos testes do motor.

| Capítulo | Página | Passos | Estado |
|---|---|---|---|
| `feed` | `/` | + → Postar Story → foto/vídeo/texto → publicar → + → processo de viagem → escrever e enviar ao Panfilo.ai | verificado |
| `menu` | menu, sobre qualquer página | o + do menu | |
| `journey` | `/my-journey` | Documentos → Adicionar documento | verificado |
| `interview` | `/my-journey` | Preparar entrevista → começar a simulação (nuvem: é o Panfilo.ai) | |
| `read_aloud` | `/my-journey`, no chat | ouvir a resposta em voz alta (ajuda a quem vê mal) | |
| `community` | `/community` | escolher o país de destino | |
| `country_community` | `/countries/:id` | entrar no grupo da comunidade | |
| `communities` | `/discover-communities` | aderir a uma comunidade sugerida | |
| `groups` | `/my-groups` | abrir um grupo, ou explorar comunidades se ainda não tem | |
| `group` | `/chat-group/:id` | participar no grupo (passado se já é membro) → Novo tema → nome do tema e criar | |
| `relationships` | `/relationships` | Descobrir pessoas | verificado |
| `jobs` | `/jobs` | aba do perfil Talent | verificado |
| `talent` | `/jobs/profile` | criar o CV (passado se já existe) → dados pessoais → privacidade → aberto a recrutadores | verificado |
| `specialists` | `/specialists` | pesquisar → serviços de um especialista | verificado |
| `services` | `/services` | pesquisar → Marcar | verificado |
| `market` | `/market` | uma categoria → vender no HIMMIH Business | verificado (1.º passo) |
| `events` | `/eventos` | criar evento (líderes) ou abrir um evento | |
| `event_create` | `/eventos/criar` | informação → local → data → criar | |
| `shorts` | `/shorts` | o + (só quem pode publicar) | |
| `pins` | `/pins` | Criar Pin | verificado |
| `turismo` | `/turismo` | partilhar uma experiência | |
| `accessibility` | `/settings` | Acessibilidade → reduzir movimento | |

### HIMMIH Ads e HIMMIH Business

O mesmo guia, com o mesmo motor (`src/guide/`, neutro como `src/panfiloChat/`), as mesmas formas e as
mesmas regras; cada aplicação dá-lhe as suas palavras (`src/ads/i18n`, `src/business/i18n`, chaves
`guide.*`, cinco línguas), as suas cores (`.guide-root--ads` em `ads.css`, `.guide-root--business` em
`business.css`) e o seu caminho para a base de dados.

| Capítulo | Página | Passos |
|---|---|---|
| `ads_start` | Começar (sem conta de anunciante) | nome da conta (ou criar a Página primeiro) → criar a conta |
| `ads_overview` | `/` | criar a primeira campanha |
| `ads_campaigns` | `/campaigns` | criar campanha |
| `ads_builder` | `/campaigns/new` | nome → objectivo → continuar |
| `ads_creatives` | `/creatives` | carregar o criativo |
| `ads_billing` | `/billing` | adicionar saldo → escolher o valor |
| `ads_reports` | `/reports` | escolher o período |
| `ads_team` | `/team` | convidar a equipa |
| `biz_start` | Começar (sem organização) | criar a organização |
| `biz_create` | `/new` | nome → criar |
| `biz_verify` | `/verification` | nome legal → enviar |
| `biz_members` | `/members` | convidar → e-mail e função |
| `biz_jobs` | `/jobs` | abrir a primeira vaga |
| `biz_job_editor` | `/jobs/new` | título → guardar rascunho |
| `biz_talents` | `/talents` | pesquisar talentos |
| `biz_panfilo` | `/panfilo` | pedir ajuda ao Panfilo.ai (nuvem) |
| `biz_plan` | `/plan` | escolher o plano e o pagamento |
| `biz_market` | `/market` | primeiro produto |

"Começar" só é capítulo para quem ainda não tem conta (ou organização); para os outros não existe, e
nada é escrito na base de dados. Verificado no browser (servidor simulado): Ads — campanha nova
(o toque no nome avança para o objectivo), saldo, equipa, começar a 320 px; Business — equipa, vagas,
vaga nova, nova organização, começar a 320 px.

**Porta de cada produto.** As gateways do Ads e do Business só chamam funções com o nome do produto
(regra testada). A migração `20261107190000_first_visit_guide_products.sql` acrescenta os 18 capítulos e
`ads_guide_get/set`, `business_guide_get/set`: correm como o membro (`security invoker`) e só tocam nos
capítulos do seu produto (`ads_*`, `biz_*`). Uma aplicação nunca mexe nos capítulos de outra.

**Passo já cumprido (`passedWhen`).** Só onde a acção é impossível: quem já é membro do grupo não
pode aderir outra vez; um CV que existe não pode ser criado. Nunca para saltar algo que o membro
ainda pode fazer: o Feed não tem nenhum.

**Acessibilidade e visão.** A plataforma tem hoje: reduzir movimento (Definições) e ouvir as
respostas do Panfilo.ai em voz alta. Tamanho do texto e contraste seguem as definições do telemóvel;
não há controlos próprios na plataforma (`AccessibilitySettings.tsx`).

Fora do guia: Mensagens (sem acção principal sempre visível), páginas legais, notificações,
guardados, HIMMIH Business e HIMMIH Ads (têm o seu próprio acolhimento). Na app nativa nenhum
passo fala de planos, créditos ou compras.

## 5. Regras de convivência

- **Cada página abre o seu capítulo na primeira visita**, mesmo que outro tenha acabado há pouco.
  Se o membro sai de uma página a meio do capítulo, esse capítulo retoma quando lá voltar.
- O guia fica calado durante: chamada flutuante ou sessão de mentoria, `ComplianceGate`, ecrã de
  actualização obrigatória, qualquer diálogo que não seja o do passo (pedido de permissão,
  partilha, confirmação), e o primeiro ecrã depois de uma notificação push.
- **Camada:** `z-index` 10200 — por cima das folhas e diálogos normais (10000, onde vive o editor
  da story), abaixo da partilha (10500) e do `WelcomeStamp` (11000). Portal para `document.body`,
  como os outros.

## 6. Como está construído (2026-11-07)

### 6.1 Peças

```
src/guide/
  core.ts          sempre carregado e mínimo: nomes dos capítulos, guideSignal(), cópia no aparelho
  GuideGate.tsx    em App.tsx, depois do WelcomeStamp: com tudo concluído neste aparelho não carrega nada
  GuideHost.tsx    o motor (chunk próprio, ~6,5 KB gzip + 1,4 KB de CSS), só para quem tem capítulos por fazer
  GuideBubble.tsx  o balão: mede as palavras, corta a forma à volta delas, vidro + contorno
  shapes.ts        as quatro formas (caminhos SVG) e onde o balão fica
  engine.ts        decisões puras: que capítulo, que passo, quando recuar
  chapters.ts      os capítulos e os seus passos
  guideClient.ts   GET/PUT /api/account/guide
  guide.css        vidro, desfoque à volta, anel; tema claro e escuro; movimento reduzido
```

- **Alvos:** atributos `data-guide="…"` nos próprios ecrãs (Feed, editor da story, caixa do
  Panfilo.ai, Painel de Viagem, menu, Comunidades, Vagas, Shorts, Especialistas, Pins, Market,
  Eventos, Turismo). Nunca classes nem textos.
- **Avançar:** um toque no controlo destacado conclui o passo (ouvido na fase de captura, antes do
  próprio botão mudar o ecrã). Três acções que um toque não mostra são sinais do próprio ecrã:
  `story-media` (o editor recebeu foto, vídeo ou texto), `story-published` e `journey-sent`.
- **Recuar:** quando o controlo de um passo desaparece durante 700 ms (menu fechado, story
  abandonada), o capítulo volta ao passo anterior mais próximo que está no ecrã. Uma regra só, em
  vez de um caso por ecrã. Coberto (um diálogo, a bandeja de publicação, o pedido de localização)
  não é desaparecido: o guia espera.
- **Fora de vista:** um controlo fora do ecrã (a 4.ª aba de uma faixa com scroll) é trazido à vista
  uma vez; depois manda o scroll do membro.
- **Peso:** o motor olha para o ecrã 4 vezes por segundo só enquanto está carregado; quem já
  concluiu tudo não descarrega o código nem faz o pedido.
- **Textos:** chaves `guide*` em `src/lib/i18n/locales/{pt,en,fr,es,sw}.ts`.

### 6.2 Onde fica guardado

Migração `20261107180000_first_visit_guide.sql` (por aplicar; ensaiar antes, AGENTS.md):

- `first_visit_guide_progress (user_id, chapter, step, done)`: RLS ligado, sem política, sem grant.
- `first_visit_guide_get()` → `{enabled, chapters: {nome: {step, done}}}`;
  `first_visit_guide_set(chapter, step, done)` → só para o próprio membro; capítulo fora de
  `first_visit_guide_chapters()` recusado; **um capítulo concluído nunca reabre**.
- Interruptor: `platform_settings.first_visit_guide_enabled` (ligado). Desligado, nenhum balão.
- Worker: `GET/PUT /api/account/guide` (`worker/account/guide.ts`), 40 pedidos/min por conta,
  corpo limitado (`readBoundedJson`), `404 GUIDE_OFF` enquanto a migração não estiver aplicada.
- No aparelho: `localStorage` `himmih:guide:v1:<id>`, escrito primeiro (não repete sem rede) e
  juntado com a base de dados ao carregar (concluído num lado é concluído).
- "Mais tarde" não chega à base de dados: fica neste aparelho por **4 horas** (`GUIDE_LATER_MS` em
  `src/guide/core.ts`); depois o capítulo volta no mesmo passo. Mudar de página ou fechar o menu
  já não o traz de imediato.

**Membros que já existem** (dono, 2026-11-07): **todos fazem o guia, e começa igual para todos**,
do primeiro passo, sem olhar ao que o membro já fez. Nada de backfill.

### 6.3 Testes

- `src/guide/guide.test.ts`: capítulos ↔ base de dados, só alvos `data-guide`, frases nas cinco
  línguas, nuvem só no Panfilo.ai, escolha do capítulo, recuo sem nunca saltar em frente, junção do
  progresso, formas e posição num ecrã de 320 px.
- `worker/account/guide.test.ts`: corpo, sessão, limite, `GUIDE_OFF`, respostas ilegíveis.
- `supabase/tests/first_visit_guide.sql` em `run_platform_db_tests.sh`: só o próprio, concluído não
  reabre, recusas, interruptor, grants.
- Verificado na App real (Vite, membro com sessão e servidor simulado): o Feed do + ao envio ao
  Panfilo.ai; story abandonada volta ao +; o guia espera pelo pedido de localização e pela bandeja;
  concluído não volta; 320 × 568; tema claro; Pins, Market e Vagas.

## 7. Entregas

| Fase | Conteúdo | Estado |
|---|---|---|
| 1 | Motor, balões, desfoque à volta do alvo, migração, Worker, capítulo do Feed | feito |
| 2 | Os outros 21 capítulos da rede social (§4) | feito |
| 3 | HIMMIH Ads (8) e HIMMIH Business (10) | feito |
| 4 | "Rever o guia" em Definições | por fazer |

**Base de dados (2026-11-07):** `20261107180000_first_visit_guide` e
`20261107190000_first_visit_guide_products` aplicadas em produção, depois de ensaiadas dentro de
transacções desfeitas (`node supabase/tests/first_visit_guide_live.mjs` e `--products`: 10/10 e 8/8,
com os runbooks de reversão em `docs/runbooks/first-visit-guide*-rollback.sql`).

A rota do Worker do guia (`/api/account/guide`) e as portas do Ads e do Business só respondem depois do
deploy; até lá nenhuma aplicação mostra balões.

Cada fase: protótipo dos balões no ecrã real para o dono aprovar → código → testes → deploy com o
"go" do dono.

## 8. Decisões do dono (2026-11-07)

1. **Membros actuais:** todos fazem o guia, e começa igual para todos (§1, §6.2).
2. **Nuvem:** só no Panfilo.ai (§2.1).
3. **Saltar:** nenhuma acção do + se salta; só "Mais tarde", que volta no mesmo passo após horas (§6.2).
4. **Ordem:** cada capítulo abre na primeira visita à sua página (§5).

Protótipo para aprovação do capítulo do Feed: https://claude.ai/artifact/Vnmp3ujpmrRBctkCN19po3
(privado até o dono o partilhar).
