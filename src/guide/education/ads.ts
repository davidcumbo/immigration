/**
 * HIMMIH Ads product education — deposits, campaigns, budgets, audiences, spend.
 */

import type {
  ProductEducationGuide,
  ProductEducationLang,
  ProductEducationSection,
} from '../reading/types';

export const ADS_EDUCATION_UPDATED = '2026-12-06';

export const ADS_EDUCATION_SECTION_IDS = [
  'start',
  'account',
  'deposit',
  'campaign',
  'creative',
  'budget',
  'spend',
  'audiences',
  'reports',
  'team',
  'troubleshoot',
] as const;

function build(copy: Omit<ProductEducationSection, 'id'>[]): ProductEducationSection[] {
  return ADS_EDUCATION_SECTION_IDS.map((id, index) => ({ id, ...copy[index] }));
}

export const ADS_EDUCATION: Record<ProductEducationLang, ProductEducationGuide> = {
  pt: {
    title: 'Formação HIMMIH Ads',
    heroTitle: 'Formação para anunciar no HIMMIH Ads.',
    seoDescription: 'Guia prático do HIMMIH Ads: conta, depósitos em EUR, campanhas, criativos, orçamento mínimo, CPM e CPC, audiências, relatórios e equipa.',
    intro: 'Este guia ensina a usar o **HIMMIH Ads** (ads.immitrip.com): criar a **conta**, **depositar** em **EUR**, montar a hierarquia **campanha → conjunto → anúncio → criativo**, definir **orçamento** prepago e ler **relatórios**. Os números abaixo são os da plataforma.',
    themeLabel: 'Tema',
    searchPlaceholder: 'Pesquisar na formação…',
    filterThemes: 'Temas da formação',
    filterAll: 'Todos os temas',
    emptySearch: 'Nenhum tema corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
    examplesLabel: 'Exemplos práticos',
    a11yTextSize: 'Tamanho do texto',
    sections: build([
      {
        heading: 'Por onde começar',
        quote: 'Primeiro a **conta** e o **saldo**; depois a **campanha**; só então o ritmo de **gasto**.',
        paragraphs: [
          'O **HIMMIH Ads** é a superfície de anúncios da plataforma: a mesma identidade do **HIMMIH TRIP**, com gestor próprio em ads.immitrip.com.',
          'Trata cada tema como uma aula curta. Não cries cinco campanhas no primeiro dia — cria uma bem feita, com saldo suficiente, e aprende o ciclo completo.',
          'A ordem prática é: **conta** → **depósito** → **criativo** → **campanha** (objectivo, audiência, posicionamentos, orçamento, revisão) → acompanhar **relatórios**.',
          'Tudo é **prepago**: submetes só o que o saldo cobre. Não há surpresa de factura no fim do mês por excesso de cliques.',
        ],
        items: [
          'Cria a **conta** de anunciante ligada a uma Página activa.',
          'Deposita pelo menos o mínimo (**€20**).',
          'Prepara um **criativo** claro antes do builder.',
          'Segue os passos do builder até à **revisão** e **pagamento** (reserva).',
          'Volta a este guia quando um envio falhar por saldo ou regras.',
        ],
      },
      {
        heading: 'Conta e níveis',
        quote: 'O **nível** da conta limita objectivos, número de campanhas e equipa.',
        paragraphs: [
          'A **conta** de anunciante vive em **EUR**. Profissionais com Página activa começam no nível **basic**: objectivos **REACH**, **TRAFFIC**, **PROFILE_VISITS** e **POST_ENGAGEMENT**, até **3** campanhas a correr, sem equipa.',
          'Contas **business** (anunciante business verificado) abrem objectivos extra (**MESSAGES**, **LEADS**, **VIDEO_VIEWS**), equipa e até **50** campanhas a correr. **Enterprise** sobe o tecto para **500**.',
          'Cada membro da conta tem um papel (dono, administrador, gestor de campanha, criativo, analista, faturação). As escritas passam por permissões — não partilhes a sessão do dono.',
        ],
        items: [
          'Confirma o nível da conta antes de escolher um objectivo avançado.',
          'Liga a conta a uma Página do **HIMMIH TRIP** válida.',
          'Convida a equipa só no nível que o permite (**business** / **enterprise**).',
          'Revê papéis quando alguém sai da operação.',
        ],
      },
      {
        heading: 'Depositar saldo',
        quote: 'Mínimo **€20** (2000 cêntimos); máximo **€10000**; sugestões **50 / 100 / 250 / 500**.',
        paragraphs: [
          'O saldo é **prepago em EUR**. O depósito mínimo é **€20** (**2000** cêntimos); o máximo é **€10000**. A interface sugere **€50**, **€100**, **€250** e **€500**, e podes escrever outro valor dentro dos limites.',
          'Por **transferência bancária**, pedes o depósito e recebes uma referência **HA-…**. A confirmação por staff pode levar até **3 dias**. Por **cartão**, o fluxo usa **HandyPay** quando esse purpose estiver aberto.',
          'Sem saldo suficiente para a **reserva** do total planeado, a campanha não arranca de verdade — podes ficar em estado à espera de pagamento até depositares a diferença.',
        ],
        examples: [
          'Depositas **€100** → o saldo da conta passa a **€100** (depois da confirmação).',
          'Orçamento diário **€10** durante **7 dias** → reserva planeada **€70**. Com saldo **€50**, **não** consegues submeter até depositares pelo menos mais **€20**.',
        ],
        items: [
          'Copia a referência **HA-…** exactamente na transferência.',
          'Espera a confirmação antes de assumir que o saldo já está disponível.',
          'Deposita com folga se fores lançar várias campanhas.',
          'Guarda o comprovativo até o depósito aparecer no extrato.',
        ],
        alerts: [
          'Não cries campanhas a contar com saldo ainda **não confirmado**. Transferências **HA-…** podem demorar até **3 dias**.',
        ],
      },
      {
        heading: 'Campanha e hierarquia',
        quote: '**Campanha** → **conjunto de anúncios** → **anúncio** → **criativo**.',
        paragraphs: [
          'A hierarquia é fixa: a **campanha** define o objectivo e o envelope; o **conjunto** (ad set) define audiência, posicionamentos, lance e frequência; o **anúncio** liga o conjunto a um **criativo**.',
          'No builder, os passos típicos são: **objectivo** → **audiência** → **posicionamentos** → **criativo** → **orçamento** → **calendário** → **revisão** → **pagamento** (reserva do total).',
          'Objectivos no nível **basic**: **REACH**, **TRAFFIC**, **PROFILE_VISITS**, **POST_ENGAGEMENT**. No nível **business** (e superior) entram também **MESSAGES**, **LEADS** e **VIDEO_VIEWS**.',
          'Dá nomes claros à campanha: vais precisar deles em **relatórios** e na equipa.',
        ],
        items: [
          'Escolhe um **objectivo** alinhado com o que queres medir.',
          'Não mistures mensagens contraditórias no mesmo conjunto.',
          'Revisa o resumo antes de submeter — a reserva usa o total planeado.',
          'Mantém a hierarquia limpa: um criativo fraco não se “compensa” com mais orçamento cego.',
        ],
      },
      {
        heading: 'Criativos',
        quote: 'O **criativo** é o que a pessoa vê; o resto só decide a quem e com que ritmo.',
        paragraphs: [
          'Carrega imagem ou vídeo conforme as regras de entrega da plataforma. Texto curto, promessa honesta e destino válido na plataforma ou URL permitida.',
          'Um bom criativo responde em segundos: quem és, o que ofereces, o que a pessoa deve fazer a seguir.',
          'Evita texto enganador, identidade falsa ou destinos que saem das regras. A moderação pode limitar ou rejeitar a campanha — o pagamento **não** aprova sozinho.',
        ],
        items: [
          'Prepara o media antes de entrar no builder.',
          'Alinha o criativo com o **objectivo** (visita, engajamento, mensagem…).',
          'Revê ortografia e contraste — especialmente em telemóvel.',
          'Guarda versões: se uma falhar na moderação, tens alternativa.',
        ],
        alerts: [
          '**Pagamento nunca aprova**: sair de revisão é decisão de staff. Rejeição ou limites não se “compram” com mais saldo.',
        ],
      },
      {
        heading: 'Orçamento e lances',
        quote: 'Orçamento diário mínimo **€5**; piso **CPM** **€1,50**; piso **CPC** **€0,10**.',
        paragraphs: [
          'O **orçamento diário** mínimo é **€5**. Os pisos de lance são **CPM** **€1,50** (por mil impressões) e **CPC** **€0,10** (por clique). Não podes planear abaixo destes valores.',
          'O **teto de frequência** predefinido é **3** impressões por pessoa e por dia (podes ajustar entre **1** e **10**). Assim evitas saturizar a mesma pessoa.',
          'No modelo **prepago**, ao submeter a plataforma **reserva** o total planeado (por exemplo diário × dias). O gasto só consome essa reserva — **não podes gastar a mais**.',
        ],
        examples: [
          'Orçamento **€10**/dia × **7** dias → reserva **€70**. Saldo **€50** → falta depósito antes de submeter.',
          '**CPM** **€2,00** → **1000** impressões custam **€2**. A **€10**/dia ≈ **5000** impressões/dia se ganhares perto desse lance.',
          '**CPC** **€0,25** → com **€10** obténs cerca de **40** cliques (se o lance for aceite e houver entrega).',
        ],
        items: [
          'Calcula o total (diário × dias) antes de submeter.',
          'Escolhe **CPM** ou **CPC** conforme o objectivo e o evento de faturação do conjunto.',
          'Ajusta a frequência entre **1** e **10**; começa em **3** se não souberes.',
          'Não baixes o lance abaixo do piso — a plataforma recusa.',
        ],
      },
      {
        heading: 'Gasto e libertação',
        quote: 'Submeter **reserva**; no fim, **RELEASE** devolve o que não foi gasto.',
        paragraphs: [
          'Enquanto a campanha corre, o **gasto** só pode consumir a **reserva**. Não há overspend: o tecto é o que reservaste.',
          'Quando a campanha **termina** (ou é encerrada), a plataforma faz **RELEASE** do valor reservado que não foi gasto — esse montante volta ao saldo da conta.',
          'Acompanha o extrato: entradas do tipo depósito, reserva, gasto e libertação explicam o movimento do dinheiro sem surpresas.',
        ],
        examples: [
          'Reservaste **€70**, gastaste **€42** → no fim, **RELEASE** devolve cerca de **€28** ao saldo (valores exactos no extrato).',
        ],
        items: [
          'Confirma a reserva no resumo antes de submeter.',
          'Pausa ou encerra se a mensagem já não fizer sentido — o restante pode ser libertado.',
          'Não interprets “saldo baixo” sem olhar às reservas activas.',
          'Usa o período certo nos **relatórios** para cruzar gasto e resultados.',
        ],
      },
      {
        heading: 'Audiências',
        quote: 'Países de destino/actuais, **idiomas** e **contextos** — sem listas carregadas nem atributos sensíveis.',
        paragraphs: [
          'A segmentação usa o vocabulário permitido: países de **destino** ou **actuais**, **idiomas** e **contextos** de conteúdo. Chaves desconhecidas são rejeitadas.',
          '**Não** podes carregar listas de pessoas nem mirar atributos sensíveis. A plataforma foi desenhada para não guardar esse tipo de alvo.',
          'Quanto mais clara a audiência, mais fácil ler o **relatório**. Começa largo o suficiente para entregar, depois afina com base em dados reais — não em palpites invasivos.',
        ],
        items: [
          'Escolhe países e idiomas alinhados com a oferta.',
          'Limita contextos ao que o anúncio realmente trata.',
          'Não tentes contornar com dados pessoais fora da plataforma.',
          'Revê a audiência quando mudares de objectivo.',
        ],
        alerts: [
          '**Proibido** carregar listas de contactos ou segmentar atributos sensíveis. Só o vocabulário permitido no conjunto.',
        ],
      },
      {
        heading: 'Relatórios',
        quote: 'Lê o período certo: impressões, cliques, gasto e o que o objectivo prometeu.',
        paragraphs: [
          'Os **relatórios** mostram o desempenho no intervalo que escolheres. Compara sempre o mesmo período quando avaliares duas campanhas.',
          'Olha primeiro para entrega (impressões / alcance), depois para o custo (**CPM** / **CPC**) e só então para o resultado do objectivo (visitas, engajamento, etc.).',
          'Se o gasto é baixo, pergunta se a reserva, a moderação ou a audiência estão a travar — não aumentes o orçamento às cegas.',
        ],
        items: [
          'Define o intervalo de datas antes de tirar conclusões.',
          'Separa aprendizagem (primeiros dias) de escala.',
          'Exporta ou anota números-chave para a equipa.',
          'Cruza o relatório com o extrato de **gasto**.',
        ],
      },
      {
        heading: 'Equipa',
        quote: 'Convida só no nível que permite equipa; cada papel vê fatias diferentes.',
        paragraphs: [
          'Contas **basic** não têm equipa. Em **business** e **enterprise** podes convidar pessoas com papéis (campanha, criativo, analista, faturação…).',
          'Quem gere faturação deposita e lê o extrato; quem só cria criativos não precisa de mover dinheiro. Separar papéis reduz erros.',
          'Quando alguém sai, remove o acesso. Não partilhes palavras-passe do dono.',
        ],
        items: [
          'Convida com o papel mínimo necessário.',
          'Revê a lista de membros periodicamente.',
          'Explica à equipa o fluxo prepago (reserva / gasto / RELEASE).',
          'Mantém um dono claro responsável pela conta.',
        ],
      },
      {
        heading: 'Problemas frequentes',
        quote: 'A maior parte dos bloqueios é **saldo**, **piso de lance**, **nível** ou **revisão**.',
        paragraphs: [
          'Não submetes? Confirma saldo ≥ total planeado, orçamento diário ≥ **€5**, lance ≥ piso (**CPM** **€1,50** ou **CPC** **€0,10**) e objectivo permitido pelo **nível**.',
          'Campanha em revisão ou limitada? O depósito **não** acelera a aprovação. Espera a decisão de staff e corrige o que o caso indicar.',
          'Transferência **HA-…** sem saldo? Pode levar até **3 dias**. Não abras várias reservas a contar com dinheiro ainda não creditado.',
        ],
        items: [
          'Recalcula diário × dias versus saldo.',
          'Confirma o nível antes de objectivos **MESSAGES** / **LEADS** / **VIDEO_VIEWS**.',
          'Verifica frequência entre **1** e **10**.',
          'Lê a mensagem de erro completa — costuma nomear a regra.',
        ],
        alerts: [
          'Se o envio falhar por saldo curto, **deposita** a diferença; não reduzas a qualidade do criativo só para “passar”.',
        ],
      }
    ]),
  },
  en: {
    title: 'HIMMIH Ads training',
    heroTitle: 'Training to advertise on HIMMIH Ads.',
    seoDescription: 'Practical HIMMIH Ads guide: account, EUR deposits, campaigns, creatives, minimum budget, CPM and CPC, audiences, reports and team.',
    intro: 'This guide teaches how to use **HIMMIH Ads** (ads.immitrip.com): create the **account**, **deposit** in **EUR**, build the hierarchy **campaign → ad set → ad → creative**, set a prepaid **budget** and read **reports**. The numbers below are the platform’s.',
    themeLabel: 'Theme',
    searchPlaceholder: 'Search the training…',
    filterThemes: 'Training themes',
    filterAll: 'All themes',
    emptySearch: 'No theme matches your search. Try other words or clear the filter.',
    examplesLabel: 'Worked examples',
    a11yTextSize: 'Text size',
    sections: build([
      {
        heading: 'Where to start',
        quote: 'First the **account** and **balance**; then the **campaign**; only then the pace of **spend**.',
        paragraphs: [
          '**HIMMIH Ads** is the platform’s advertising surface: the same identity as **HIMMIH TRIP**, with its own manager on ads.immitrip.com.',
          'Treat each theme as a short lesson. Do not create five campaigns on day one — create one well-made campaign with enough balance and learn the full cycle.',
          'The practical order is: **account** → **deposit** → **creative** → **campaign** (objective, audience, placements, budget, review) → follow **reports**.',
          'Everything is **prepaid**: you submit only what the balance covers. There is no surprise invoice at month-end from overspending clicks.',
        ],
        items: [
          'Create the advertiser **account** linked to an active Page.',
          'Deposit at least the minimum (**€20**).',
          'Prepare a clear **creative** before the builder.',
          'Follow the builder steps through **review** and **payment** (reserve).',
          'Return to this guide when a submit fails on balance or rules.',
        ],
      },
      {
        heading: 'Account and tiers',
        quote: 'The account **tier** limits objectives, campaign count and team.',
        paragraphs: [
          'The advertiser **account** lives in **EUR**. Professionals with an active Page start at **basic**: objectives **REACH**, **TRAFFIC**, **PROFILE_VISITS** and **POST_ENGAGEMENT**, up to **3** running campaigns, no team.',
          '**Business** accounts (business-verified advertiser) unlock extra objectives (**MESSAGES**, **LEADS**, **VIDEO_VIEWS**), team and up to **50** running campaigns. **Enterprise** raises the ceiling to **500**.',
          'Each account member has a role (owner, administrator, campaign manager, creative, analyst, billing). Writes go through permissions — do not share the owner session.',
        ],
        items: [
          'Confirm the account tier before choosing an advanced objective.',
          'Link the account to a valid **HIMMIH TRIP** Page.',
          'Invite the team only at tiers that allow it (**business** / **enterprise**).',
          'Review roles when someone leaves the operation.',
        ],
      },
      {
        heading: 'Depositing balance',
        quote: 'Minimum **€20** (2000 cents); maximum **€10000**; suggestions **50 / 100 / 250 / 500**.',
        paragraphs: [
          'Balance is **prepaid in EUR**. The minimum deposit is **€20** (**2000** cents); the maximum is **€10000**. The UI suggests **€50**, **€100**, **€250** and **€500**, and you can type another amount within the limits.',
          'By **bank transfer**, you request the deposit and receive an **HA-…** reference. Staff confirmation can take up to **3 days**. By **card**, the flow uses **HandyPay** when that purpose is open.',
          'Without enough balance for the planned total **reserve**, the campaign does not truly start — you may stay waiting for payment until you deposit the difference.',
        ],
        examples: [
          'You deposit **€100** → the account balance becomes **€100** (after confirmation).',
          'Daily budget **€10** for **7 days** → planned reserve **€70**. With balance **€50**, you **cannot** submit until you deposit at least another **€20**.',
        ],
        items: [
          'Copy the **HA-…** reference exactly on the transfer.',
          'Wait for confirmation before assuming the balance is available.',
          'Deposit with margin if you will launch several campaigns.',
          'Keep the proof until the deposit shows on the statement.',
        ],
        alerts: [
          'Do not create campaigns counting on balance that is still **unconfirmed**. **HA-…** transfers can take up to **3 days**.',
        ],
      },
      {
        heading: 'Campaign and hierarchy',
        quote: '**Campaign** → **ad set** → **ad** → **creative**.',
        paragraphs: [
          'The hierarchy is fixed: the **campaign** sets the objective and envelope; the **ad set** sets audience, placements, bid and frequency; the **ad** links the set to a **creative**.',
          'In the builder, typical steps are: **objective** → **audience** → **placements** → **creative** → **budget** → **schedule** → **review** → **payment** (reserve the total).',
          'Objectives at **basic**: **REACH**, **TRAFFIC**, **PROFILE_VISITS**, **POST_ENGAGEMENT**. At **business** (and above) you also get **MESSAGES**, **LEADS** and **VIDEO_VIEWS**.',
          'Name campaigns clearly: you will need those names in **reports** and with the team.',
        ],
        items: [
          'Choose an **objective** aligned with what you want to measure.',
          'Do not mix contradictory messages in the same ad set.',
          'Review the summary before submit — the reserve uses the planned total.',
          'Keep the hierarchy clean: a weak creative is not “fixed” by blind budget.',
        ],
      },
      {
        heading: 'Creatives',
        quote: 'The **creative** is what people see; everything else only decides who and how often.',
        paragraphs: [
          'Upload image or video under the platform delivery rules. Short copy, honest promise and a valid destination on the platform or an allowed URL.',
          'A good creative answers in seconds: who you are, what you offer, what the person should do next.',
          'Avoid misleading text, false identity or destinations outside the rules. Moderation can limit or reject the campaign — **payment alone does not approve**.',
        ],
        items: [
          'Prepare media before entering the builder.',
          'Align the creative with the **objective** (visit, engagement, message…).',
          'Check spelling and contrast — especially on mobile.',
          'Keep versions: if one fails moderation, you have an alternative.',
        ],
        alerts: [
          '**Payment never approves**: leaving review is a staff decision. Rejection or limits are not “bought” with more balance.',
        ],
      },
      {
        heading: 'Budget and bids',
        quote: 'Minimum daily budget **€5**; **CPM** floor **€1.50**; **CPC** floor **€0.10**.',
        paragraphs: [
          'The minimum **daily budget** is **€5**. Bid floors are **CPM** **€1.50** (per thousand impressions) and **CPC** **€0.10** (per click). You cannot plan below these values.',
          'The default **frequency cap** is **3** impressions per person per day (you can adjust between **1** and **10**). That avoids saturating the same person.',
          'In the **prepaid** model, on submit the platform **reserves** the planned total (for example daily × days). Spend only consumes that reserve — **you cannot overspend**.',
        ],
        examples: [
          'Budget **€10**/day × **7** days → reserve **€70**. Balance **€50** → deposit needed before submit.',
          '**CPM** **€2.00** → **1000** impressions cost **€2**. At **€10**/day ≈ **5000** impressions/day if you win near that bid.',
          '**CPC** **€0.25** → with **€10** you get about **40** clicks (if the bid is accepted and delivery happens).',
        ],
        items: [
          'Calculate the total (daily × days) before submit.',
          'Choose **CPM** or **CPC** according to the objective and the ad set billing event.',
          'Set frequency between **1** and **10**; start at **3** if unsure.',
          'Do not bid below the floor — the platform refuses.',
        ],
      },
      {
        heading: 'Spend and release',
        quote: 'Submit **reserves**; at the end, **RELEASE** returns what was not spent.',
        paragraphs: [
          'While the campaign runs, **spend** can only consume the **reserve**. There is no overspend: the ceiling is what you reserved.',
          'When the campaign **ends** (or is closed), the platform **RELEASE**s reserved value that was not spent — that amount returns to the account balance.',
          'Watch the statement: deposit, reserve, spend and release entries explain the money movement without surprises.',
        ],
        examples: [
          'You reserved **€70**, spent **€42** → at the end, **RELEASE** returns about **€28** to the balance (exact figures on the statement).',
        ],
        items: [
          'Confirm the reserve in the summary before submit.',
          'Pause or close if the message no longer makes sense — the remainder can be released.',
          'Do not interpret “low balance” without looking at active reserves.',
          'Use the right period in **reports** to cross spend and results.',
        ],
      },
      {
        heading: 'Audiences',
        quote: 'Destination/current countries, **languages** and **contexts** — no uploaded lists or sensitive attributes.',
        paragraphs: [
          'Targeting uses the allowed vocabulary: **destination** or **current** countries, **languages** and content **contexts**. Unknown keys are rejected.',
          'You **cannot** upload people lists or target sensitive attributes. The platform is built so that kind of targeting cannot be stored.',
          'The clearer the audience, the easier the **report** is to read. Start wide enough to deliver, then refine from real data — not invasive guesses.',
        ],
        items: [
          'Choose countries and languages aligned with the offer.',
          'Limit contexts to what the ad actually covers.',
          'Do not try to bypass with personal data outside the platform.',
          'Review the audience when you change objective.',
        ],
        alerts: [
          '**Forbidden** to upload contact lists or target sensitive attributes. Only the allowed vocabulary on the ad set.',
        ],
      },
      {
        heading: 'Reports',
        quote: 'Read the right period: impressions, clicks, spend and what the objective promised.',
        paragraphs: [
          '**Reports** show performance in the range you choose. Always compare the same period when judging two campaigns.',
          'Look first at delivery (impressions / reach), then cost (**CPM** / **CPC**), and only then at the objective result (visits, engagement, etc.).',
          'If spend is low, ask whether reserve, moderation or audience is blocking — do not raise budget blindly.',
        ],
        items: [
          'Set the date range before drawing conclusions.',
          'Separate learning (first days) from scale.',
          'Export or note key numbers for the team.',
          'Cross the report with the **spend** statement.',
        ],
      },
      {
        heading: 'Team',
        quote: 'Invite only at tiers that allow a team; each role sees different slices.',
        paragraphs: [
          '**Basic** accounts have no team. On **business** and **enterprise** you can invite people with roles (campaign, creative, analyst, billing…).',
          'Billing managers deposit and read the statement; creative-only members do not need to move money. Separating roles reduces mistakes.',
          'When someone leaves, remove access. Do not share the owner password.',
        ],
        items: [
          'Invite with the minimum necessary role.',
          'Review the member list periodically.',
          'Explain the prepaid flow to the team (reserve / spend / RELEASE).',
          'Keep a clear owner responsible for the account.',
        ],
      },
      {
        heading: 'Common problems',
        quote: 'Most blocks are **balance**, **bid floor**, **tier** or **review**.',
        paragraphs: [
          'Cannot submit? Confirm balance ≥ planned total, daily budget ≥ **€5**, bid ≥ floor (**CPM** **€1.50** or **CPC** **€0.10**) and an objective allowed by the **tier**.',
          'Campaign in review or limited? The deposit **does not** speed approval. Wait for the staff decision and fix what the case says.',
          '**HA-…** transfer with no balance yet? It can take up to **3 days**. Do not open several reserves counting on money not yet credited.',
        ],
        items: [
          'Recalculate daily × days versus balance.',
          'Confirm the tier before **MESSAGES** / **LEADS** / **VIDEO_VIEWS** objectives.',
          'Check frequency between **1** and **10**.',
          'Read the full error message — it usually names the rule.',
        ],
        alerts: [
          'If submit fails for short balance, **deposit** the difference; do not weaken creative quality only to “get through”.',
        ],
      }
    ]),
  },
  es: {
    title: 'Formación HIMMIH Ads',
    heroTitle: 'Formación para anunciar en HIMMIH Ads.',
    seoDescription: 'Guía práctica de HIMMIH Ads: cuenta, depósitos en EUR, campañas, creatividades, presupuesto mínimo, CPM y CPC, audiencias, informes y equipo.',
    intro: 'Esta guía enseña a usar **HIMMIH Ads** (ads.immitrip.com): crear la **cuenta**, **depositar** en **EUR**, montar la jerarquía **campaña → conjunto → anuncio → creativo**, definir **presupuesto** prepago y leer **informes**. Los números de abajo son los de la plataforma.',
    themeLabel: 'Tema',
    searchPlaceholder: 'Buscar en la formación…',
    filterThemes: 'Temas de la formación',
    filterAll: 'Todos los temas',
    emptySearch: 'Ningún tema coincide con la búsqueda. Prueba otras palabras o limpia el filtro.',
    examplesLabel: 'Ejemplos prácticos',
    a11yTextSize: 'Tamaño del texto',
    sections: build([
      {
        heading: 'Por dónde empezar',
        quote: 'Primero la **cuenta** y el **saldo**; después la **campaña**; solo entonces el ritmo de **gasto**.',
        paragraphs: [
          '**HIMMIH Ads** es la superficie de anuncios de la plataforma: la misma identidad de **HIMMIH TRIP**, con gestor propio en ads.immitrip.com.',
          'Trata cada tema como una clase corta. No crees cinco campañas el primer día — crea una bien hecha, con saldo suficiente, y aprende el ciclo completo.',
          'El orden práctico es: **cuenta** → **depósito** → **creativo** → **campaña** (objetivo, audiencia, emplazamientos, presupuesto, revisión) → seguir **informes**.',
          'Todo es **prepago**: envías solo lo que el saldo cubre. No hay factura sorpresa a fin de mes por exceso de clics.',
        ],
        items: [
          'Crea la **cuenta** de anunciante ligada a una Página activa.',
          'Deposita al menos el mínimo (**€20**).',
          'Prepara un **creativo** claro antes del builder.',
          'Sigue los pasos del builder hasta la **revisión** y el **pago** (reserva).',
          'Vuelve a esta guía cuando un envío falle por saldo o reglas.',
        ],
      },
      {
        heading: 'Cuenta y niveles',
        quote: 'El **nivel** de la cuenta limita objetivos, número de campañas y equipo.',
        paragraphs: [
          'La **cuenta** de anunciante vive en **EUR**. Los profesionales con Página activa empiezan en **basic**: objetivos **REACH**, **TRAFFIC**, **PROFILE_VISITS** y **POST_ENGAGEMENT**, hasta **3** campañas en curso, sin equipo.',
          'Las cuentas **business** (anunciante business verificado) abren objetivos extra (**MESSAGES**, **LEADS**, **VIDEO_VIEWS**), equipo y hasta **50** campañas en curso. **Enterprise** sube el techo a **500**.',
          'Cada miembro de la cuenta tiene un rol (dueño, administrador, gestor de campaña, creativo, analista, facturación). Las escrituras pasan por permisos — no compartas la sesión del dueño.',
        ],
        items: [
          'Confirma el nivel de la cuenta antes de elegir un objetivo avanzado.',
          'Vincula la cuenta a una Página válida de **HIMMIH TRIP**.',
          'Invita al equipo solo en el nivel que lo permite (**business** / **enterprise**).',
          'Revisa roles cuando alguien deja la operación.',
        ],
      },
      {
        heading: 'Depositar saldo',
        quote: 'Mínimo **€20** (2000 céntimos); máximo **€10000**; sugerencias **50 / 100 / 250 / 500**.',
        paragraphs: [
          'El saldo es **prepago en EUR**. El depósito mínimo es **€20** (**2000** céntimos); el máximo es **€10000**. La interfaz sugiere **€50**, **€100**, **€250** y **€500**, y puedes escribir otro importe dentro de los límites.',
          'Por **transferencia bancaria**, pides el depósito y recibes una referencia **HA-…**. La confirmación del personal puede tardar hasta **3 días**. Por **tarjeta**, el flujo usa **HandyPay** cuando ese purpose esté abierto.',
          'Sin saldo suficiente para la **reserva** del total planificado, la campaña no arranca de verdad — puedes quedar a la espera de pago hasta depositar la diferencia.',
        ],
        examples: [
          'Depositas **€100** → el saldo de la cuenta pasa a **€100** (tras la confirmación).',
          'Presupuesto diario **€10** durante **7 días** → reserva planificada **€70**. Con saldo **€50**, **no** puedes enviar hasta depositar al menos otros **€20**.',
        ],
        items: [
          'Copia la referencia **HA-…** exactamente en la transferencia.',
          'Espera la confirmación antes de asumir que el saldo ya está disponible.',
          'Deposita con margen si vas a lanzar varias campañas.',
          'Guarda el comprobante hasta que el depósito aparezca en el extracto.',
        ],
        alerts: [
          'No crees campañas contando con saldo aún **no confirmado**. Las transferencias **HA-…** pueden tardar hasta **3 días**.',
        ],
      },
      {
        heading: 'Campaña y jerarquía',
        quote: '**Campaña** → **conjunto de anuncios** → **anuncio** → **creativo**.',
        paragraphs: [
          'La jerarquía es fija: la **campaña** define el objetivo y el sobre; el **conjunto** (ad set) define audiencia, emplazamientos, puja y frecuencia; el **anuncio** vincula el conjunto a un **creativo**.',
          'En el builder, los pasos típicos son: **objetivo** → **audiencia** → **emplazamientos** → **creativo** → **presupuesto** → **calendario** → **revisión** → **pago** (reserva del total).',
          'Objetivos en nivel **basic**: **REACH**, **TRAFFIC**, **PROFILE_VISITS**, **POST_ENGAGEMENT**. En **business** (y superior) entran también **MESSAGES**, **LEADS** y **VIDEO_VIEWS**.',
          'Pon nombres claros a la campaña: los necesitarás en **informes** y con el equipo.',
        ],
        items: [
          'Elige un **objetivo** alineado con lo que quieres medir.',
          'No mezcles mensajes contradictorios en el mismo conjunto.',
          'Revisa el resumen antes de enviar — la reserva usa el total planificado.',
          'Mantén la jerarquía limpia: un creativo débil no se “compensa” con más presupuesto a ciegas.',
        ],
      },
      {
        heading: 'Creatividades',
        quote: 'El **creativo** es lo que la persona ve; el resto solo decide a quién y con qué ritmo.',
        paragraphs: [
          'Sube imagen o vídeo según las reglas de entrega de la plataforma. Texto corto, promesa honesta y destino válido en la plataforma o URL permitida.',
          'Un buen creativo responde en segundos: quién eres, qué ofreces, qué debe hacer la persona a continuación.',
          'Evita texto engañoso, identidad falsa o destinos fuera de las reglas. La moderación puede limitar o rechazar la campaña — el **pago no aprueba solo**.',
        ],
        items: [
          'Prepara el media antes de entrar en el builder.',
          'Alinea el creativo con el **objetivo** (visita, interacción, mensaje…).',
          'Revisa ortografía y contraste — especialmente en móvil.',
          'Guarda versiones: si una falla en moderación, tienes alternativa.',
        ],
        alerts: [
          '**El pago nunca aprueba**: salir de revisión es decisión del personal. El rechazo o los límites no se “compran” con más saldo.',
        ],
      },
      {
        heading: 'Presupuesto y pujas',
        quote: 'Presupuesto diario mínimo **€5**; piso **CPM** **€1,50**; piso **CPC** **€0,10**.',
        paragraphs: [
          'El **presupuesto diario** mínimo es **€5**. Los pisos de puja son **CPM** **€1,50** (por mil impresiones) y **CPC** **€0,10** (por clic). No puedes planificar por debajo de estos valores.',
          'El **límite de frecuencia** predeterminado es **3** impresiones por persona y día (puedes ajustar entre **1** y **10**). Así evitas saturar a la misma persona.',
          'En el modelo **prepago**, al enviar la plataforma **reserva** el total planificado (por ejemplo diario × días). El gasto solo consume esa reserva — **no puedes gastar de más**.',
        ],
        examples: [
          'Presupuesto **€10**/día × **7** días → reserva **€70**. Saldo **€50** → falta depósito antes de enviar.',
          '**CPM** **€2,00** → **1000** impresiones cuestan **€2**. A **€10**/día ≈ **5000** impresiones/día si ganas cerca de esa puja.',
          '**CPC** **€0,25** → con **€10** obtienes unos **40** clics (si la puja se acepta y hay entrega).',
        ],
        items: [
          'Calcula el total (diario × días) antes de enviar.',
          'Elige **CPM** o **CPC** según el objetivo y el evento de facturación del conjunto.',
          'Ajusta la frecuencia entre **1** y **10**; empieza en **3** si no sabes.',
          'No bajes la puja por debajo del piso — la plataforma lo rechaza.',
        ],
      },
      {
        heading: 'Gasto y liberación',
        quote: 'Enviar **reserva**; al final, **RELEASE** devuelve lo no gastado.',
        paragraphs: [
          'Mientras la campaña corre, el **gasto** solo puede consumir la **reserva**. No hay overspend: el techo es lo que reservaste.',
          'Cuando la campaña **termina** (o se cierra), la plataforma hace **RELEASE** del valor reservado no gastado — ese importe vuelve al saldo de la cuenta.',
          'Sigue el extracto: entradas de depósito, reserva, gasto y liberación explican el movimiento del dinero sin sorpresas.',
        ],
        examples: [
          'Reservaste **€70**, gastaste **€42** → al final, **RELEASE** devuelve unos **€28** al saldo (cifras exactas en el extracto).',
        ],
        items: [
          'Confirma la reserva en el resumen antes de enviar.',
          'Pausa o cierra si el mensaje ya no tiene sentido — el resto puede liberarse.',
          'No interpretes “saldo bajo” sin mirar las reservas activas.',
          'Usa el periodo correcto en **informes** para cruzar gasto y resultados.',
        ],
      },
      {
        heading: 'Audiencias',
        quote: 'Países de destino/actuales, **idiomas** y **contextos** — sin listas cargadas ni atributos sensibles.',
        paragraphs: [
          'La segmentación usa el vocabulario permitido: países de **destino** o **actuales**, **idiomas** y **contextos** de contenido. Las claves desconocidas se rechazan.',
          '**No** puedes cargar listas de personas ni apuntar a atributos sensibles. La plataforma está diseñada para no guardar ese tipo de objetivo.',
          'Cuanto más clara la audiencia, más fácil leer el **informe**. Empieza lo bastante amplio para entregar, luego afina con datos reales — no con conjeturas invasivas.',
        ],
        items: [
          'Elige países e idiomas alineados con la oferta.',
          'Limita contextos a lo que el anuncio trata de verdad.',
          'No intentes saltarte las reglas con datos personales fuera de la plataforma.',
          'Revisa la audiencia cuando cambies de objetivo.',
        ],
        alerts: [
          '**Prohibido** cargar listas de contactos o segmentar atributos sensibles. Solo el vocabulario permitido en el conjunto.',
        ],
      },
      {
        heading: 'Informes',
        quote: 'Lee el periodo correcto: impresiones, clics, gasto y lo que prometió el objetivo.',
        paragraphs: [
          'Los **informes** muestran el rendimiento en el intervalo que elijas. Compara siempre el mismo periodo al evaluar dos campañas.',
          'Mira primero la entrega (impresiones / alcance), luego el coste (**CPM** / **CPC**) y solo entonces el resultado del objetivo (visitas, interacción, etc.).',
          'Si el gasto es bajo, pregunta si la reserva, la moderación o la audiencia están frenando — no subas el presupuesto a ciegas.',
        ],
        items: [
          'Define el intervalo de fechas antes de sacar conclusiones.',
          'Separa aprendizaje (primeros días) de escala.',
          'Exporta o anota cifras clave para el equipo.',
          'Cruza el informe con el extracto de **gasto**.',
        ],
      },
      {
        heading: 'Equipo',
        quote: 'Invita solo en el nivel que permite equipo; cada rol ve porciones distintas.',
        paragraphs: [
          'Las cuentas **basic** no tienen equipo. En **business** y **enterprise** puedes invitar personas con roles (campaña, creativo, analista, facturación…).',
          'Quien gestiona facturación deposita y lee el extracto; quien solo crea creatividades no necesita mover dinero. Separar roles reduce errores.',
          'Cuando alguien se va, quita el acceso. No compartas la contraseña del dueño.',
        ],
        items: [
          'Invita con el rol mínimo necesario.',
          'Revisa la lista de miembros periódicamente.',
          'Explica al equipo el flujo prepago (reserva / gasto / RELEASE).',
          'Mantén un dueño claro responsable de la cuenta.',
        ],
      },
      {
        heading: 'Problemas frecuentes',
        quote: 'La mayoría de bloqueos son **saldo**, **piso de puja**, **nivel** o **revisión**.',
        paragraphs: [
          '¿No envías? Confirma saldo ≥ total planificado, presupuesto diario ≥ **€5**, puja ≥ piso (**CPM** **€1,50** o **CPC** **€0,10**) y objetivo permitido por el **nivel**.',
          '¿Campaña en revisión o limitada? El depósito **no** acelera la aprobación. Espera la decisión del personal y corrige lo que indique el caso.',
          '¿Transferencia **HA-…** sin saldo? Puede tardar hasta **3 días**. No abras varias reservas contando con dinero aún no abonado.',
        ],
        items: [
          'Recalcula diario × días frente al saldo.',
          'Confirma el nivel antes de objetivos **MESSAGES** / **LEADS** / **VIDEO_VIEWS**.',
          'Verifica la frecuencia entre **1** y **10**.',
          'Lee el mensaje de error completo — suele nombrar la regla.',
        ],
        alerts: [
          'Si el envío falla por saldo corto, **deposita** la diferencia; no debilites la calidad del creativo solo para “pasar”.',
        ],
      }
    ]),
  },
  fr: {
    title: 'Formation HIMMIH Ads',
    heroTitle: 'Formation pour annoncer sur HIMMIH Ads.',
    seoDescription: 'Guide pratique HIMMIH Ads : compte, dépôts en EUR, campagnes, créatifs, budget minimum, CPM et CPC, audiences, rapports et équipe.',
    intro: 'Ce guide enseigne à utiliser **HIMMIH Ads** (ads.immitrip.com) : créer le **compte**, **déposer** en **EUR**, monter la hiérarchie **campagne → ensemble → annonce → créatif**, définir un **budget** prépayé et lire les **rapports**. Les chiffres ci-dessous sont ceux de la plateforme.',
    themeLabel: 'Thème',
    searchPlaceholder: 'Rechercher dans la formation…',
    filterThemes: 'Thèmes de la formation',
    filterAll: 'Tous les thèmes',
    emptySearch: 'Aucun thème ne correspond à la recherche. Essayez d’autres mots ou effacez le filtre.',
    examplesLabel: 'Exemples concrets',
    a11yTextSize: 'Taille du texte',
    sections: build([
      {
        heading: 'Par où commencer',
        quote: 'D’abord le **compte** et le **solde** ; puis la **campagne** ; seulement ensuite le rythme de **dépense**.',
        paragraphs: [
          '**HIMMIH Ads** est la surface publicitaire de la plateforme : la même identité que **HIMMIH TRIP**, avec son propre gestionnaire sur ads.immitrip.com.',
          'Traitez chaque thème comme une courte leçon. Ne créez pas cinq campagnes le premier jour — créez-en une bien faite, avec assez de solde, et apprenez le cycle complet.',
          'L’ordre pratique est : **compte** → **dépôt** → **créatif** → **campagne** (objectif, audience, emplacements, budget, revue) → suivre les **rapports**.',
          'Tout est **prépayé** : vous soumettez seulement ce que le solde couvre. Pas de facture surprise en fin de mois pour trop de clics.',
        ],
        items: [
          'Créez le **compte** annonceur lié à une Page active.',
          'Déposez au moins le minimum (**€20**).',
          'Préparez un **créatif** clair avant le builder.',
          'Suivez les étapes du builder jusqu’à la **revue** et le **paiement** (réserve).',
          'Revenez à ce guide quand une soumission échoue pour solde ou règles.',
        ],
      },
      {
        heading: 'Compte et niveaux',
        quote: 'Le **niveau** du compte limite objectifs, nombre de campagnes et équipe.',
        paragraphs: [
          'Le **compte** annonceur vit en **EUR**. Les professionnels avec Page active commencent en **basic** : objectifs **REACH**, **TRAFFIC**, **PROFILE_VISITS** et **POST_ENGAGEMENT**, jusqu’à **3** campagnes en cours, sans équipe.',
          'Les comptes **business** (annonceur business vérifié) ouvrent des objectifs extra (**MESSAGES**, **LEADS**, **VIDEO_VIEWS**), l’équipe et jusqu’à **50** campagnes en cours. **Enterprise** monte le plafond à **500**.',
          'Chaque membre du compte a un rôle (propriétaire, administrateur, gestionnaire de campagne, créatif, analyste, facturation). Les écritures passent par des permissions — ne partagez pas la session du propriétaire.',
        ],
        items: [
          'Confirmez le niveau du compte avant de choisir un objectif avancé.',
          'Liez le compte à une Page **HIMMIH TRIP** valide.',
          'Invitez l’équipe seulement au niveau qui le permet (**business** / **enterprise**).',
          'Revoyez les rôles quand quelqu’un quitte l’opération.',
        ],
      },
      {
        heading: 'Déposer du solde',
        quote: 'Minimum **€20** (2000 centimes) ; maximum **€10000** ; suggestions **50 / 100 / 250 / 500**.',
        paragraphs: [
          'Le solde est **prépayé en EUR**. Le dépôt minimum est **€20** (**2000** centimes) ; le maximum est **€10000**. L’interface suggère **€50**, **€100**, **€250** et **€500**, et vous pouvez saisir un autre montant dans les limites.',
          'Par **virement bancaire**, vous demandez le dépôt et recevez une référence **HA-…**. La confirmation du personnel peut prendre jusqu’à **3 jours**. Par **carte**, le flux utilise **HandyPay** quand ce purpose est ouvert.',
          'Sans solde suffisant pour la **réserve** du total planifié, la campagne ne démarre pas vraiment — vous pouvez rester en attente de paiement jusqu’à déposer la différence.',
        ],
        examples: [
          'Vous déposez **€100** → le solde du compte devient **€100** (après confirmation).',
          'Budget quotidien **€10** pendant **7 jours** → réserve planifiée **€70**. Avec solde **€50**, vous **ne pouvez pas** soumettre tant que vous n’avez pas déposé au moins **€20** de plus.',
        ],
        items: [
          'Copiez la référence **HA-…** exactement sur le virement.',
          'Attendez la confirmation avant de croire le solde disponible.',
          'Déposez avec une marge si vous lancez plusieurs campagnes.',
          'Gardez la preuve jusqu’à ce que le dépôt apparaisse au relevé.',
        ],
        alerts: [
          'Ne créez pas de campagnes en comptant sur un solde encore **non confirmé**. Les virements **HA-…** peuvent prendre jusqu’à **3 jours**.',
        ],
      },
      {
        heading: 'Campagne et hiérarchie',
        quote: '**Campagne** → **ensemble d’annonces** → **annonce** → **créatif**.',
        paragraphs: [
          'La hiérarchie est fixe : la **campagne** fixe l’objectif et l’enveloppe ; l’**ensemble** (ad set) fixe audience, emplacements, enchère et fréquence ; l’**annonce** lie l’ensemble à un **créatif**.',
          'Dans le builder, les étapes typiques sont : **objectif** → **audience** → **emplacements** → **créatif** → **budget** → **calendrier** → **revue** → **paiement** (réserver le total).',
          'Objectifs au niveau **basic** : **REACH**, **TRAFFIC**, **PROFILE_VISITS**, **POST_ENGAGEMENT**. Au niveau **business** (et au-dessus) s’ajoutent **MESSAGES**, **LEADS** et **VIDEO_VIEWS**.',
          'Donnez des noms clairs à la campagne : vous en aurez besoin dans les **rapports** et avec l’équipe.',
        ],
        items: [
          'Choisissez un **objectif** aligné sur ce que vous voulez mesurer.',
          'Ne mélangez pas de messages contradictoires dans le même ensemble.',
          'Relisez le résumé avant de soumettre — la réserve utilise le total planifié.',
          'Gardez la hiérarchie propre : un créatif faible ne se « compense » pas avec plus de budget à l’aveugle.',
        ],
      },
      {
        heading: 'Créatifs',
        quote: 'Le **créatif** est ce que la personne voit ; le reste décide seulement à qui et à quel rythme.',
        paragraphs: [
          'Téléversez image ou vidéo selon les règles de livraison de la plateforme. Texte court, promesse honnête et destination valide sur la plateforme ou URL autorisée.',
          'Un bon créatif répond en quelques secondes : qui vous êtes, ce que vous offrez, ce que la personne doit faire ensuite.',
          'Évitez le texte trompeur, une fausse identité ou des destinations hors règles. La modération peut limiter ou refuser la campagne — le **paiement n’approuve pas seul**.',
        ],
        items: [
          'Préparez le média avant d’entrer dans le builder.',
          'Alignez le créatif sur l’**objectif** (visite, engagement, message…).',
          'Vérifiez orthographe et contraste — surtout sur mobile.',
          'Gardez des versions : si une échoue en modération, vous avez une alternative.',
        ],
        alerts: [
          '**Le paiement n’approuve jamais** : sortir de revue est une décision du personnel. Refus ou limites ne s’« achètent » pas avec plus de solde.',
        ],
      },
      {
        heading: 'Budget et enchères',
        quote: 'Budget quotidien minimum **€5** ; plancher **CPM** **€1,50** ; plancher **CPC** **€0,10**.',
        paragraphs: [
          'Le **budget quotidien** minimum est **€5**. Les planchers d’enchère sont **CPM** **€1,50** (pour mille impressions) et **CPC** **€0,10** (par clic). Vous ne pouvez pas planifier en dessous.',
          'Le **plafond de fréquence** par défaut est **3** impressions par personne et par jour (réglable entre **1** et **10**). Cela évite de saturer la même personne.',
          'Dans le modèle **prépayé**, à la soumission la plateforme **réserve** le total planifié (par exemple quotidien × jours). La dépense ne consomme que cette réserve — **vous ne pouvez pas trop dépenser**.',
        ],
        examples: [
          'Budget **€10**/jour × **7** jours → réserve **€70**. Solde **€50** → dépôt nécessaire avant soumission.',
          '**CPM** **€2,00** → **1000** impressions coûtent **€2**. À **€10**/jour ≈ **5000** impressions/jour si vous gagnez près de cette enchère.',
          '**CPC** **€0,25** → avec **€10** vous obtenez environ **40** clics (si l’enchère est acceptée et qu’il y a livraison).',
        ],
        items: [
          'Calculez le total (quotidien × jours) avant de soumettre.',
          'Choisissez **CPM** ou **CPC** selon l’objectif et l’événement de facturation de l’ensemble.',
          'Réglez la fréquence entre **1** et **10** ; commencez à **3** en cas de doute.',
          'Ne descendez pas l’enchère sous le plancher — la plateforme refuse.',
        ],
      },
      {
        heading: 'Dépense et libération',
        quote: 'Soumettre **réserve** ; à la fin, **RELEASE** rend ce qui n’a pas été dépensé.',
        paragraphs: [
          'Pendant que la campagne tourne, la **dépense** ne peut consommer que la **réserve**. Pas de dépassement : le plafond est ce que vous avez réservé.',
          'Quand la campagne **se termine** (ou est fermée), la plateforme fait un **RELEASE** de la valeur réservée non dépensée — ce montant revient au solde du compte.',
          'Suivez le relevé : dépôts, réserves, dépenses et libérations expliquent le mouvement d’argent sans surprise.',
        ],
        examples: [
          'Vous avez réservé **€70**, dépensé **€42** → à la fin, **RELEASE** rend environ **€28** au solde (chiffres exacts sur le relevé).',
        ],
        items: [
          'Confirmez la réserve dans le résumé avant de soumettre.',
          'Mettez en pause ou fermez si le message n’a plus de sens — le reste peut être libéré.',
          'N’interprétez pas « solde bas » sans regarder les réserves actives.',
          'Utilisez la bonne période dans les **rapports** pour croiser dépense et résultats.',
        ],
      },
      {
        heading: 'Audiences',
        quote: 'Pays de destination/actuels, **langues** et **contextes** — pas de listes importées ni d’attributs sensibles.',
        paragraphs: [
          'Le ciblage utilise le vocabulaire autorisé : pays de **destination** ou **actuels**, **langues** et **contextes** de contenu. Les clés inconnues sont refusées.',
          'Vous **ne pouvez pas** importer de listes de personnes ni cibler des attributs sensibles. La plateforme est conçue pour ne pas stocker ce type de cible.',
          'Plus l’audience est claire, plus le **rapport** est lisible. Commencez assez large pour livrer, puis affinez avec des données réelles — pas des conjectures invasives.',
        ],
        items: [
          'Choisissez pays et langues alignés sur l’offre.',
          'Limitez les contextes à ce que l’annonce traite vraiment.',
          'N’essayez pas de contourner avec des données personnelles hors plateforme.',
          'Revoyez l’audience quand vous changez d’objectif.',
        ],
        alerts: [
          '**Interdit** d’importer des listes de contacts ou de cibler des attributs sensibles. Seulement le vocabulaire autorisé sur l’ensemble.',
        ],
      },
      {
        heading: 'Rapports',
        quote: 'Lisez la bonne période : impressions, clics, dépense et ce que l’objectif promettait.',
        paragraphs: [
          'Les **rapports** montrent la performance sur l’intervalle choisi. Comparez toujours la même période pour juger deux campagnes.',
          'Regardez d’abord la livraison (impressions / portée), puis le coût (**CPM** / **CPC**), et seulement ensuite le résultat de l’objectif (visites, engagement, etc.).',
          'Si la dépense est faible, demandez si la réserve, la modération ou l’audience bloque — n’augmentez pas le budget à l’aveugle.',
        ],
        items: [
          'Définissez l’intervalle de dates avant de conclure.',
          'Séparez l’apprentissage (premiers jours) de l’échelle.',
          'Exportez ou notez les chiffres clés pour l’équipe.',
          'Croisez le rapport avec le relevé de **dépense**.',
        ],
      },
      {
        heading: 'Équipe',
        quote: 'Invitez seulement au niveau qui permet une équipe ; chaque rôle voit des parts différentes.',
        paragraphs: [
          'Les comptes **basic** n’ont pas d’équipe. En **business** et **enterprise** vous pouvez inviter des personnes avec des rôles (campagne, créatif, analyste, facturation…).',
          'Qui gère la facturation dépose et lit le relevé ; qui ne crée que des créatifs n’a pas besoin de déplacer l’argent. Séparer les rôles réduit les erreurs.',
          'Quand quelqu’un part, retirez l’accès. Ne partagez pas le mot de passe du propriétaire.',
        ],
        items: [
          'Invitez avec le rôle minimum nécessaire.',
          'Revoyez la liste des membres périodiquement.',
          'Expliquez à l’équipe le flux prépayé (réserve / dépense / RELEASE).',
          'Gardez un propriétaire clair responsable du compte.',
        ],
      },
      {
        heading: 'Problèmes fréquents',
        quote: 'La plupart des blocages sont **solde**, **plancher d’enchère**, **niveau** ou **revue**.',
        paragraphs: [
          'Vous ne soumettez pas ? Confirmez solde ≥ total planifié, budget quotidien ≥ **€5**, enchère ≥ plancher (**CPM** **€1,50** ou **CPC** **€0,10**) et objectif autorisé par le **niveau**.',
          'Campagne en revue ou limitée ? Le dépôt **n’accélère pas** l’approbation. Attendez la décision du personnel et corrigez ce que le dossier indique.',
          'Virement **HA-…** sans solde ? Cela peut prendre jusqu’à **3 jours**. N’ouvrez pas plusieurs réserves en comptant sur de l’argent pas encore crédité.',
        ],
        items: [
          'Recalculez quotidien × jours face au solde.',
          'Confirmez le niveau avant les objectifs **MESSAGES** / **LEADS** / **VIDEO_VIEWS**.',
          'Vérifiez la fréquence entre **1** et **10**.',
          'Lisez le message d’erreur complet — il nomme souvent la règle.',
        ],
        alerts: [
          'Si la soumission échoue pour solde insuffisant, **déposez** la différence ; n’affaiblissez pas la qualité du créatif seulement pour « passer ».',
        ],
      }
    ]),
  },
  sw: {
    title: 'Elimu ya HIMMIH Ads',
    heroTitle: 'Elimu ya kutangaza kwenye HIMMIH Ads.',
    seoDescription: 'Mwongozo wa HIMMIH Ads: akaunti, amana za EUR, kampeni, ubunifu, bajeti ya chini, CPM na CPC, hadhira, ripoti na timu.',
    intro: 'Mwongozo huu unafundisha kutumia **HIMMIH Ads** (ads.immitrip.com): fungua **akaunti**, **weka amana** kwa **EUR**, jenga hierarkia **kampeni → seti → tangazo → ubunifu**, weka **bajeti** ya malipo mapema na soma **ripoti**. Nambari zilizo hapa chini ni za jukwaa.',
    themeLabel: 'Mada',
    searchPlaceholder: 'Tafuta katika elimu…',
    filterThemes: 'Mada za elimu',
    filterAll: 'Mada zote',
    emptySearch: 'Hakuna mada inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
    examplesLabel: 'Mifano ya vitendo',
    a11yTextSize: 'Ukubwa wa maandishi',
    sections: build([
      {
        heading: 'Mahali pa kuanza',
        quote: 'Kwanza **akaunti** na **salio**; kisha **kampeni**; baadaye tu kasi ya **matumizi**.',
        paragraphs: [
          '**HIMMIH Ads** ni uso wa matangazo wa jukwaa: utambulisho ule ule wa **HIMMIH TRIP**, wenye meneja wake kwenye ads.immitrip.com.',
          'Chukulia kila mada kama somo fupi. Usitungue kampeni tano siku ya kwanza — tengeneza moja iliyofanywa vizuri, yenye salio la kutosha, na ujifunze mzunguko kamili.',
          'Mpangilio wa vitendo: **akaunti** → **amana** → **ubunifu** → **kampeni** (lengo, hadhira, maeneo, bajeti, ukaguzi) → fuata **ripoti**.',
          'Kila kitu ni **malipo mapema**: unawasilisha tu kinachofunikwa na salio. Hakuna ankara ya mshangao mwisho wa mwezi kwa kubofya kupita kiasi.',
        ],
        items: [
          'Unda **akaunti** ya mtangazaji iliyounganishwa na Ukurasa amilifu.',
          'Weka angalau kiwango cha chini (**€20**).',
          'Andaa **ubunifu** wazi kabla ya builder.',
          'Fuata hatua za builder hadi **ukaguzi** na **malipo** (hifadhi).',
          'Rudi kwenye mwongozo huu uwasilishaji unaposhindwa kwa salio au sheria.',
        ],
      },
      {
        heading: 'Akaunti na ngazi',
        quote: '**Ngazi** ya akaunti inazuia malengo, idadi ya kampeni na timu.',
        paragraphs: [
          '**Akaunti** ya mtangazaji inaishi kwa **EUR**. Wataalamu wenye Ukurasa amilifu wanaanza kwa **basic**: malengo **REACH**, **TRAFFIC**, **PROFILE_VISITS** na **POST_ENGAGEMENT**, hadi kampeni **3** zinazoendesha, bila timu.',
          'Akaunti za **business** (mtangazaji wa business aliyethibitishwa) zinafungua malengo ya ziada (**MESSAGES**, **LEADS**, **VIDEO_VIEWS**), timu na hadi kampeni **50** zinazoendesha. **Enterprise** inainua kiwango hadi **500**.',
          'Kila mwanachama wa akaunti ana jukumu (mmiliki, msimamizi, meneja wa kampeni, ubunifu, mchambuzi, bili). Maandishi hupitia ruhusa — usishiriki kikao cha mmiliki.',
        ],
        items: [
          'Thibitisha ngazi ya akaunti kabla ya kuchagua lengo la juu.',
          'Unganisha akaunti na Ukurasa halali wa **HIMMIH TRIP**.',
          'Alika timu tu kwenye ngazi zinazoruhusu (**business** / **enterprise**).',
          'Kagua majukumu mtu anapoondoka kwenye operesheni.',
        ],
      },
      {
        heading: 'Kuweka salio',
        quote: 'Chini **€20** (senti 2000); juu **€10000**; mapendekezo **50 / 100 / 250 / 500**.',
        paragraphs: [
          'Salio ni **malipo mapema kwa EUR**. Amana ya chini ni **€20** (**senti 2000**); ya juu ni **€10000**. Kiolesura kinapendekeza **€50**, **€100**, **€250** na **€500**, na unaweza kuandika kiasi kingine ndani ya mipaka.',
          'Kwa **uhamisho wa benki**, unaomba amana na unapata rejea **HA-…**. Uthibitisho wa wafanyakazi unaweza kuchukua hadi **siku 3**. Kwa **kadi**, mtiririko unatumia **HandyPay** purpose hiyo ikiwa wazi.',
          'Bila salio la kutosha kwa **hifadhi** ya jumla iliyopangwa, kampeni haianzi kweli — unaweza kubaki ukingoja malipo hadi uweke tofauti.',
        ],
        examples: [
          'Unaweka **€100** → salio la akaunti linakuwa **€100** (baada ya uthibitisho).',
          'Bajeti ya kila siku **€10** kwa **siku 7** → hifadhi iliyopangwa **€70**. Salio **€50**, **huwezi** kuwasilisha hadi uweke angalau **€20** zaidi.',
        ],
        items: [
          'Nakili rejea **HA-…** haswa kwenye uhamisho.',
          'Subiri uthibitisho kabla ya kudhani salio lipo.',
          'Weka na nafasi ukizindua kampeni kadhaa.',
          'Hifadhi uthibitisho hadi amana ionekane kwenye taarifa.',
        ],
        alerts: [
          'Usitungue kampeni ukitegemea salio bado **lisilothibitishwa**. Uhamisho **HA-…** unaweza kuchukua hadi **siku 3**.',
        ],
      },
      {
        heading: 'Kampeni na hierarkia',
        quote: '**Kampeni** → **seti ya matangazo** → **tangazo** → **ubunifu**.',
        paragraphs: [
          'Hierarkia ni thabiti: **kampeni** inaweka lengo na bahasha; **seti** (ad set) inaweka hadhira, maeneo, zabuni na marudio; **tangazo** linaunganisha seti na **ubunifu**.',
          'Katika builder, hatua za kawaida: **lengo** → **hadhira** → **maeneo** → **ubunifu** → **bajeti** → **ratiba** → **ukaguzi** → **malipo** (hifadhi jumla).',
          'Malengo katika **basic**: **REACH**, **TRAFFIC**, **PROFILE_VISITS**, **POST_ENGAGEMENT**. Katika **business** (na juu) pia **MESSAGES**, **LEADS** na **VIDEO_VIEWS**.',
          'Weka majina wazi kwa kampeni: utahitaji katika **ripoti** na na timu.',
        ],
        items: [
          'Chagua **lengo** linalolingana na unachotaka kupima.',
          'Usichanganye ujumbe unaopingana katika seti ile ile.',
          'Kagua muhtasari kabla ya kuwasilisha — hifadhi inatumia jumla iliyopangwa.',
          'Weka hierarkia safi: ubunifu dhaifu hautatolewa kwa bajeti ya upofu.',
        ],
      },
      {
        heading: 'Ubunifu',
        quote: '**Ubunifu** ndio mtu anaona; mengine yanaamua tu nani na kwa kasi gani.',
        paragraphs: [
          'Pakia picha au video kulingana na sheria za uwasilishaji wa jukwaa. Nakala fupi, ahadi ya kweli na lengo halali kwenye jukwaa au URL inayoruhusiwa.',
          'Ubunifu mzuri unajibu kwa sekunde: wewe ni nani, unatoa nini, mtu anapaswa kufanya nini baadaye.',
          'Epuka maandishi ya udanganyifu, utambulisho wa uwongo au majengo nje ya sheria. Usimamizi unaweza kuzuia au kukataa kampeni — **malipo pekee hayaidhinishi**.',
        ],
        items: [
          'Andaa midia kabla ya kuingia builder.',
          'Linganisha ubunifu na **lengo** (ziara, ushiriki, ujumbe…).',
          'Kagua tahajia na tofauti — hasa kwenye simu.',
          'Hifadhi matoleo: moja ikishindwa usimamizi, una mbadala.',
        ],
        alerts: [
          '**Malipo hayaidhinishi kamwe**: kuondoka katika ukaguzi ni uamuzi wa wafanyakazi. Kukataliwa au vizuizi havinunuliwi kwa salio zaidi.',
        ],
      },
      {
        heading: 'Bajeti na zabuni',
        quote: 'Bajeti ya chini ya kila siku **€5**; sakafu ya **CPM** **€1.50**; sakafu ya **CPC** **€0.10**.',
        paragraphs: [
          '**Bajeti ya kila siku** ya chini ni **€5**. Sakafu za zabuni ni **CPM** **€1.50** (kwa maonyesho elfu) na **CPC** **€0.10** (kwa bofya). Huwezi kupanga chini ya hivi.',
          '**Kikomo cha marudio** cha chaguo-msingi ni maonyesho **3** kwa mtu kwa siku (unaweza kurekebisha kati ya **1** na **10**). Hiyo inazuia kumchosha mtu yule yule.',
          'Katika mfano wa **malipo mapema**, unapowasilisha jukwaa **linahifadhi** jumla iliyopangwa (kwa mfano ya kila siku × siku). Matumizi yanatumia hifadhi hiyo tu — **huwezi kutumia kupita**.',
        ],
        examples: [
          'Bajeti **€10**/siku × **siku 7** → hifadhi **€70**. Salio **€50** → amana inahitajika kabla ya kuwasilisha.',
          '**CPM** **€2.00** → maonyesho **1000** yanagharimu **€2**. Kwa **€10**/siku ≈ maonyesho **5000**/siku ukishinda karibu na zabuni hiyo.',
          '**CPC** **€0.25** → kwa **€10** unapata takriban bofya **40** (zabuni ikikubaliwa na uwasilishaji ukitokea).',
        ],
        items: [
          'Hesabu jumla (ya kila siku × siku) kabla ya kuwasilisha.',
          'Chagua **CPM** au **CPC** kulingana na lengo na tukio la bili la seti.',
          'Weka marudio kati ya **1** na **10**; anza kwa **3** usipojua.',
          'Usishuke zabuni chini ya sakafu — jukwaa linakataa.',
        ],
      },
      {
        heading: 'Matumizi na kuachilia',
        quote: 'Kuwasilisha **kunahifadhi**; mwishoni, **RELEASE** inarudisha kisichotumika.',
        paragraphs: [
          'Kampeni inapoendesha, **matumizi** yanaweza kutumia **hifadhi** tu. Hakuna overspend: kiwango cha juu ni ulichohifadhi.',
          'Kampeni **inapoisha** (au kufungwa), jukwaa hufanya **RELEASE** ya thamani iliyohifadhiwa isiyotumika — kiasi hicho kinarudi kwenye salio la akaunti.',
          'Fuata taarifa: amana, hifadhi, matumizi na kuachilia vinaeleza mwendo wa pesa bila mshangao.',
        ],
        examples: [
          'Ulihifadhi **€70**, ulitumia **€42** → mwishoni, **RELEASE** inarudisha takriban **€28** kwenye salio (nambari halisi kwenye taarifa).',
        ],
        items: [
          'Thibitisha hifadhi kwenye muhtasari kabla ya kuwasilisha.',
          'Sitisha au funga ujumbe usipofaa tena — kilichobaki kinaweza kuachiliwa.',
          'Usifasiri “salio dogo” bila kuangalia hifadhi amilifu.',
          'Tumia kipindi sahihi katika **ripoti** kuvuka matumizi na matokeo.',
        ],
      },
      {
        heading: 'Hadhira',
        quote: 'Nchi za marudio/za sasa, **lugha** na **muktadha** — bila orodha zilizopakiwa wala sifa nyeti.',
        paragraphs: [
          'Ulengaji unatumia msamiati unaoruhusiwa: nchi za **marudio** au **za sasa**, **lugha** na **muktadha** wa maudhui. Funguo zisizojulikana zinakataliwa.',
          '**Huwezi** kupakia orodha za watu wala kulenga sifa nyeti. Jukwaa limeundwa ili aina hiyo ya lengo isihifadhiwe.',
          'Hadhira iko wazi zaidi, **ripoti** inasomeka rahisi. Anza pana vya kutosha kuwasilisha, kisha boresha kwa data halisi — si makadirio ya kuvamia.',
        ],
        items: [
          'Chagua nchi na lugha zinazolingana na ofa.',
          'Punguza muktadha kwa kile tangazo linashughulikia kweli.',
          'Usijaribu kukwepa kwa data binafsi nje ya jukwaa.',
          'Kagua hadhira unapobadilisha lengo.',
        ],
        alerts: [
          '**Marufuku** kupakia orodha za mawasiliano au kulenga sifa nyeti. Msamiati unaoruhusiwa kwenye seti tu.',
        ],
      },
      {
        heading: 'Ripoti',
        quote: 'Soma kipindi sahihi: maonyesho, bofya, matumizi na kile lengo liliahidi.',
        paragraphs: [
          '**Ripoti** zinaonyesha utendaji katika kipindi unachochagua. Linganisha kipindi kile kile unapotathmini kampeni mbili.',
          'Angalia kwanza uwasilishaji (maonyesho / ufikiaji), kisha gharama (**CPM** / **CPC**), na baadaye tu matokeo ya lengo (ziara, ushiriki, n.k.).',
          'Matumizi yakiwa ya chini, uliza kama hifadhi, usimamizi au hadhira inazuia — usiongeze bajeti kwa upofu.',
        ],
        items: [
          'Weka kipindi cha tarehe kabla ya kuhitimisha.',
          'Tenganisha kujifunza (siku za kwanza) na kuongeza.',
          'Hamisha au andika nambari muhimu kwa timu.',
          'Vuka ripoti na taarifa ya **matumizi**.',
        ],
      },
      {
        heading: 'Timu',
        quote: 'Alika tu kwenye ngazi zinazoruhusu timu; kila jukumu linaona sehemu tofauti.',
        paragraphs: [
          'Akaunti za **basic** hazina timu. Kwenye **business** na **enterprise** unaweza kualika watu wenye majukumu (kampeni, ubunifu, mchambuzi, bili…).',
          'Anayesimamia bili anaweka amana na kusoma taarifa; anayeunda ubunifu tu hahitaji kuhamisha pesa. Kutenganisha majukumu kunapunguza makosa.',
          'Mtu anapoondoka, ondoa ufikiaji. Usishiriki nenosiri la mmiliki.',
        ],
        items: [
          'Alika kwa jukumu la chini linalohitajika.',
          'Kagua orodha ya wanachama mara kwa mara.',
          'Eleza timu mtiririko wa malipo mapema (hifadhi / matumizi / RELEASE).',
          'Weka mmiliki wazi anayewajibika kwa akaunti.',
        ],
      },
      {
        heading: 'Matatizo ya kawaida',
        quote: 'Vizui vingi ni **salio**, **sakafu ya zabuni**, **ngazi** au **ukaguzi**.',
        paragraphs: [
          'Huwezi kuwasilisha? Thibitisha salio ≥ jumla iliyopangwa, bajeti ya kila siku ≥ **€5**, zabuni ≥ sakafu (**CPM** **€1.50** au **CPC** **€0.10**) na lengo linaloruhusiwa na **ngazi**.',
          'Kampeni iko katika ukaguzi au imezuiwa? Amana **haiongezi kasi** ya idhini. Subiri uamuzi wa wafanyakazi na rekebisha kile kesi inasema.',
          'Uhamisho **HA-…** bila salio bado? Unaweza kuchukua hadi **siku 3**. Usifungue hifadhi kadhaa ukitegemea pesa ambazo bado hazijawekwa.',
        ],
        items: [
          'Hesabu tena ya kila siku × siku dhidi ya salio.',
          'Thibitisha ngazi kabla ya malengo **MESSAGES** / **LEADS** / **VIDEO_VIEWS**.',
          'Kagua marudio kati ya **1** na **10**.',
          'Soma ujumbe kamili wa hitilafu — kawaida hutaja sheria.',
        ],
        alerts: [
          'Uwasilishaji ukishindwa kwa salio fupi, **weka amana** ya tofauti; usidhoofishe ubora wa ubunifu tu ili “kupita”.',
        ],
      }
    ]),
  },
};

