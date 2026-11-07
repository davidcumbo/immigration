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
4. **Não ensina o que já foi feito.** Se o membro já publicou uma story, o capítulo da story é
   dado como concluído sem aparecer.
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
- Texto branco `#ffffff`, `font-bold`, 15 px; o "Saltar guia" em cinza `#818384`, pequeno.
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

- O resto do ecrã escurece (preto a 60 %, o `--lg-scrim` que a plataforma já usa quando há frases
  em vidro), com um **recorte** à volta do alvo: o
  alvo fica com o brilho normal e é o único sítio "aceso".
- À volta do alvo, um anel de 2 px no azul da plataforma `#1d9bf0`, com o raio do próprio
  controlo (redondo no **+**, pílula na pílula). Sem sombra colorida.
- O anel "respira" devagar (escala 1 → 1,06, 1,6 s). Com movimento reduzido
  (`usePlatformReducedMotion()`), fica parado.
- **O escurecimento não bloqueia nada**: `pointer-events: none` e `aria-hidden`. O membro toca no
  alvo verdadeiro; se tocar fora, o guia não fecha a página nem engole o toque. Por ser
  `aria-hidden`, também não arma o bloqueio de scroll (ver `WelcomeStamp.tsx`).

### 2.4 Como aparece e como sai

- Aparece 600 ms depois de o ecrã assentar (dados carregados, alvo visível e parado), com a
  entrada da §2.2 em `motionSprings.panel`.
- Muda de passo deslizando para o alvo seguinte; sai com a mesma animação ao contrário.
- Se o alvo sair do ecrã (scroll, teclado aberto), o balão esconde-se e volta quando o alvo volta.
  Reposiciona-se em mudanças de tamanho e de orientação.
- **Saltar e Mais tarde** (decisão de 2026-11-07). Os passos comuns têm **"Saltar"**, que salta
  só aquela parte do capítulo (por exemplo a story) e segue para a parte seguinte. As **acções
  essenciais** (no Feed: começar o processo de viagem, F5–F7) não se saltam: mostram **"Mais
  tarde"**, o balão sai, e o passo volta na próxima vez que o membro abrir aquela página, até ser
  feito. Esc faz o mesmo que o botão do balão.

### 2.5 Acessibilidade

- O balão é um diálogo **não modal** (`role="dialog"`, `aria-modal="false"`), ligado ao alvo por
  `aria-describedby`; o texto é anunciado uma vez (`aria-live="polite"`).
- Não rouba o foco ao alvo; Tab chega ao "Saltar guia" a seguir ao alvo.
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

- **Fecha a story sem publicar** (descartar): o guia volta ao F1 com "Pode voltar à story quando
  quiser" e passa ao F5 — a viagem não fica presa à story.
- **Já tem uma story** (ou já falou com o Panfilo.ai): F1–F4 (ou F5–F7) são dados como feitos.
- **Sai a meio** (fecha a app no F3): da próxima vez retoma no primeiro passo ainda por fazer,
  não no início.
- **Usa o "+" do menu (Control Center) em vez do da barra:** o guia aceita — os sinais são os
  mesmos (`requestCreate` → `onCreateRequested`).
- **Desktop:** os mesmos passos; a barra do feed é a mesma, só a posição dos balões muda.

## 4. Os capítulos seguintes

Mesma mecânica; cada um corre na primeira visita ao seu ecrã. A ordem é a da dificuldade e do
valor para quem chega. **A tabela do Feed foi verificada no código; as restantes são o desenho a
confirmar ecrã a ecrã** no início de cada capítulo (alvos exactos, sinais, casos).

| # | Capítulo | Quando abre | Passos (resumo) |
|---|---|---|---|
| 2 | **Painel de Viagem** (`/my-journey`) | depois da primeira resposta do Panfilo.ai | 1) os separadores: "Aqui estão as etapas da sua viagem" · 2) Documentos: "Envie aqui os seus documentos" · 3) o "…" do cabeçalho: "Mais opções do Panfilo.ai" |
| 3 | **Menu** (Control Center) | primeira abertura do menu | 1) o **+** do menu · 2) a pesquisa/atalhos principais · 3) Definições |
| 4 | **Comunidades** (`/my-groups`) | primeira visita | 1) "Entre na comunidade do seu país" · 2) pedir ajuda à comunidade |
| 5 | **Mensagens** (`/messages`) | primeira visita | 1) começar uma conversa · 2) onde ficam os pedidos de mensagem |
| 6 | **Vagas e HIMMIH Talent** (`/jobs`) | primeira visita | 1) "Crie o seu perfil Talent para se candidatar" → `/jobs/profile` · 2) guardar uma vaga |
| 7 | **Shorts** (`/shorts`) | primeira visita | 1) deslizar para o próximo · 2) criar o seu short |
| 8 | **Especialistas e consultas** (`/specialists`) | primeira visita | 1) escolher um especialista · 2) marcar uma consulta · 3) onde ficam as reservas |
| 9 | **Pins** (`/pins`) | primeira visita | 1) câmara · 2) radar · 3) mapa |
| 10 | **Market** (`/market`) | primeira visita | 1) categorias · 2) contactar quem vende |
| 11 | **Eventos** (`/eventos`) | primeira visita | 1) inscrever-se num evento |

Fora do guia: páginas simples (definições, perfil, notificações, guardados, páginas legais), e as
aplicações HIMMIH Business e HIMMIH Ads, que têm o seu próprio acolhimento.

**App nativa:** os capítulos correm iguais, mas nenhum passo fala de planos, créditos ou compras,
nem aponta para o site para comprar (regra "a app não vende nada"). Créditos e Carteira não têm
capítulo.

## 5. Regras de convivência

- **Cada página abre o seu capítulo na primeira visita**, mesmo que outro tenha acabado há pouco.
  Se o membro sai de uma página a meio do capítulo, esse capítulo retoma quando lá voltar.
- O guia fica calado durante: chamada flutuante ou sessão de mentoria, `ComplianceGate`, ecrã de
  actualização obrigatória, qualquer diálogo que não seja o do passo (pedido de permissão,
  partilha, confirmação), e o primeiro ecrã depois de uma notificação push.
- **Camada:** `z-index` 10200 — por cima das folhas e diálogos normais (10000, onde vive o editor
  da story), abaixo da partilha (10500) e do `WelcomeStamp` (11000). Portal para `document.body`,
  como os outros.

## 6. Como se constrói

### 6.1 Peças

```
src/guide/
  GuideProvider.tsx     estado do guia, um capítulo activo, montado em App.tsx depois do WelcomeStamp
  GuideBubble.tsx       o balão: forma (pill/card/tile/cloud), cauda, vidro, posição
  GuideSpotlight.tsx    o escurecimento com recorte e o anel azul
  shapes.ts             os quatro paths SVG, com a cauda em cada lado
  chapters/feed.ts      os passos F1–F7 (alvo, forma, chave de texto, sinal que avança, "já feito?")
  chapters/*.ts         um ficheiro por capítulo
  signals.ts            guideSignal('story.published') — o que os ecrãs emitem
  guide.css
```

- **Alvos** marcados com `data-guide="feed-create"`, `data-guide="story-publish"`… — o guia nunca
  procura por classe CSS ou texto, que mudam.
- **Sinais** emitidos pelos próprios ecrãs nos sítios onde a acção já acontece
  (`setIsCreateMenuOpen`, `setIsComposingStory`, `publish()`, `PanfiloStartInput.onSend`). Uma
  linha por sítio, sem lógica do guia dentro dos ecrãs.
- **Textos** em `src/lib/i18n/locales/{pt,en,fr,es,sw}.ts`, chaves `guide*`, todos os idiomas no
  mesmo commit (o `t()` devolve vazio numa chave em falta: um balão sem texto não aparece).
- O guia é carregado só para quem tem capítulos por fazer (`import()` dinâmico): quem já o
  concluiu não descarrega uma linha.

### 6.2 Onde fica guardado

Migração nova `…_user_guide_progress.sql`:

```sql
create table public.user_guide_progress (
  user_id    uuid not null references auth.users(id) on delete cascade,
  chapter    text not null check (chapter ~ '^[a-z_]{2,40}$'),
  step       smallint not null default 0 check (step between 0 and 30),
  status     text not null check (status in ('in_progress','done','skipped')),
  updated_at timestamptz not null default now(),
  primary key (user_id, chapter)
);
alter table public.user_guide_progress enable row level security;
-- sem grants directos; só as duas funções abaixo, como notification_preferences
```

- `guide_progress_get()` → as linhas de `auth.uid()`.
- `guide_progress_set(chapter, step, status)` → `security definer`, só para `auth.uid()`,
  `chapter` validado contra a lista de capítulos, e **um capítulo `done`/`skipped` nunca volta
  atrás** (é a base de dados que garante "nunca repete", não o ecrã).
- Apagar a conta apaga o progresso (`on delete cascade`).
- Leitura: **uma chamada por arranque**, guardada em memória e espelhada em `localStorage`
  (`himmih:guide:<userId>`). Cada passo concluído escreve primeiro no aparelho (para não repetir
  mesmo sem rede) e depois na base de dados. Mais tarde pode entrar no `session_bootstrap` para
  não ser um pedido a mais (ver `docs/onda-2-plano.md`).
- Até a migração estar aplicada a função não existe → o guia não aparece (princípio 5).
- Um interruptor de configuração liga e desliga o guia inteiro sem deploy.

**Membros que já existem** (decisão do dono, 2026-11-07): **todos fazem o guia**, contas antigas
incluídas, porque é a primeira vez do guia para todos. O princípio 4 trata do resto: quem já
publicou uma story começa o Feed no processo de viagem; quem já falou com o Panfilo.ai não vê F5–F7.
Nada de backfill a marcar capítulos como vistos.

**"Rever o guia"** em Definições → Ajuda: repõe os capítulos a pedido do próprio membro. Não é
uma repetição — é ele que pede.

### 6.3 Testes

- Unitários do motor: avança só com o sinal certo; retoma no passo por fazer; um capítulo
  `done` nunca reabre; "já feito" salta passos; um capítulo por entrada.
- Base de dados (`run_platform_db_tests.sh`): RLS fechado, só o próprio lê e escreve, `done` não
  volta a `in_progress`, capítulo fora da lista recusado.
- Playwright: o capítulo do Feed de ponta a ponta (do **+** até ao envio para o Panfilo.ai), com
  capturas em escuro e claro, telemóvel e desktop, e com movimento reduzido.
- `npm run security:check`, lint, testes e build antes de cada deploy; a migração ensaiada numa
  transacção revertida antes de produção.

## 7. Entregas

| Fase | Conteúdo | Pronto quando |
|---|---|---|
| 1 | Motor, balões (4 formas), destaque, migração, capítulo **Feed** | um membro novo faz F1–F7 no telemóvel e no desktop, e nunca o volta a ver noutro aparelho |
| 2 | Painel de Viagem e Menu | continuação natural do F7 |
| 3 | Comunidades, Mensagens, Vagas/Talent, Shorts | |
| 4 | Especialistas, Pins, Market, Eventos; "Rever o guia" em Definições | |

Cada fase: protótipo dos balões no ecrã real para o dono aprovar → código → testes → deploy com o
"go" do dono.

## 8. Decisões do dono (2026-11-07)

1. **Membros actuais:** todos fazem o guia, contas antigas incluídas (§6.2).
2. **Nuvem:** só no Panfilo.ai (§2.1).
3. **Saltar:** nos passos comuns, salta só aquela parte. As acções essenciais têm "Mais tarde" e
   voltam até serem feitas (§2.4).
4. **Ordem:** cada capítulo abre na primeira visita à sua página (§5).

Protótipo para aprovação do capítulo do Feed: https://claude.ai/artifact/Vnmp3ujpmrRBctkCN19po3
(privado até o dono o partilhar).
