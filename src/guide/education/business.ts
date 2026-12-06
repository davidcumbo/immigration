/**
 * HIMMIH Business product education — plans, jobs, Talents, Conexões, Advocacia, Panfilo.ai.
 */

import type {
  ProductEducationGuide,
  ProductEducationLang,
  ProductEducationSection,
} from '../reading/types';

export const BUSINESS_EDUCATION_UPDATED = '2026-12-06';

export const BUSINESS_EDUCATION_SECTION_IDS = [
  'start',
  'organization',
  'verification',
  'plan',
  'members',
  'jobs',
  'talents',
  'conexoes',
  'advocacia',
  'panfilo',
  'payments',
  'rules',
] as const;

function build(copy: Omit<ProductEducationSection, 'id'>[]): ProductEducationSection[] {
  return BUSINESS_EDUCATION_SECTION_IDS.map((id, index) => ({ id, ...copy[index] }));
}

export const BUSINESS_EDUCATION: Record<ProductEducationLang, ProductEducationGuide> = {
  pt: {
    title: 'Formação HIMMIH Business',
    heroTitle: 'Formação para organizações no HIMMIH Business.',
    seoDescription: 'Guia prático do HIMMIH Business: organização, verificação, planos Passaport Trip e VISA, membros, vagas, Talents, Conexões, Advocacia, Panfilo.ai e pagamentos HB.',
    intro: 'Este guia explica, passo a passo, como uma **organização** usa o **HIMMIH Business**: criar a conta, **verificar**, escolher um **plano**, convidar a **equipa**, publicar **vagas**, descobrir **Talents**, usar **Conexões**, trabalhar na **Advocacia** e falar com o **Panfilo.ai**. Números e regras são os da plataforma — não inventamos preços.',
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
        quote: 'Primeiro a **organização**; depois a **verificação** e o **plano**; só então **vagas** e **Talents**.',
        paragraphs: [
          'O **HIMMIH Business** (business.immitrip.com) é a superfície para organizações: a mesma identidade do **HIMMIH TRIP**, com papéis, planos e produtos próprios.',
          'Não precisas de dominar tudo no primeiro dia. Trata cada tema deste guia como uma aula curta — completa uma, pratica, e passa à seguinte.',
          'Sem **organização**, o guia de primeira visita aponta para criar uma. Com organização, o mapa é: **verificar**, activar um **plano**, convidar **membros** e só então abrir **vagas**.',
          'Os produtos (**Jobs**, **Talents**, **Conexões**, **Advocacia**, **Panfilo.ai**) só abrem de forma útil quando a organização está **verificada** e o **plano** permite — as páginas avisam quando algo ainda está fechado.',
        ],
        items: [
          'Cria a **organização** com o nome legal correcto.',
          'Pede a **verificação** com documentos verdadeiros.',
          'Escolhe **Passaport**, **Trip** ou **VISA** (ou o **mês grátis** se ainda estiver disponível).',
          'Convida a **equipa** com papéis claros.',
          'Guarda este guia e volta a ele quando mudares de fase.',
        ],
      },
      {
        heading: 'A tua organização',
        quote: 'A **organização** é a unidade de trabalho: membros, planos e produtos vivem nela.',
        paragraphs: [
          'Uma **organização** no **HIMMIH Business** tem nome, dados de contacto e um dono. É a casa onde convidas a equipa e publicas **vagas**.',
          'O **dono** e os papéis com permissão de faturação gerem o **plano**. Quem só lê **Talents** ou **Jobs** não precisa de pagar — mas as acções pagas (convidar, abrir vaga, **Panfilo.ai**) exigem plano activo.',
          'Mantém o nome alinhado com o registo legal: a **verificação** e as transferências **HB-…** usam esse nome. Mudanças cosméticas depois de verificada podem atrasar decisões de staff.',
        ],
        items: [
          'Confirma o nome legal antes de pedir **verificação**.',
          'Define quem tem `billing.manage` (dono, administrador ou gestor de faturação).',
          'Usa a página **Organização** para dados estáveis; evita alterar o essencial a meio de um pagamento.',
          'Lembra-te: o plano é da **organização**, não de uma pessoa isolada.',
        ],
      },
      {
        heading: 'Verificação',
        quote: '**Verificação** abre o caminho: **mês grátis** (quando aplicável), **plano**, **vagas** e **Panfilo.ai**.',
        paragraphs: [
          'A **verificação** confirma que a organização é real. Envia o nome legal e o que a plataforma pede; um administrador de Business analisa o pedido.',
          'Enquanto o pedido estiver pendente, trata a conta como limitada: não forces atalhos. Quando for aprovada, a organização pode usar o que o **plano** abrir.',
          'Organizações **verificadas** pela primeira vez com planos ligados podem receber o **mês grátis** (lugares do **Passaport**, **30 dias**), **uma vez por organização**. Quem já estava verificado antes do interruptor recebe-o no momento em que os planos abrem.',
        ],
        items: [
          'Usa o **nome legal**, como no registo.',
          'Envia documentos claros; pedidos incompletos atrasam a decisão.',
          'Depois de aprovada, activa ou confirma o **plano** antes de abrir **vagas**.',
        ],
        alerts: [
          'Nunca inventes documentos nem nomes. Pedidos fraudulentos podem ser **recusados** e a conta pode ficar sob **revisão**.',
        ],
      },
      {
        heading: 'Planos Passaport, Trip e VISA',
        quote: 'Os três planos partilham as mesmas capacidades; mudam a **duração** e o **preço em USD**.',
        paragraphs: [
          'Os **planos da organização** (**Passaport**, **Trip**, **VISA**) são a **assinatura** do **HIMMIH Business**. Não são pacotes de créditos do **Panfilo.ai** (**Starter** / **Growth** / **Scale**) e não são a secção **Passaporte** da **Advocacia**.',
          'Os planos estão em **dólares americanos (USD)** e vendem-se só em business.immitrip.com: **Passaport** **$29** / **1 mês**, **Trip** **$149** / **6 meses**, **VISA** **$249** / **12 meses**.',
          'Todos incluem até **10 membros** (dono e convites pendentes contam) e até **10 vagas abertas**, mais **Talents** e **Panfilo.ai** para business, quando esses produtos estiverem ligados. As **funcionalidades são as mesmas** nos três — muda sobretudo quanto tempo e o custo mensal efectivo.',
          'O **mês grátis** (predefinição: lugares do **Passaport**, **30 dias**) acontece **uma vez por organização** quando a **verificação** ocorre com planos ligados — ou, se já estavas verificado, quando o interruptor de planos liga pela primeira vez.',
          'Quando o plano acaba, **nada é apagado**: a tarefa diária **pausa** as **vagas abertas**. Membros, candidaturas e o pipeline ficam. Renova a tempo se quiseres voltar a abrir.',
        ],
        examples: [
          '**Trip** **$149** em **6 meses** ≈ **$24,83**/mês — menos que **Passaport** a **$29**/mês se fores ficar meio ano.',
          '**VISA** **$249** em **12 meses** ≈ **$20,75**/mês — o menor custo mensal efectivo entre os três.',
          'Com **mês grátis** (**30 dias**, lugares **Passaport**): usas o produto sem pagar esse mês; depois escolhes **Passaport**, **Trip** ou **VISA** se quiseres continuar.',
        ],
                tables: [
          {
            caption: 'Planos da organização',
            head: ['Plano', 'Preço (USD)', 'Duração', '≈ / mês'],
            rows: [
              ['**Passaport**', '**$29**', '**1 mês**', '**$29**'],
              ['**Trip**', '**$149**', '**6 meses**', '≈ **$24,83**'],
              ['**VISA**', '**$249**', '**12 meses**', '≈ **$20,75**'],
            ],
          },
          {
            caption: 'Não confundir estes nomes',
            head: ['Nome', 'O que é', 'Onde aparece'],
            rows: [
              ['**Passaport**', 'Plano / assinatura da **organização**', 'Página **Plano** do Business'],
              ['**Starter** / **Growth** / **Scale**', 'Pacotes de **créditos** do **Panfilo.ai**', 'Compra de créditos (depois da mesada)'],
              ['**Passaporte**', 'Aba da área **Advocacia** (pode ser placeholder)', 'Secção **Advocacia**'],
            ],
          },
        ],
        items: [
          'Compara duração e custo mensal efectivo, não só o preço de etiqueta.',
          'Confirma se o **mês grátis** ainda está disponível na tua organização.',
          'Quem paga precisa de permissão **billing.manage**.',
          'Um pagamento guarda o preço do momento; uma alteração futura de catálogo não muda o que já pagaste.',
        ],
        alerts: [
          '**Passaport** ≠ **Starter**. **Passaport** / **Trip** / **VISA** = plano da organização. **Starter** / **Growth** / **Scale** = pacotes de créditos do **Panfilo.ai** (só depois da mesada). **Passaporte** na Advocacia = secção da área jurídica, não um plano.',
        ],
      },
      {
        heading: 'Membros e papéis',
        quote: 'Convida só quem precisa; cada papel vê e faz coisas diferentes.',
        paragraphs: [
          'Os **membros** entram por convite com e-mail e papel. O tecto do plano é **10** (incluindo dono e convites pendentes).',
          'Papéis separam leitura, contratação, faturação e **Panfilo.ai**. Um membro sem `panfilo.use` não gasta a mesada da organização; sem `billing.manage` não compra planos nem créditos.',
          'O convite **não revela** se o e-mail já tem conta: a plataforma cria sempre o pedido e só o destinatário resolve o acesso.',
        ],
        items: [
          'Escolhe o papel certo antes de enviar o convite.',
          'Revê a lista quando alguém sai — não deixes papéis de faturação órfãos.',
          'Não partilhes sessões; cada pessoa entra com a própria conta do **HIMMIH TRIP**.',
          'Lembra o tecto de **10** antes de convidar em massa.',
        ],
      },
      {
        heading: 'Vagas e candidaturas',
        quote: '**DRAFT** → **OPEN**; candidaturas só em immitrip.com via **talent_apply**.',
        paragraphs: [
          'Uma **vaga** nasce em **DRAFT**. Só passa a **OPEN** quando o **plano** permite (até **10** abertas). Pausar ou fechar não exige plano.',
          'As candidaturas acontecem **só na plataforma**: o membro usa **talent_apply** em immitrip.com. **Não há URLs de candidatura externas** — isso evita burlar o fluxo e protege candidatos e organizações.',
          'O pipeline interno segue as etapas **APPLIED** → **SCREENING** → **INTERVIEW** → **OFFER** → **HIRED** ou **REJECTED**. Notas e decisões ficam no caso da candidatura.',
          'Quando o **plano** termina, as vagas **OPEN** são **pausadas** automaticamente; o histórico permanece para quando renovares.',
        ],
        examples: [
          'Escreves o título e a descrição, guardas em **DRAFT**, revês requisitos e só então publicas para **OPEN** — candidatos em immitrip.com avançam **APPLIED** → **SCREENING**.',
        ],
        items: [
          'Escreve títulos e requisitos honestos.',
          'Publica só quando estiver pronto (não deixes **OPEN** incompleto).',
          'Avança etapas com base em conversas reais, não em atalhos.',
          'Nunca peças candidatura por link externo.',
          'Se o plano acabar, trata a **pausa** como sinal para renovar — não como perda de dados.',
        ],
        alerts: [
          '**Proibido** publicar links de candidatura fora do **HIMMIH TRIP**. A única porta é **talent_apply** na plataforma.',
        ],
      },
      {
        heading: 'Talents — descobrir perfis',
        quote: 'Só **Perfis Profissionais** descobertos; **nunca** perfis privados.',
        paragraphs: [
          '**Talents** deixa a organização procurar pessoas por competência, idioma ou país — mas só quem optou por um **Perfil Profissional** descobrável.',
          'Perfis privados e dados sensíveis de viagem **não** entram nesta descoberta. O que vês é o que a pessoa escolheu mostrar para trabalho.',
          'Usa **Talents** para encontrar candidatos e convidar a candidatar-se às tuas **vagas** na plataforma — não para exportar listas nem contactar fora das regras.',
        ],
        items: [
          'Filtra por competências e línguas reais do anúncio.',
          'Respeita o que o perfil mostra; não peças dados fora do fluxo.',
          'Liga a descoberta a **vagas OPEN** claras.',
        ],
        alerts: [
          '**Nunca** trates dados de **Talents** como lista de marketing. Só perfis **descobertos** e só para contratação na plataforma.',
        ],
      },
      {
        heading: 'Conexões — convites e contratados',
        quote: 'Um sítio só para o **Painel de Viagem** e para quem passou a **Contratado** — empregadores e agências incluídos.',
        paragraphs: [
          '**Conexões** é a secção do **HIMMIH Business** onde convidas alguém a partilhar o **Painel de Viagem** e acompanhas talentos que a organização marcou como **Contratado** em **Empregos**.',
          'Não fica dentro da **Advocacia**: um empregador ou uma agência de viagem usa a mesma funcionalidade sem ser escritório de advocacia. O acesso ao painel fica **pendente** até a pessoa ceder; depois a organização vê o painel completo que ela partilha.',
          'Na aba de **contratados** abres a candidatura ou envias o convite de partilha sem sair de **Conexões**. Ligações antigas sob **Casos** da Advocacia ou **/relocation** redireccionam para aqui.',
          'O convite e o espelho do painel respeitam a privacidade da pessoa: nada do plano dela é partilhado até aceitar, e pode revogar quando quiser.',
        ],
        items: [
          'Abre **Conexões** para convidar o Painel de Viagem — não a Advocacia.',
          'Marca **Contratado** em Empregos e acompanha a pessoa na aba de contratados.',
          'Espera a pessoa ceder o acesso antes de tratar o painel como partilhado.',
          'Usa a mesma secção se fores empregador, agência ou escritório.',
        ],
        alerts: [
          '**Conexões** ≠ **Advocacia**. Ferramentas legais ficam na Advocacia; convites e contratados ficam em Conexões.',
        ],
      },
      {
        heading: 'Advocacia: Panfilo, Sala do Caso e ferramentas legais',
        quote: 'O núcleo útil hoje: **Panfilo.ai**, **Sala do Caso**, **Passaporte** e formulários. Convites vivem em **Conexões**.',
        paragraphs: [
          'A área **Advocacia** no **HIMMIH Business** reúne as **ferramentas legais** do escritório: chat **Panfilo.ai**, **Sala do Caso** (aprovações humanas), **Passaporte**, **Formulários** e **Clientes**.',
          'A **Sala do Caso** é onde confirmas ou rejeitas acções que o assistente preparou — nada de decisões invisíveis só no chat. Convites ao **Painel de Viagem** e acompanhamento de **contratados** estão em **Conexões**, fora desta área.',
          'As secções **Passaporte**, **Formulários** e **Clientes** são **abas da Advocacia** (podem ainda ser **espaços reservados**). **Passaporte** aqui **não** é o plano **Passaport** da organização nem o pacote **Starter** de créditos.',
          'Documentos gerados pelo assistente são **rascunhos para revisão humana**. Um advogado da organização confirma antes de qualquer envio ao cliente ou autoridade.',
        ],
        items: [
          'Usa a **Sala do Caso** para aprovar o que o **Panfilo.ai** preparou.',
          'Trata **Passaporte** / **Formulários** / **Clientes** como ferramentas legais — se forem placeholder, trata-os como tal.',
          'Para convidar o Painel de Viagem, vai a **Conexões**.',
          'Nunca digas ao cliente que um rascunho do assistente já é um acto oficial.',
        ],
        alerts: [
          '**Passaporte** (Advocacia) ≠ **Passaport** (plano). Se a aba for placeholder, não inventes funcionalidade: segue o texto da página e a **Sala do Caso**.',
        ],
      },
      {
        heading: 'Panfilo.ai para business',
        quote: 'Mesada **partilhada pela organização**; mudanças só com cartão **Confirmar**.',
        paragraphs: [
          'O **Panfilo.ai** no Business gasta a **mesada da organização** (limites de sessão e semana do plano de IA ligado ao teu plano Business **Passaport** / **Trip** / **VISA**), partilhada pela equipa com permissão `panfilo.use`. Quando a mesada acaba, entram os **créditos** comprados.',
          '**Starter**, **Growth** e **Scale** **não** são planos da organização. São **pacotes de créditos** (USD) para continuar a usar o **Panfilo.ai** depois da mesada: **Starter** **2500** / **$5**, **Growth** **10000** / **$18**, **Scale** **30000** / **$49**. Compra com faturação (`billing.manage`) numa organização **verificada** que já tem um **plano** activo.',
          'O assistente **lê** o contexto permitido e propõe alterações em **cartões Confirmar** (rascunho de vaga, produto da loja, campanha Ads ligada). Sem confirmação, **não publica** nem cobra anúncios.',
          '**Nunca classifica nem decide sobre pessoas**. Os números de **audiência** só mostram grupos de **≥ 20**, arredondados **para baixo a dezenas** — nunca listas individuais nem `journey_profiles`.',
        ],
        examples: [
          'Com mesada esgotada, compras **Growth** (**10000** créditos por **$18**) e a equipa continua a conversar na mesma carteira da organização — o plano continua a ser **Passaport**, **Trip** ou **VISA**, não “Growth”.',
          'O assistente propõe um **DRAFT** de vaga: só depois de tocares **Confirmar** é que o rascunho fica guardado para a equipa rever.',
        ],
                tables: [
          {
            caption: 'Pacotes de créditos Panfilo.ai (não são planos)',
            head: ['Pacote', 'Créditos', 'Preço (USD)'],
            rows: [
              ['**Starter**', '**2500**', '**$5**'],
              ['**Growth**', '**10000**', '**$18**'],
              ['**Scale**', '**30000**', '**$49**'],
            ],
          },
        ],
        items: [
          'Explica o pedido com factos da organização, sem dados sensíveis de clientes.',
          'Confirma sempre o cartão antes de assumir que algo foi criado.',
          'Compra créditos só quando a mesada semanal/sessão já não chega.',
          'Usa insights de audiência como totais redondos, nunca como lista de nomes.',
        ],
        alerts: [
          'O **Panfilo.ai** **não rankeia pessoas**. Se precisares de decidir sobre um candidato, usa o pipeline de **vagas** e julgamento humano.',
          'Não confundas **Starter** com **Passaport**: um é saldo de conversa; o outro é a assinatura que abre Business.',
        ],
      },
      {
        heading: 'Pagamentos do plano',
        quote: 'Transferência com referência **HB-…** ou cartão **HandyPay** com purpose **business_plan**.',
        paragraphs: [
          'Para pagar por **transferência bancária**, pedes o plano e recebes uma referência no padrão **HB-…** (código, nome completo e momento). Pagas com essa referência e envias o comprovativo no suporte em immitrip.com; um administrador de Business aprova e o tempo é somado ao que já tinhas.',
          'Para pagar com **cartão**, o fluxo usa **HandyPay** com purpose **business_plan** (quando o interruptor de cartão estiver aberto para esse purpose). O preço vem da base de dados — o browser não inventa o valor.',
          'Só um pedido de transferência espera de cada vez; pedidos sem resposta caducam. Reembolsos totais ou disputas de cartão podem retirar tempo; nada disto apaga membros nem candidaturas.',
        ],
        examples: [
          'Escolhes **Trip** (**$149** / **6 meses**) → pedes transferência → referência **HB-…** → pagas e envias comprovativo → staff aprova → `paid_until` / `active_until` avançam **6 meses**.',
          'Com cartão: checkout **HandyPay** (**business_plan**) → regressas a `/plan` → confirmação e webhook registam o pagamento **uma vez**.',
        ],
                tables: [
          {
            caption: 'Como pagar o plano',
            head: ['Método', 'Como', 'Quando fica activo'],
            rows: [
              ['**Transferência**', 'Referência **HB-…** + comprovativo no suporte', 'Depois da **aprovação** de staff'],
              ['**Cartão**', '**HandyPay** com purpose **business_plan**', 'Após confirmação / webhook (**uma vez**)'],
            ],
          },
        ],
        items: [
          'Copia a referência **HB-…** exactamente na transferência.',
          'Mantém o comprovativo até a aprovação aparecer na organização.',
          'Confirma que tens **billing.manage** antes de iniciar.',
          'Se o plano acabar, renova — as **vagas** pausadas voltam a poder abrir com plano activo.',
        ],
      },
      {
        heading: 'Regras que não podes ignorar',
        quote: 'Plataforma fechada: **sem** candidaturas externas, **sem** apagar histórico no fim do plano, **sem** ranking de pessoas pelo assistente.',
        paragraphs: [
          'O **HIMMIH Business** existe para organizações trabalharem **dentro** da plataforma: **vagas** e candidaturas em immitrip.com, pagamentos com regras claras, e assistente com confirmação humana.',
          'Trata dados de candidatos e clientes com o mínimo necessário. **Talents** só mostra perfis descobertos; audiência só totais grandes e redondos.',
          'Quando um produto ainda é placeholder (**Passaporte** / **Formulários** / **Clientes** em alguns estados), não inventes capacidade — comunica honestamente à equipa e aos clientes.',
        ],
        items: [
          'Respeita o tecto de **10 membros** e **10 vagas OPEN**.',
          'Usa só **talent_apply** para candidaturas.',
          'Confirma cartões do **Panfilo.ai** antes de agir.',
          'Renova o **plano** a tempo se precisares de vagas abertas.',
        ],
        alerts: [
          '**Fraude** em verificação ou comprovativos pode fechar o acesso e levar a revisão de staff.',
          '**Nunca** publiques dados privados de candidatos fora do fluxo da plataforma.',
        ],
      }
    ]),
  },
  en: {
    title: 'HIMMIH Business training',
    heroTitle: 'Training for organizations on HIMMIH Business.',
    seoDescription: 'Practical HIMMIH Business guide: organization, verification, Passaport Trip and VISA plans, members, jobs, Talents, Connections, Advocacia, Panfilo.ai and HB payments.',
    intro: 'This guide explains, step by step, how an **organization** uses **HIMMIH Business**: create the account, **verify**, choose a **plan**, invite the **team**, publish **jobs**, discover **Talents**, use **Connections**, work in **Advocacia** and talk to **Panfilo.ai**. Numbers and rules are the platform’s — we do not invent prices.',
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
        quote: 'First the **organization**; then **verification** and the **plan**; only then **jobs** and **Talents**.',
        paragraphs: [
          '**HIMMIH Business** (business.immitrip.com) is the surface for organizations: the same identity as **HIMMIH TRIP**, with its own roles, plans and products.',
          'You do not need to master everything on day one. Treat each theme in this guide as a short lesson — finish one, practise, then move on.',
          'Without an **organization**, the first-visit guide points you to create one. With an organization, the map is: **verify**, activate a **plan**, invite **members**, and only then open **jobs**.',
          'Products (**Jobs**, **Talents**, **Connections**, **Advocacia**, **Panfilo.ai**) only become useful when the organization is **verified** and the **plan** allows them — pages say so when something is still closed.',
        ],
        items: [
          'Create the **organization** with the correct legal name.',
          'Request **verification** with truthful documents.',
          'Choose **Passaport**, **Trip** or **VISA** (or the **free month** if still available).',
          'Invite the **team** with clear roles.',
          'Keep this guide and return when you change phase.',
        ],
      },
      {
        heading: 'Your organization',
        quote: 'The **organization** is the work unit: members, plans and products live in it.',
        paragraphs: [
          'An **organization** on **HIMMIH Business** has a name, contact details and an owner. It is the home where you invite the team and publish **jobs**.',
          'The **owner** and roles with billing permission manage the **plan**. Someone who only reads **Talents** or **Jobs** does not need to pay — but paid actions (invite, open a job, **Panfilo.ai**) need an active plan.',
          'Keep the name aligned with the legal registration: **verification** and **HB-…** transfers use that name. Cosmetic changes after verification can delay staff decisions.',
        ],
        items: [
          'Confirm the legal name before requesting **verification**.',
          'Decide who has `billing.manage` (owner, administrator or billing manager).',
          'Use the **Organization** page for stable data; avoid changing essentials mid-payment.',
          'Remember: the plan belongs to the **organization**, not to one isolated person.',
        ],
      },
      {
        heading: 'Verification',
        quote: '**Verification** opens the path: **free month** (when applicable), **plan**, **jobs** and **Panfilo.ai**.',
        paragraphs: [
          '**Verification** confirms the organization is real. Send the legal name and what the platform asks for; a Business administrator reviews the request.',
          'While the request is pending, treat the account as limited: do not force shortcuts. When approved, the organization can use what the **plan** opens.',
          'Organizations **verified** for the first time with plans switched on may receive the **free month** (**Passaport** places, **30 days**), **once per organization**. Those already verified before the switch receive it when plans first turn on.',
        ],
        items: [
          'Use the **legal name**, as on the registration.',
          'Send clear documents; incomplete requests slow the decision.',
          'After approval, activate or confirm the **plan** before opening **jobs**.',
        ],
        alerts: [
          'Never invent documents or names. Fraudulent requests can be **refused** and the account may go under **review**.',
        ],
      },
      {
        heading: 'Passaport, Trip and VISA plans',
        quote: 'All three plans share the same capabilities; they change **duration** and **USD price**.',
        paragraphs: [
          'The **organization plans** (**Passaport**, **Trip**, **VISA**) are the **HIMMIH Business subscription**. They are not **Panfilo.ai** credit packs (**Starter** / **Growth** / **Scale**) and not the **Passaporte** tab inside **Advocacia**.',
          'Plans are in **US dollars (USD)** and sold only on business.immitrip.com: **Passaport** **$29** / **1 month**, **Trip** **$149** / **6 months**, **VISA** **$249** / **12 months**.',
          'All include up to **10 members** (owner and pending invites count) and up to **10 open jobs**, plus **Talents** and **Panfilo.ai** for business when those products are on. **Features are the same** across the three — mainly duration and effective monthly cost change.',
          'The **free month** (default: **Passaport** places, **30 days**) happens **once per organization** when **verification** occurs with plans on — or, if you were already verified, when the plans switch first turns on.',
          'When a plan ends, **nothing is deleted**: the daily task **pauses** **open jobs**. Members, applications and the pipeline stay. Renew in time if you want to open again.',
        ],
        examples: [
          '**Trip** **$149** over **6 months** ≈ **$24.83**/month — less than **Passaport** at **$29**/month if you will stay half a year.',
          '**VISA** **$249** over **12 months** ≈ **$20.75**/month — the lowest effective monthly cost of the three.',
          'With the **free month** (**30 days**, **Passaport** places): you use the product without paying that month; then choose **Passaport**, **Trip** or **VISA** to continue.',
        ],
                tables: [
          {
            caption: 'Organization plans',
            head: ['Plan', 'Price (USD)', 'Duration', '≈ / month'],
            rows: [
              ['**Passaport**', '**$29**', '**1 month**', '**$29**'],
              ['**Trip**', '**$149**', '**6 months**', '≈ **$24.83**'],
              ['**VISA**', '**$249**', '**12 months**', '≈ **$20.75**'],
            ],
          },
          {
            caption: 'Do not mix these names',
            head: ['Name', 'What it is', 'Where it appears'],
            rows: [
              ['**Passaport**', 'Organization **plan** / subscription', 'Business **Plan** page'],
              ['**Starter** / **Growth** / **Scale**', '**Panfilo.ai** **credit** packs', 'Credit purchase (after the allowance)'],
              ['**Passaporte**', '**Advocacia** tab (may be a placeholder)', '**Advocacia** section'],
            ],
          },
        ],
        items: [
          'Compare duration and effective monthly cost, not only the sticker price.',
          'Check whether the **free month** is still available for your organization.',
          'Whoever pays needs **billing.manage**.',
          'A payment keeps the price of that moment; a later catalogue change does not alter what you already paid.',
        ],
        alerts: [
          '**Passaport** ≠ **Starter**. **Passaport** / **Trip** / **VISA** = organization plan. **Starter** / **Growth** / **Scale** = **Panfilo.ai** credit packs (only after the allowance). **Passaporte** in Advocacia = a legal-area tab, not a plan.',
        ],
      },
      {
        heading: 'Members and roles',
        quote: 'Invite only who needs access; each role sees and does different things.',
        paragraphs: [
          '**Members** join by invite with e-mail and role. The plan ceiling is **10** (including owner and pending invites).',
          'Roles separate reading, hiring, billing and **Panfilo.ai**. A member without `panfilo.use` does not spend the organization allowance; without `billing.manage` they cannot buy plans or credits.',
          'An invite **does not reveal** whether the e-mail already has an account: the platform always creates the request and only the recipient resolves access.',
        ],
        items: [
          'Choose the right role before sending the invite.',
          'Review the list when someone leaves — do not leave orphan billing roles.',
          'Do not share sessions; each person signs in with their own **HIMMIH TRIP** account.',
          'Remember the **10** ceiling before mass invites.',
        ],
      },
      {
        heading: 'Jobs and applications',
        quote: '**DRAFT** → **OPEN**; applications only on immitrip.com via **talent_apply**.',
        paragraphs: [
          'A **job** starts as **DRAFT**. It becomes **OPEN** only when the **plan** allows (up to **10** open). Pausing or closing never needs a plan.',
          'Applications happen **only on the platform**: the member uses **talent_apply** on immitrip.com. **There are no external apply URLs** — that keeps the flow honest and protects candidates and organizations.',
          'The internal pipeline follows **APPLIED** → **SCREENING** → **INTERVIEW** → **OFFER** → **HIRED** or **REJECTED**. Notes and decisions stay on the application.',
          'When the **plan** ends, **OPEN** jobs are **paused** automatically; history remains for when you renew.',
        ],
        examples: [
          'You write the title and description, save as **DRAFT**, review requirements, then publish to **OPEN** — candidates on immitrip.com move **APPLIED** → **SCREENING**.',
        ],
        items: [
          'Write honest titles and requirements.',
          'Publish only when ready (do not leave an incomplete **OPEN**).',
          'Advance stages from real conversations, not shortcuts.',
          'Never ask for applications through an external link.',
          'If the plan ends, treat the **pause** as a signal to renew — not as data loss.',
        ],
        alerts: [
          '**Forbidden** to publish apply links outside **HIMMIH TRIP**. The only door is **talent_apply** on the platform.',
        ],
      },
      {
        heading: 'Talents — discovering profiles',
        quote: 'Only discoverable **Professional Profiles**; **never** private profiles.',
        paragraphs: [
          '**Talents** lets the organization search people by skill, language or country — but only those who opted into a discoverable **Professional Profile**.',
          'Private profiles and sensitive travel data **do not** enter this discovery. What you see is what the person chose to show for work.',
          'Use **Talents** to find candidates and invite them to apply to your **jobs** on the platform — not to export lists or contact outside the rules.',
        ],
        items: [
          'Filter by real skills and languages from the posting.',
          'Respect what the profile shows; do not ask for data outside the flow.',
          'Connect discovery to clear **OPEN** jobs.',
        ],
        alerts: [
          '**Never** treat **Talents** data as a marketing list. Only **discoverable** profiles and only for hiring on the platform.',
        ],
      },
      {
        heading: 'Connections — invites and hired people',
        quote: 'One place for the **travel dashboard** and people marked **Hired** — employers and agencies included.',
        paragraphs: [
          '**Connections** is the **HIMMIH Business** section where you invite someone to share the **Painel de Viagem** and follow talent the organization marked **Hired** in **Jobs**.',
          'It does **not** live inside **Advocacia**: an employer or travel agency uses the same flow without being a law firm. Access stays **pending** until they grant it; then the organization sees the full dashboard they share.',
          'On the **hired** tab you open the application or send the share invite without leaving **Connections**. Old **Casos** / **/relocation** links redirect here.',
          'The invite and dashboard mirror respect the person’s privacy: nothing from their plan is shared until they accept, and they can revoke anytime.',
        ],
        items: [
          'Open **Connections** to invite the travel dashboard — not Advocacia.',
          'Mark **Hired** in Jobs and follow the person on the hired tab.',
          'Wait until they grant access before treating the dashboard as shared.',
          'Use the same section whether you are an employer, agency or firm.',
        ],
        alerts: [
          '**Connections** ≠ **Advocacia**. Legal tools stay in Advocacia; invites and hired follow-up live in Connections.',
        ],
      },
      {
        heading: 'Advocacia: Panfilo, case desk and legal tools',
        quote: 'What works today: **Panfilo.ai**, **Sala do Caso**, **Passaporte** and forms. Invites live in **Connections**.',
        paragraphs: [
          'The **Advocacia** area on **HIMMIH Business** gathers the firm’s **legal tools**: **Panfilo.ai** chat, **Sala do Caso** (human approvals), **Passaporte**, **Formulários** and **Clientes**.',
          '**Sala do Caso** is where you confirm or reject actions the assistant prepared — no invisible decisions only in chat. Travel-dashboard invites and **hired** follow-up live in **Connections**, outside this area.',
          '**Passaporte**, **Formulários** and **Clientes** are **Advocacia tabs** (they may still be **placeholders**). **Passaporte** here is **not** the **Passaport** organization plan and **not** the **Starter** credit pack.',
          'Documents the assistant produces are **drafts for human review**. A lawyer in the organization confirms before any send to a client or authority.',
        ],
        items: [
          'Use **Sala do Caso** to approve what **Panfilo.ai** prepared.',
          'Treat **Passaporte** / **Formulários** / **Clientes** as legal tools — if they are placeholders, treat them as such.',
          'To invite the travel dashboard, go to **Connections**.',
          'Never tell a client that an assistant draft is already an official act.',
        ],
        alerts: [
          '**Passaporte** (Advocacia) ≠ **Passaport** (plan). If the tab is a placeholder, do not invent features: follow the page text and **Sala do Caso**.',
        ],
      },
      {
        heading: 'Panfilo.ai for business',
        quote: 'Allowance **shared by the organization**; changes only with a **Confirm** card.',
        paragraphs: [
          '**Panfilo.ai** on Business spends the **organization allowance** (session and weekly limits from the AI plan tied to your Business plan **Passaport** / **Trip** / **VISA**), shared by the team with `panfilo.use`. When the allowance ends, purchased **credits** pay.',
          '**Starter**, **Growth** and **Scale** are **not** organization plans. They are **credit packs** (USD) to keep using **Panfilo.ai** after the allowance: **Starter** **2500** / **$5**, **Growth** **10000** / **$18**, **Scale** **30000** / **$49**. Buy with billing (`billing.manage`) in a **verified** organization that already has an active **plan**.',
          'The assistant **reads** allowed context and proposes changes on **Confirm** cards (job draft, shop product, linked Ads campaign). Without confirmation it **does not publish** or charge ads.',
          'It **never ranks or decides about people**. **Audience** figures only show groups of **≥ 20**, rounded **down to tens** — never individual lists or `journey_profiles`.',
        ],
        examples: [
          'With the allowance exhausted, you buy **Growth** (**10000** credits for **$18**) and the team keeps chatting on the same organization wallet — the plan remains **Passaport**, **Trip** or **VISA**, not “Growth”.',
          'The assistant proposes a job **DRAFT**: only after you tap **Confirm** is the draft saved for the team to review.',
        ],
                tables: [
          {
            caption: 'Panfilo.ai credit packs (not plans)',
            head: ['Pack', 'Credits', 'Price (USD)'],
            rows: [
              ['**Starter**', '**2500**', '**$5**'],
              ['**Growth**', '**10000**', '**$18**'],
              ['**Scale**', '**30000**', '**$49**'],
            ],
          },
        ],
        items: [
          'Explain the request with organization facts, without sensitive client data.',
          'Always confirm the card before assuming something was created.',
          'Buy credits only when the weekly/session allowance is no longer enough.',
          'Use audience insights as rounded totals, never as a list of names.',
        ],
        alerts: [
          '**Panfilo.ai** **does not rank people**. If you must decide on a candidate, use the **jobs** pipeline and human judgment.',
          'Do not confuse **Starter** with **Passaport**: one is conversation balance; the other is the subscription that opens Business.',
        ],
      },
      {
        heading: 'Plan payments',
        quote: 'Bank transfer with **HB-…** reference or **HandyPay** card with purpose **business_plan**.',
        paragraphs: [
          'To pay by **bank transfer**, you request the plan and receive a reference in the **HB-…** pattern (code, full name and moment). Pay with that reference and send proof in support on immitrip.com; a Business administrator approves and time is added to what you already had.',
          'To pay by **card**, the flow uses **HandyPay** with purpose **business_plan** (when the card switch is open for that purpose). The price comes from the database — the browser does not invent the amount.',
          'Only one transfer request waits at a time; unanswered requests expire. Full card refunds or disputes may remove time; none of this deletes members or applications.',
        ],
        examples: [
          'You choose **Trip** (**$149** / **6 months**) → request transfer → **HB-…** reference → pay and send proof → staff approves → `paid_until` / `active_until` advance **6 months**.',
          'With card: **HandyPay** checkout (**business_plan**) → return to `/plan` → confirmation and webhook record the payment **once**.',
        ],
                tables: [
          {
            caption: 'How to pay for the plan',
            head: ['Method', 'How', 'When it activates'],
            rows: [
              ['**Bank transfer**', '**HB-…** reference + proof in support', 'After staff **approval**'],
              ['**Card**', '**HandyPay** with purpose **business_plan**', 'After confirmation / webhook (**once**)'],
            ],
          },
        ],
        items: [
          'Copy the **HB-…** reference exactly on the transfer.',
          'Keep the proof until approval shows on the organization.',
          'Confirm you have **billing.manage** before starting.',
          'If the plan ends, renew — **paused** jobs can open again with an active plan.',
        ],
      },
      {
        heading: 'Rules you must not ignore',
        quote: 'Closed platform: **no** external applications, **no** wiping history when a plan ends, **no** ranking people via the assistant.',
        paragraphs: [
          '**HIMMIH Business** exists so organizations work **inside** the platform: **jobs** and applications on immitrip.com, payments with clear rules, and an assistant with human confirmation.',
          'Treat candidate and client data with the minimum needed. **Talents** only shows discoverable profiles; audience only large rounded totals.',
          'When a product is still a placeholder (**Passaporte** / **Formulários** / **Clientes** in some states), do not invent capability — communicate honestly with the team and clients.',
        ],
        items: [
          'Respect the ceiling of **10 members** and **10 OPEN jobs**.',
          'Use only **talent_apply** for applications.',
          'Confirm **Panfilo.ai** cards before acting.',
          'Renew the **plan** in time if you need open jobs.',
        ],
        alerts: [
          '**Fraud** in verification or proofs can close access and lead to staff review.',
          '**Never** publish private candidate data outside the platform flow.',
        ],
      }
    ]),
  },
  es: {
    title: 'Formación HIMMIH Business',
    heroTitle: 'Formación para organizaciones en HIMMIH Business.',
    seoDescription: 'Guía práctica de HIMMIH Business: organización, verificación, planes Passaport Trip y VISA, miembros, vacantes, Talents, Conexiones, Advocacia, Panfilo.ai y pagos HB.',
    intro: 'Esta guía explica, paso a paso, cómo una **organización** usa **HIMMIH Business**: crear la cuenta, **verificar**, elegir un **plan**, invitar al **equipo**, publicar **vacantes**, descubrir **Talents**, usar **Conexiones**, trabajar en **Advocacia** y hablar con **Panfilo.ai**. Los números y reglas son los de la plataforma — no inventamos precios.',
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
        quote: 'Primero la **organización**; después la **verificación** y el **plan**; solo entonces **vacantes** y **Talents**.',
        paragraphs: [
          '**HIMMIH Business** (business.immitrip.com) es la superficie para organizaciones: la misma identidad de **HIMMIH TRIP**, con roles, planes y productos propios.',
          'No necesitas dominarlo todo el primer día. Trata cada tema de esta guía como una clase corta — completa una, practica y pasa a la siguiente.',
          'Sin **organización**, la guía de primera visita apunta a crear una. Con organización, el mapa es: **verificar**, activar un **plan**, invitar **miembros** y solo entonces abrir **vacantes**.',
          'Los productos (**Jobs**, **Talents**, **Conexiones**, **Advocacia**, **Panfilo.ai**) solo son útiles cuando la organización está **verificada** y el **plan** lo permite — las páginas avisan cuando algo sigue cerrado.',
        ],
        items: [
          'Crea la **organización** con el nombre legal correcto.',
          'Pide la **verificación** con documentos verdaderos.',
          'Elige **Passaport**, **Trip** o **VISA** (o el **mes gratis** si aún está disponible).',
          'Invita al **equipo** con roles claros.',
          'Guarda esta guía y vuelve a ella cuando cambies de fase.',
        ],
      },
      {
        heading: 'Tu organización',
        quote: 'La **organización** es la unidad de trabajo: miembros, planes y productos viven en ella.',
        paragraphs: [
          'Una **organización** en **HIMMIH Business** tiene nombre, datos de contacto y un dueño. Es el hogar donde invitas al equipo y publicas **vacantes**.',
          'El **dueño** y los roles con permiso de facturación gestionan el **plan**. Quien solo lee **Talents** o **Jobs** no necesita pagar — pero las acciones de pago (invitar, abrir vacante, **Panfilo.ai**) exigen plan activo.',
          'Mantén el nombre alineado con el registro legal: la **verificación** y las transferencias **HB-…** usan ese nombre. Cambios cosméticos después de verificada pueden retrasar decisiones del personal.',
        ],
        items: [
          'Confirma el nombre legal antes de pedir **verificación**.',
          'Define quién tiene `billing.manage` (dueño, administrador o gestor de facturación).',
          'Usa la página **Organización** para datos estables; evita cambiar lo esencial a mitad de un pago.',
          'Recuerda: el plan es de la **organización**, no de una persona aislada.',
        ],
      },
      {
        heading: 'Verificación',
        quote: 'La **verificación** abre el camino: **mes gratis** (cuando aplica), **plan**, **vacantes** y **Panfilo.ai**.',
        paragraphs: [
          'La **verificación** confirma que la organización es real. Envía el nombre legal y lo que pide la plataforma; un administrador de Business revisa la solicitud.',
          'Mientras la solicitud esté pendiente, trata la cuenta como limitada: no fuerces atajos. Cuando se apruebe, la organización puede usar lo que el **plan** abre.',
          'Las organizaciones **verificadas** por primera vez con planes activos pueden recibir el **mes gratis** (plazas **Passaport**, **30 días**), **una vez por organización**. Quienes ya estaban verificados antes del interruptor lo reciben cuando los planes se encienden.',
        ],
        items: [
          'Usa el **nombre legal**, como en el registro.',
          'Envía documentos claros; las solicitudes incompletas retrasan la decisión.',
          'Tras la aprobación, activa o confirma el **plan** antes de abrir **vacantes**.',
        ],
        alerts: [
          'Nunca inventes documentos ni nombres. Las solicitudes fraudulentas pueden ser **rechazadas** y la cuenta puede quedar en **revisión**.',
        ],
      },
      {
        heading: 'Planes Passaport, Trip y VISA',
        quote: 'Los tres planes comparten las mismas capacidades; cambian la **duración** y el **precio en USD**.',
        paragraphs: [
          'Los **planes de la organización** (**Passaport**, **Trip**, **VISA**) son la **suscripción** de **HIMMIH Business**. No son paquetes de créditos de **Panfilo.ai** (**Starter** / **Growth** / **Scale**) ni la pestaña **Passaporte** de **Advocacia**.',
          'Los planes están en **dólares estadounidenses (USD)** y se venden solo en business.immitrip.com: **Passaport** **$29** / **1 mes**, **Trip** **$149** / **6 meses**, **VISA** **$249** / **12 meses**.',
          'Todos incluyen hasta **10 miembros** (el dueño y las invitaciones pendientes cuentan) y hasta **10 vacantes abiertas**, más **Talents** y **Panfilo.ai** para business cuando esos productos estén activos. Las **funcionalidades son las mismas** en los tres — cambia sobre todo la duración y el coste mensual efectivo.',
          'El **mes gratis** (predeterminado: plazas **Passaport**, **30 días**) ocurre **una vez por organización** cuando la **verificación** sucede con planes activos — o, si ya estabas verificado, cuando el interruptor de planes se enciende por primera vez.',
          'Cuando el plan termina, **nada se borra**: la tarea diaria **pausa** las **vacantes abiertas**. Miembros, candidaturas y el pipeline permanecen. Renueva a tiempo si quieres volver a abrir.',
        ],
        examples: [
          '**Trip** **$149** en **6 meses** ≈ **$24,83**/mes — menos que **Passaport** a **$29**/mes si te quedas medio año.',
          '**VISA** **$249** en **12 meses** ≈ **$20,75**/mes — el menor coste mensual efectivo de los tres.',
          'Con el **mes gratis** (**30 días**, plazas **Passaport**): usas el producto sin pagar ese mes; luego eliges **Passaport**, **Trip** o **VISA** si quieres continuar.',
        ],
                tables: [
          {
            caption: 'Planes de la organización',
            head: ['Plan', 'Precio (USD)', 'Duración', '≈ / mes'],
            rows: [
              ['**Passaport**', '**$29**', '**1 mes**', '**$29**'],
              ['**Trip**', '**$149**', '**6 meses**', '≈ **$24,83**'],
              ['**VISA**', '**$249**', '**12 meses**', '≈ **$20,75**'],
            ],
          },
          {
            caption: 'No confundas estos nombres',
            head: ['Nombre', 'Qué es', 'Dónde aparece'],
            rows: [
              ['**Passaport**', 'Plan / suscripción de la **organización**', 'Página **Plan** de Business'],
              ['**Starter** / **Growth** / **Scale**', 'Paquetes de **créditos** de **Panfilo.ai**', 'Compra de créditos (tras la asignación)'],
              ['**Passaporte**', 'Pestaña de **Advocacia** (puede ser placeholder)', 'Sección **Advocacia**'],
            ],
          },
        ],
        items: [
          'Compara duración y coste mensual efectivo, no solo el precio de etiqueta.',
          'Confirma si el **mes gratis** sigue disponible en tu organización.',
          'Quien paga necesita permiso **billing.manage**.',
          'Un pago guarda el precio del momento; un cambio futuro de catálogo no altera lo ya pagado.',
        ],
        alerts: [
          '**Passaport** ≠ **Starter**. **Passaport** / **Trip** / **VISA** = plan de la organización. **Starter** / **Growth** / **Scale** = paquetes de créditos de **Panfilo.ai** (solo tras la asignación). **Passaporte** en Advocacia = pestaña del área jurídica, no un plan.',
        ],
      },
      {
        heading: 'Miembros y roles',
        quote: 'Invita solo a quien lo necesita; cada rol ve y hace cosas distintas.',
        paragraphs: [
          'Los **miembros** entran por invitación con correo y rol. El techo del plan es **10** (incluye dueño e invitaciones pendientes).',
          'Los roles separan lectura, contratación, facturación y **Panfilo.ai**. Un miembro sin `panfilo.use` no gasta la asignación de la organización; sin `billing.manage` no compra planes ni créditos.',
          'La invitación **no revela** si el correo ya tiene cuenta: la plataforma siempre crea la solicitud y solo el destinatario resuelve el acceso.',
        ],
        items: [
          'Elige el rol correcto antes de enviar la invitación.',
          'Revisa la lista cuando alguien se va — no dejes roles de facturación huérfanos.',
          'No compartas sesiones; cada persona entra con su propia cuenta de **HIMMIH TRIP**.',
          'Recuerda el techo de **10** antes de invitar en masa.',
        ],
      },
      {
        heading: 'Vacantes y candidaturas',
        quote: '**DRAFT** → **OPEN**; candidaturas solo en immitrip.com vía **talent_apply**.',
        paragraphs: [
          'Una **vacante** nace en **DRAFT**. Solo pasa a **OPEN** cuando el **plan** lo permite (hasta **10** abiertas). Pausar o cerrar no exige plan.',
          'Las candidaturas ocurren **solo en la plataforma**: el miembro usa **talent_apply** en immitrip.com. **No hay URL de candidatura externas** — así se evita burlar el flujo y se protege a candidatos y organizaciones.',
          'El pipeline interno sigue **APPLIED** → **SCREENING** → **INTERVIEW** → **OFFER** → **HIRED** o **REJECTED**. Notas y decisiones quedan en la candidatura.',
          'Cuando el **plan** termina, las vacantes **OPEN** se **pausan** automáticamente; el historial permanece para cuando renueves.',
        ],
        examples: [
          'Escribes el título y la descripción, guardas en **DRAFT**, revisas requisitos y solo entonces publicas a **OPEN** — los candidatos en immitrip.com avanzan **APPLIED** → **SCREENING**.',
        ],
        items: [
          'Escribe títulos y requisitos honestos.',
          'Publica solo cuando esté listo (no dejes un **OPEN** incompleto).',
          'Avanza etapas con conversaciones reales, no con atajos.',
          'Nunca pidas candidatura por enlace externo.',
          'Si el plan termina, trata la **pausa** como señal para renovar — no como pérdida de datos.',
        ],
        alerts: [
          '**Prohibido** publicar enlaces de candidatura fuera de **HIMMIH TRIP**. La única puerta es **talent_apply** en la plataforma.',
        ],
      },
      {
        heading: 'Talents — descubrir perfiles',
        quote: 'Solo **Perfiles Profesionales** descubiertos; **nunca** perfiles privados.',
        paragraphs: [
          '**Talents** permite a la organización buscar personas por competencia, idioma o país — pero solo quien optó por un **Perfil Profesional** descubrible.',
          'Los perfiles privados y los datos sensibles de viaje **no** entran en este descubrimiento. Ves lo que la persona eligió mostrar para trabajo.',
          'Usa **Talents** para encontrar candidatos e invitarles a postular a tus **vacantes** en la plataforma — no para exportar listas ni contactar fuera de las reglas.',
        ],
        items: [
          'Filtra por competencias e idiomas reales del anuncio.',
          'Respeta lo que muestra el perfil; no pidas datos fuera del flujo.',
          'Vincula el descubrimiento a **vacantes OPEN** claras.',
        ],
        alerts: [
          '**Nunca** trates los datos de **Talents** como lista de marketing. Solo perfiles **descubiertos** y solo para contratación en la plataforma.',
        ],
      },
      {
        heading: 'Conexiones — invitaciones y contratados',
        quote: 'Un solo lugar para el **panel de viaje** y quienes pasaron a **Contratado** — empleadores y agencias incluidos.',
        paragraphs: [
          '**Conexiones** es la sección de **HIMMIH Business** donde invitas a alguien a compartir el **Painel de Viagem** y sigues al talento marcado **Contratado** en **Empleos**.',
          'No vive dentro de **Advocacia**: un empleador o una agencia de viajes usa el mismo flujo sin ser un despacho. El acceso queda **pendiente** hasta que concedan; después la organización ve el panel completo que comparten.',
          'En la pestaña de **contratados** abres la candidatura o envías la invitación de compartir sin salir de **Conexiones**. Los enlaces antiguos de **Casos** o **/relocation** redirigen aquí.',
          'La invitación y el espejo del panel respetan la privacidad de la persona: nada de su plan se comparte hasta que acepte, y puede revocar cuando quiera.',
        ],
        items: [
          'Abre **Conexiones** para invitar al panel de viaje — no Advocacia.',
          'Marca **Contratado** en Empleos y sigue a la persona en la pestaña de contratados.',
          'Espera a que concedan el acceso antes de tratar el panel como compartido.',
          'Usa la misma sección seas empleador, agencia o despacho.',
        ],
        alerts: [
          '**Conexiones** ≠ **Advocacia**. Las herramientas legales quedan en Advocacia; invitaciones y contratados viven en Conexiones.',
        ],
      },
      {
        heading: 'Advocacia: Panfilo, Sala do Caso y herramientas legales',
        quote: 'El núcleo útil hoy: **Panfilo.ai**, **Sala do Caso**, **Passaporte** y formularios. Las invitaciones viven en **Conexiones**.',
        paragraphs: [
          'El área **Advocacia** en **HIMMIH Business** reúne las **herramientas legales** del despacho: chat **Panfilo.ai**, **Sala do Caso** (aprobaciones humanas), **Passaporte**, **Formulários** y **Clientes**.',
          'La **Sala do Caso** es donde confirmas o rechazas acciones que el asistente preparó — nada de decisiones invisibles solo en el chat. Las invitaciones al **panel de viaje** y el seguimiento de **contratados** están en **Conexiones**, fuera de esta área.',
          'Las secciones **Passaporte**, **Formulários** y **Clientes** son **pestañas de Advocacia** (pueden seguir siendo **marcadores de posición**). **Passaporte** aquí **no** es el plan **Passaport** de la organización ni el paquete de créditos **Starter**.',
          'Los documentos que produce el asistente son **borradores para revisión humana**. Un abogado de la organización confirma antes de cualquier envío al cliente o a la autoridad.',
        ],
        items: [
          'Usa la **Sala do Caso** para aprobar lo que preparó **Panfilo.ai**.',
          'Trata **Passaporte** / **Formulários** / **Clientes** como herramientas legales — si son placeholder, trátalos como tal.',
          'Para invitar al panel de viaje, ve a **Conexiones**.',
          'Nunca digas al cliente que un borrador del asistente ya es un acto oficial.',
        ],
        alerts: [
          '**Passaporte** (Advocacia) ≠ **Passaport** (plan). Si la pestaña es placeholder, no inventes funcionalidad: sigue el texto de la página y la **Sala do Caso**.',
        ],
      },
      {
        heading: 'Panfilo.ai para business',
        quote: 'Asignación **compartida por la organización**; cambios solo con tarjeta **Confirmar**.',
        paragraphs: [
          '**Panfilo.ai** en Business gasta la **asignación de la organización** (límites de sesión y semana del plan de IA ligado a tu plan Business **Passaport** / **Trip** / **VISA**), compartida por el equipo con permiso `panfilo.use`. Cuando se agota, entran los **créditos** comprados.',
          '**Starter**, **Growth** y **Scale** **no** son planes de la organización. Son **paquetes de créditos** (USD) para seguir usando **Panfilo.ai** tras la asignación: **Starter** **2500** / **$5**, **Growth** **10000** / **$18**, **Scale** **30000** / **$49**. Compra con facturación (`billing.manage`) en una organización **verificada** que ya tenga un **plan** activo.',
          'El asistente **lee** el contexto permitido y propone cambios en **tarjetas Confirmar** (borrador de vacante, producto de la tienda, campaña Ads vinculada). Sin confirmación, **no publica** ni cobra anuncios.',
          '**Nunca clasifica ni decide sobre personas**. Los números de **audiencia** solo muestran grupos de **≥ 20**, redondeados **hacia abajo a decenas** — nunca listas individuales ni `journey_profiles`.',
        ],
        examples: [
          'Con la asignación agotada, compras **Growth** (**10000** créditos por **$18**) y el equipo sigue conversando en la misma cartera de la organización — el plan sigue siendo **Passaport**, **Trip** o **VISA**, no “Growth”.',
          'El asistente propone un **DRAFT** de vacante: solo después de tocar **Confirmar** el borrador queda guardado para que el equipo lo revise.',
        ],
                tables: [
          {
            caption: 'Paquetes de créditos Panfilo.ai (no son planes)',
            head: ['Paquete', 'Créditos', 'Precio (USD)'],
            rows: [
              ['**Starter**', '**2500**', '**$5**'],
              ['**Growth**', '**10000**', '**$18**'],
              ['**Scale**', '**30000**', '**$49**'],
            ],
          },
        ],
        items: [
          'Explica el pedido con hechos de la organización, sin datos sensibles de clientes.',
          'Confirma siempre la tarjeta antes de asumir que algo se creó.',
          'Compra créditos solo cuando la asignación semanal/sesión ya no alcanza.',
          'Usa insights de audiencia como totales redondeados, nunca como lista de nombres.',
        ],
        alerts: [
          '**Panfilo.ai** **no rankea personas**. Si debes decidir sobre un candidato, usa el pipeline de **vacantes** y el juicio humano.',
          'No confundas **Starter** con **Passaport**: uno es saldo de conversación; el otro es la suscripción que abre Business.',
        ],
      },
      {
        heading: 'Pagos del plan',
        quote: 'Transferencia con referencia **HB-…** o tarjeta **HandyPay** con purpose **business_plan**.',
        paragraphs: [
          'Para pagar por **transferencia bancaria**, pides el plan y recibes una referencia con el patrón **HB-…** (código, nombre completo y momento). Pagas con esa referencia y envías el comprobante en el soporte de immitrip.com; un administrador de Business aprueba y el tiempo se suma a lo que ya tenías.',
          'Para pagar con **tarjeta**, el flujo usa **HandyPay** con purpose **business_plan** (cuando el interruptor de tarjeta esté abierto para ese purpose). El precio viene de la base de datos — el navegador no inventa el valor.',
          'Solo una solicitud de transferencia espera a la vez; las sin respuesta caducan. Los reembolsos totales o disputas de tarjeta pueden retirar tiempo; nada de esto borra miembros ni candidaturas.',
        ],
        examples: [
          'Eliges **Trip** (**$149** / **6 meses**) → pides transferencia → referencia **HB-…** → pagas y envías comprobante → el personal aprueba → `paid_until` / `active_until` avanzan **6 meses**.',
          'Con tarjeta: checkout **HandyPay** (**business_plan**) → vuelves a `/plan` → confirmación y webhook registran el pago **una vez**.',
        ],
                tables: [
          {
            caption: 'Cómo pagar el plan',
            head: ['Método', 'Cómo', 'Cuándo se activa'],
            rows: [
              ['**Transferencia**', 'Referencia **HB-…** + comprobante en soporte', 'Tras la **aprobación** del personal'],
              ['**Tarjeta**', '**HandyPay** con purpose **business_plan**', 'Tras confirmación / webhook (**una vez**)'],
            ],
          },
        ],
        items: [
          'Copia la referencia **HB-…** exactamente en la transferencia.',
          'Conserva el comprobante hasta que la aprobación aparezca en la organización.',
          'Confirma que tienes **billing.manage** antes de iniciar.',
          'Si el plan termina, renueva — las **vacantes** pausadas pueden volver a abrirse con plan activo.',
        ],
      },
      {
        heading: 'Reglas que no puedes ignorar',
        quote: 'Plataforma cerrada: **sin** candidaturas externas, **sin** borrar historial al acabar el plan, **sin** ranking de personas por el asistente.',
        paragraphs: [
          '**HIMMIH Business** existe para que las organizaciones trabajen **dentro** de la plataforma: **vacantes** y candidaturas en immitrip.com, pagos con reglas claras y asistente con confirmación humana.',
          'Trata los datos de candidatos y clientes con el mínimo necesario. **Talents** solo muestra perfiles descubiertos; la audiencia solo totales grandes y redondeados.',
          'Cuando un producto aún es placeholder (**Passaporte** / **Formulários** / **Clientes** en algunos estados), no inventes capacidad — comunica con honestidad al equipo y a los clientes.',
        ],
        items: [
          'Respeta el techo de **10 miembros** y **10 vacantes OPEN**.',
          'Usa solo **talent_apply** para candidaturas.',
          'Confirma las tarjetas de **Panfilo.ai** antes de actuar.',
          'Renueva el **plan** a tiempo si necesitas vacantes abiertas.',
        ],
        alerts: [
          'El **fraude** en verificación o comprobantes puede cerrar el acceso y llevar a revisión del personal.',
          '**Nunca** publiques datos privados de candidatos fuera del flujo de la plataforma.',
        ],
      }
    ]),
  },
  fr: {
    title: 'Formation HIMMIH Business',
    heroTitle: 'Formation pour les organisations sur HIMMIH Business.',
    seoDescription: 'Guide pratique HIMMIH Business : organisation, vérification, forfaits Passaport Trip et VISA, membres, offres, Talents, Connexions, Advocacia, Panfilo.ai et paiements HB.',
    intro: 'Ce guide explique, étape par étape, comment une **organisation** utilise **HIMMIH Business** : créer le compte, **vérifier**, choisir un **forfait**, inviter l’**équipe**, publier des **offres**, découvrir **Talents**, utiliser **Connexions**, travailler dans **Advocacia** et parler à **Panfilo.ai**. Les chiffres et règles sont ceux de la plateforme — nous n’inventons pas les prix.',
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
        quote: 'D’abord l’**organisation** ; puis la **vérification** et le **forfait** ; seulement ensuite les **offres** et **Talents**.',
        paragraphs: [
          '**HIMMIH Business** (business.immitrip.com) est la surface pour les organisations : la même identité que **HIMMIH TRIP**, avec ses propres rôles, forfaits et produits.',
          'Vous n’avez pas besoin de tout maîtriser le premier jour. Traitez chaque thème de ce guide comme une courte leçon — terminez-en une, pratiquez, puis passez à la suivante.',
          'Sans **organisation**, le guide de première visite pointe vers la création. Avec une organisation, la carte est : **vérifier**, activer un **forfait**, inviter des **membres**, puis seulement ouvrir des **offres**.',
          'Les produits (**Jobs**, **Talents**, **Connexions**, **Advocacia**, **Panfilo.ai**) ne deviennent utiles que lorsque l’organisation est **vérifiée** et que le **forfait** le permet — les pages le disent quand quelque chose est encore fermé.',
        ],
        items: [
          'Créez l’**organisation** avec le nom légal correct.',
          'Demandez la **vérification** avec des documents sincères.',
          'Choisissez **Passaport**, **Trip** ou **VISA** (ou le **mois gratuit** s’il est encore disponible).',
          'Invitez l’**équipe** avec des rôles clairs.',
          'Gardez ce guide et y revenir quand vous changez de phase.',
        ],
      },
      {
        heading: 'Votre organisation',
        quote: 'L’**organisation** est l’unité de travail : membres, forfaits et produits y vivent.',
        paragraphs: [
          'Une **organisation** sur **HIMMIH Business** a un nom, des contacts et un propriétaire. C’est la maison où vous invitez l’équipe et publiez des **offres**.',
          'Le **propriétaire** et les rôles avec permission de facturation gèrent le **forfait**. Qui ne lit que **Talents** ou **Jobs** n’a pas besoin de payer — mais les actions payantes (inviter, ouvrir une offre, **Panfilo.ai**) exigent un forfait actif.',
          'Gardez le nom aligné sur l’enregistrement légal : la **vérification** et les virements **HB-…** utilisent ce nom. Des changements cosmétiques après vérification peuvent retarder les décisions du personnel.',
        ],
        items: [
          'Confirmez le nom légal avant de demander la **vérification**.',
          'Décidez qui a `billing.manage` (propriétaire, administrateur ou gestionnaire de facturation).',
          'Utilisez la page **Organisation** pour des données stables ; évitez de changer l’essentiel au milieu d’un paiement.',
          'Rappelez-vous : le forfait appartient à l’**organisation**, pas à une personne isolée.',
        ],
      },
      {
        heading: 'Vérification',
        quote: 'La **vérification** ouvre la voie : **mois gratuit** (le cas échéant), **forfait**, **offres** et **Panfilo.ai**.',
        paragraphs: [
          'La **vérification** confirme que l’organisation est réelle. Envoyez le nom légal et ce que demande la plateforme ; un administrateur Business examine la demande.',
          'Tant que la demande est en attente, traitez le compte comme limité : ne forcez pas de raccourcis. Une fois approuvée, l’organisation peut utiliser ce que le **forfait** ouvre.',
          'Les organisations **vérifiées** pour la première fois avec les forfaits activés peuvent recevoir le **mois gratuit** (places **Passaport**, **30 jours**), **une fois par organisation**. Celles déjà vérifiées avant l’interrupteur le reçoivent quand les forfaits s’allument.',
        ],
        items: [
          'Utilisez le **nom légal**, comme sur l’enregistrement.',
          'Envoyez des documents clairs ; les demandes incomplètes ralentissent la décision.',
          'Après approbation, activez ou confirmez le **forfait** avant d’ouvrir des **offres**.',
        ],
        alerts: [
          'N’inventez jamais de documents ni de noms. Les demandes frauduleuses peuvent être **refusées** et le compte peut passer en **revue**.',
        ],
      },
      {
        heading: 'Forfaits Passaport, Trip et VISA',
        quote: 'Les trois forfaits partagent les mêmes capacités ; changent la **durée** et le **prix en USD**.',
        paragraphs: [
          'Les **forfaits de l’organisation** (**Passaport**, **Trip**, **VISA**) sont l’**abonnement** **HIMMIH Business**. Ce ne sont pas les packs de crédits **Panfilo.ai** (**Starter** / **Growth** / **Scale**) ni l’onglet **Passaporte** d’**Advocacia**.',
          'Les forfaits sont en **dollars américains (USD)** et vendus uniquement sur business.immitrip.com : **Passaport** **$29** / **1 mois**, **Trip** **$149** / **6 mois**, **VISA** **$249** / **12 mois**.',
          'Tous incluent jusqu’à **10 membres** (propriétaire et invitations en attente compris) et jusqu’à **10 offres ouvertes**, plus **Talents** et **Panfilo.ai** pour business lorsque ces produits sont actifs. Les **fonctionnalités sont les mêmes** pour les trois — changent surtout la durée et le coût mensuel effectif.',
          'Le **mois gratuit** (par défaut : places **Passaport**, **30 jours**) a lieu **une fois par organisation** quand la **vérification** survient avec les forfaits activés — ou, si vous étiez déjà vérifié, quand l’interrupteur des forfaits s’allume pour la première fois.',
          'Quand le forfait se termine, **rien n’est supprimé** : la tâche quotidienne **met en pause** les **offres ouvertes**. Membres, candidatures et pipeline restent. Renouvelez à temps si vous voulez rouvrir.',
        ],
        examples: [
          '**Trip** **$149** sur **6 mois** ≈ **$24,83**/mois — moins que **Passaport** à **$29**/mois si vous restez un semestre.',
          '**VISA** **$249** sur **12 mois** ≈ **$20,75**/mois — le plus bas coût mensuel effectif des trois.',
          'Avec le **mois gratuit** (**30 jours**, places **Passaport**) : vous utilisez le produit sans payer ce mois-là ; puis choisissez **Passaport**, **Trip** ou **VISA** pour continuer.',
        ],
                tables: [
          {
            caption: 'Forfaits de l’organisation',
            head: ['Forfait', 'Prix (USD)', 'Durée', '≈ / mois'],
            rows: [
              ['**Passaport**', '**$29**', '**1 mois**', '**$29**'],
              ['**Trip**', '**$149**', '**6 mois**', '≈ **$24,83**'],
              ['**VISA**', '**$249**', '**12 mois**', '≈ **$20,75**'],
            ],
          },
          {
            caption: 'Ne pas confondre ces noms',
            head: ['Nom', 'Ce que c’est', 'Où ça apparaît'],
            rows: [
              ['**Passaport**', 'Forfait / abonnement de l’**organisation**', 'Page **Forfait** de Business'],
              ['**Starter** / **Growth** / **Scale**', 'Packs de **crédits** **Panfilo.ai**', 'Achat de crédits (après l’allocation)'],
              ['**Passaporte**', 'Onglet **Advocacia** (peut être un placeholder)', 'Section **Advocacia**'],
            ],
          },
        ],
        items: [
          'Comparez durée et coût mensuel effectif, pas seulement le prix affiché.',
          'Vérifiez si le **mois gratuit** est encore disponible pour votre organisation.',
          'Qui paie a besoin de **billing.manage**.',
          'Un paiement conserve le prix du moment ; un changement futur de catalogue ne modifie pas ce qui est déjà payé.',
        ],
        alerts: [
          '**Passaport** ≠ **Starter**. **Passaport** / **Trip** / **VISA** = forfait de l’organisation. **Starter** / **Growth** / **Scale** = packs de crédits **Panfilo.ai** (seulement après l’allocation). **Passaporte** dans Advocacia = onglet de la zone juridique, pas un forfait.',
        ],
      },
      {
        heading: 'Membres et rôles',
        quote: 'Invitez seulement ceux qui en ont besoin ; chaque rôle voit et fait des choses différentes.',
        paragraphs: [
          'Les **membres** rejoignent par invitation avec e-mail et rôle. Le plafond du forfait est **10** (propriétaire et invitations en attente inclus).',
          'Les rôles séparent lecture, recrutement, facturation et **Panfilo.ai**. Un membre sans `panfilo.use` ne dépense pas l’allocation de l’organisation ; sans `billing.manage` il n’achète ni forfaits ni crédits.',
          'Une invitation **ne révèle pas** si l’e-mail a déjà un compte : la plateforme crée toujours la demande et seul le destinataire résout l’accès.',
        ],
        items: [
          'Choisissez le bon rôle avant d’envoyer l’invitation.',
          'Revoyez la liste quand quelqu’un part — ne laissez pas de rôles de facturation orphelins.',
          'Ne partagez pas les sessions ; chaque personne se connecte avec son propre compte **HIMMIH TRIP**.',
          'Rappelez le plafond de **10** avant d’inviter en masse.',
        ],
      },
      {
        heading: 'Offres et candidatures',
        quote: '**DRAFT** → **OPEN** ; candidatures uniquement sur immitrip.com via **talent_apply**.',
        paragraphs: [
          'Une **offre** naît en **DRAFT**. Elle passe en **OPEN** seulement quand le **forfait** le permet (jusqu’à **10** ouvertes). Mettre en pause ou fermer n’exige pas de forfait.',
          'Les candidatures ont lieu **uniquement sur la plateforme** : le membre utilise **talent_apply** sur immitrip.com. **Il n’y a pas d’URL de candidature externes** — cela évite de contourner le flux et protège candidats et organisations.',
          'Le pipeline interne suit **APPLIED** → **SCREENING** → **INTERVIEW** → **OFFER** → **HIRED** ou **REJECTED**. Notes et décisions restent sur la candidature.',
          'Quand le **forfait** se termine, les offres **OPEN** sont **mises en pause** automatiquement ; l’historique reste pour le renouvellement.',
        ],
        examples: [
          'Vous écrivez le titre et la description, enregistrez en **DRAFT**, revoyez les exigences puis publiez en **OPEN** — les candidats sur immitrip.com avancent **APPLIED** → **SCREENING**.',
        ],
        items: [
          'Rédigez des titres et exigences honnêtes.',
          'Publiez seulement quand c’est prêt (ne laissez pas un **OPEN** incomplet).',
          'Faites avancer les étapes avec de vraies conversations, pas des raccourcis.',
          'Ne demandez jamais une candidature via un lien externe.',
          'Si le forfait se termine, traitez la **pause** comme un signal de renouvellement — pas comme une perte de données.',
        ],
        alerts: [
          '**Interdit** de publier des liens de candidature hors de **HIMMIH TRIP**. La seule porte est **talent_apply** sur la plateforme.',
        ],
      },
      {
        heading: 'Talents — découvrir des profils',
        quote: 'Uniquement des **Profils Professionnels** découvrables ; **jamais** de profils privés.',
        paragraphs: [
          '**Talents** permet à l’organisation de chercher des personnes par compétence, langue ou pays — mais seulement celles qui ont choisi un **Profil Professionnel** découvrable.',
          'Les profils privés et les données de voyage sensibles **n’entrent pas** dans cette découverte. Vous voyez ce que la personne a choisi de montrer pour le travail.',
          'Utilisez **Talents** pour trouver des candidats et les inviter à postuler à vos **offres** sur la plateforme — pas pour exporter des listes ni contacter hors des règles.',
        ],
        items: [
          'Filtrez par compétences et langues réelles de l’annonce.',
          'Respectez ce que montre le profil ; ne demandez pas de données hors du flux.',
          'Reliez la découverte à des offres **OPEN** claires.',
        ],
        alerts: [
          '**Ne** traitez **jamais** les données **Talents** comme une liste marketing. Seulement des profils **découvrables** et seulement pour le recrutement sur la plateforme.',
        ],
      },
      {
        heading: 'Connexions — invitations et embauchés',
        quote: 'Un seul endroit pour le **tableau de voyage** et les personnes marquées **Embauché** — employeurs et agences inclus.',
        paragraphs: [
          '**Connexions** est la section **HIMMIH Business** où vous invitez quelqu’un à partager le **Painel de Viagem** et suivez les talents marqués **Embauché** dans **Emplois**.',
          'Ce n’est **pas** dans **Advocacia** : un employeur ou une agence de voyage utilise le même flux sans être un cabinet. L’accès reste **en attente** jusqu’à ce qu’ils cèdent ; ensuite l’organisation voit le tableau complet qu’ils partagent.',
          'Sur l’onglet **embauchés** vous ouvrez la candidature ou envoyez l’invitation de partage sans quitter **Connexions**. Les anciens liens **Casos** / **/relocation** redirigent ici.',
          'L’invitation et le miroir du tableau respectent la vie privée de la personne : rien de son plan n’est partagé tant qu’elle n’accepte pas, et elle peut révoquer à tout moment.',
        ],
        items: [
          'Ouvrez **Connexions** pour inviter le tableau de voyage — pas Advocacia.',
          'Marquez **Embauché** dans Emplois et suivez la personne sur l’onglet embauchés.',
          'Attendez qu’ils cèdent l’accès avant de traiter le tableau comme partagé.',
          'Utilisez la même section que vous soyez employeur, agence ou cabinet.',
        ],
        alerts: [
          '**Connexions** ≠ **Advocacia**. Les outils juridiques restent dans Advocacia ; invitations et embauchés vivent dans Connexions.',
        ],
      },
      {
        heading: 'Advocacia : Panfilo, Sala do Caso et outils juridiques',
        quote: 'Le noyau utile aujourd’hui : **Panfilo.ai**, **Sala do Caso**, **Passaporte** et formulaires. Les invitations vivent dans **Connexions**.',
        paragraphs: [
          'La zone **Advocacia** sur **HIMMIH Business** rassemble les **outils juridiques** du cabinet : chat **Panfilo.ai**, **Sala do Caso** (approbations humaines), **Passaporte**, **Formulários** et **Clientes**.',
          'La **Sala do Caso** est où vous confirmez ou refusez les actions préparées par l’assistant — pas de décisions invisibles seulement dans le chat. Les invitations au **tableau de voyage** et le suivi des **embauchés** sont dans **Connexions**, hors de cette zone.',
          'Les sections **Passaporte**, **Formulários** et **Clientes** sont des **onglets d’Advocacia** (elles peuvent encore être des **espaces réservés**). **Passaporte** ici n’est **pas** le forfait **Passaport** de l’organisation ni le pack de crédits **Starter**.',
          'Les documents produits par l’assistant sont des **brouillons pour revue humaine**. Un avocat de l’organisation confirme avant tout envoi au client ou à l’autorité.',
        ],
        items: [
          'Utilisez la **Sala do Caso** pour approuver ce que **Panfilo.ai** a préparé.',
          'Traitez **Passaporte** / **Formulários** / **Clientes** comme outils juridiques — s’ils sont des placeholders, traitez-les comme tels.',
          'Pour inviter le tableau de voyage, allez dans **Connexions**.',
          'Ne dites jamais au client qu’un brouillon de l’assistant est déjà un acte officiel.',
        ],
        alerts: [
          '**Passaporte** (Advocacia) ≠ **Passaport** (forfait). Si l’onglet est un placeholder, n’inventez pas de fonctionnalités : suivez le texte de la page et la **Sala do Caso**.',
        ],
      },
      {
        heading: 'Panfilo.ai pour business',
        quote: 'Allocation **partagée par l’organisation** ; changements seulement avec une carte **Confirmer**.',
        paragraphs: [
          '**Panfilo.ai** sur Business dépense l’**allocation de l’organisation** (limites de session et de semaine du forfait IA lié à votre forfait Business **Passaport** / **Trip** / **VISA**), partagée par l’équipe avec `panfilo.use`. Quand l’allocation est épuisée, les **crédits** achetés prennent le relais.',
          '**Starter**, **Growth** et **Scale** ne sont **pas** des forfaits d’organisation. Ce sont des **packs de crédits** (USD) pour continuer **Panfilo.ai** après l’allocation : **Starter** **2500** / **$5**, **Growth** **10000** / **$18**, **Scale** **30000** / **$49**. Achetez avec la facturation (`billing.manage`) dans une organisation **vérifiée** qui a déjà un **forfait** actif.',
          'L’assistant **lit** le contexte autorisé et propose des changements sur des **cartes Confirmer** (brouillon d’offre, produit boutique, campagne Ads liée). Sans confirmation, il **ne publie pas** et ne facture pas les annonces.',
          'Il **ne classe jamais et ne décide jamais sur des personnes**. Les chiffres d’**audience** ne montrent que des groupes de **≥ 20**, arrondis **vers le bas à la dizaine** — jamais de listes individuelles ni `journey_profiles`.',
        ],
        examples: [
          'Allocation épuisée : vous achetez **Growth** (**10000** crédits pour **$18**) et l’équipe continue sur le même portefeuille de l’organisation — le forfait reste **Passaport**, **Trip** ou **VISA**, pas « Growth ».',
          'L’assistant propose un **DRAFT** d’offre : seulement après **Confirmer** le brouillon est enregistré pour revue par l’équipe.',
        ],
                tables: [
          {
            caption: 'Packs de crédits Panfilo.ai (pas des forfaits)',
            head: ['Pack', 'Crédits', 'Prix (USD)'],
            rows: [
              ['**Starter**', '**2500**', '**$5**'],
              ['**Growth**', '**10000**', '**$18**'],
              ['**Scale**', '**30000**', '**$49**'],
            ],
          },
        ],
        items: [
          'Expliquez la demande avec des faits d’organisation, sans données sensibles de clients.',
          'Confirmez toujours la carte avant de croire qu’une chose a été créée.',
          'Achetez des crédits seulement quand l’allocation hebdomadaire/session ne suffit plus.',
          'Utilisez les insights d’audience comme totaux arrondis, jamais comme liste de noms.',
        ],
        alerts: [
          '**Panfilo.ai** **ne classe pas les personnes**. Pour décider d’un candidat, utilisez le pipeline des **offres** et le jugement humain.',
          'Ne confondez pas **Starter** avec **Passaport** : l’un est un solde de conversation ; l’autre est l’abonnement qui ouvre Business.',
        ],
      },
      {
        heading: 'Paiements du forfait',
        quote: 'Virement avec référence **HB-…** ou carte **HandyPay** avec purpose **business_plan**.',
        paragraphs: [
          'Pour payer par **virement bancaire**, vous demandez le forfait et recevez une référence au modèle **HB-…** (code, nom complet et moment). Payez avec cette référence et envoyez la preuve dans le support sur immitrip.com ; un administrateur Business approuve et le temps s’ajoute à ce que vous aviez déjà.',
          'Pour payer par **carte**, le flux utilise **HandyPay** avec purpose **business_plan** (quand l’interrupteur carte est ouvert pour ce purpose). Le prix vient de la base de données — le navigateur n’invente pas le montant.',
          'Une seule demande de virement attend à la fois ; les demandes sans réponse expirent. Les remboursements totaux ou litiges carte peuvent retirer du temps ; rien de cela ne supprime membres ni candidatures.',
        ],
        examples: [
          'Vous choisissez **Trip** (**$149** / **6 mois**) → demandez un virement → référence **HB-…** → payez et envoyez la preuve → le personnel approuve → `paid_until` / `active_until` avancent de **6 mois**.',
          'Avec carte : checkout **HandyPay** (**business_plan**) → retour à `/plan` → confirmation et webhook enregistrent le paiement **une fois**.',
        ],
                tables: [
          {
            caption: 'Comment payer le forfait',
            head: ['Méthode', 'Comment', 'Quand ça s’active'],
            rows: [
              ['**Virement**', 'Référence **HB-…** + preuve dans le support', 'Après **approbation** du personnel'],
              ['**Carte**', '**HandyPay** avec purpose **business_plan**', 'Après confirmation / webhook (**une fois**)'],
            ],
          },
        ],
        items: [
          'Copiez la référence **HB-…** exactement sur le virement.',
          'Gardez la preuve jusqu’à ce que l’approbation apparaisse sur l’organisation.',
          'Confirmez que vous avez **billing.manage** avant de commencer.',
          'Si le forfait se termine, renouvelez — les **offres** en pause peuvent rouvrir avec un forfait actif.',
        ],
      },
      {
        heading: 'Règles à ne pas ignorer',
        quote: 'Plateforme fermée : **pas** de candidatures externes, **pas** d’effacement d’historique en fin de forfait, **pas** de classement de personnes par l’assistant.',
        paragraphs: [
          '**HIMMIH Business** existe pour que les organisations travaillent **à l’intérieur** de la plateforme : **offres** et candidatures sur immitrip.com, paiements avec règles claires, et assistant avec confirmation humaine.',
          'Traitez les données de candidats et clients avec le minimum nécessaire. **Talents** ne montre que des profils découvrables ; l’audience seulement de grands totaux arrondis.',
          'Quand un produit est encore un placeholder (**Passaporte** / **Formulários** / **Clientes** dans certains états), n’inventez pas de capacité — communiquez honnêtement avec l’équipe et les clients.',
        ],
        items: [
          'Respectez le plafond de **10 membres** et **10 offres OPEN**.',
          'Utilisez uniquement **talent_apply** pour les candidatures.',
          'Confirmez les cartes **Panfilo.ai** avant d’agir.',
          'Renouvelez le **forfait** à temps si vous avez besoin d’offres ouvertes.',
        ],
        alerts: [
          'La **fraude** en vérification ou preuves peut fermer l’accès et mener à une revue du personnel.',
          '**Ne** publiez **jamais** de données privées de candidats hors du flux de la plateforme.',
        ],
      }
    ]),
  },
  sw: {
    title: 'Elimu ya HIMMIH Business',
    heroTitle: 'Elimu kwa mashirika kwenye HIMMIH Business.',
    seoDescription: 'Mwongozo wa HIMMIH Business: shirika, uthibitisho, mipango Passaport Trip na VISA, wanachama, kazi, Talents, Miunganisho, Advocacia, Panfilo.ai na malipo HB.',
    intro: 'Mwongozo huu unaeleza, hatua kwa hatua, jinsi **shirika** linavyotumia **HIMMIH Business**: fungua akaunti, **thibitisha**, chagua **mpango**, alika **timu**, chapisha **kazi**, gundua **Talents**, tumia **Miunganisho**, fanya kazi katika **Advocacia** na zungumza na **Panfilo.ai**. Nambari na sheria ni za jukwaa — hatubuni bei.',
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
        quote: 'Kwanza **shirika**; kisha **uthibitisho** na **mpango**; baadaye tu **kazi** na **Talents**.',
        paragraphs: [
          '**HIMMIH Business** (business.immitrip.com) ni uso kwa mashirika: utambulisho ule ule wa **HIMMIH TRIP**, wenye majukumu, mipango na bidhaa zake.',
          'Huhitaji kujua yote siku ya kwanza. Chukulia kila mada ya mwongozo huu kama somo fupi — kamilisha moja, fanya mazoezi, kisha endelea.',
          'Bila **shirika**, mwongozo wa ziara ya kwanza unakupeleka kuunda. Ukiwa na shirika, ramani ni: **thibitisha**, washa **mpango**, alika **wanachama**, kisha fungua **kazi**.',
          'Bidhaa (**Jobs**, **Talents**, **Miunganisho**, **Advocacia**, **Panfilo.ai**) zinakuwa muhimu tu shirika likiwa **limethibitishwa** na **mpango** unaporuhusu — kurasa zinasema kinapofungwa bado.',
        ],
        items: [
          'Unda **shirika** kwa jina halali sahihi.',
          'Omba **uthibitisho** kwa hati za kweli.',
          'Chagua **Passaport**, **Trip** au **VISA** (au **mwezi wa bure** bado ukipatikana).',
          'Alika **timu** kwa majukumu wazi.',
          'Hifadhi mwongozo huu na urudi ukibadilisha awamu.',
        ],
      },
      {
        heading: 'Shirika lako',
        quote: '**Shirika** ni kitengo cha kazi: wanachama, mipango na bidhaa vinaishi humo.',
        paragraphs: [
          '**Shirika** kwenye **HIMMIH Business** lina jina, mawasiliano na mmiliki. Ni nyumba unayoalika timu na kuchapisha **kazi**.',
          '**Mmiliki** na majukumu yenye ruhusa ya bili hudhibiti **mpango**. Anayesoma tu **Talents** au **Jobs** hahitaji kulipa — lakini vitendo vya malipo (kualika, kufungua kazi, **Panfilo.ai**) vinahitaji mpango amilifu.',
          'Weka jina sawa na usajili wa kisheria: **uthibitisho** na uhamisho **HB-…** vinatumia jina hilo. Mabadiliko ya mapambo baada ya kuthibitishwa yanaweza kuchelewesha maamuzi ya wafanyakazi.',
        ],
        items: [
          'Thibitisha jina halali kabla ya kuomba **uthibitisho**.',
          'Amua nani ana `billing.manage` (mmiliki, msimamizi au meneja wa bili).',
          'Tumia ukurasa wa **Organization** kwa data thabiti; epuka kubadilisha muhimu katikati ya malipo.',
          'Kumbuka: mpango ni wa **shirika**, si wa mtu mmoja pekee.',
        ],
      },
      {
        heading: 'Uthibitisho',
        quote: '**Uthibitisho** unafungua njia: **mwezi wa bure** (inapohitajika), **mpango**, **kazi** na **Panfilo.ai**.',
        paragraphs: [
          '**Uthibitisho** unathibitisha shirika ni halisi. Tuma jina halali na kile jukwaa linaomba; msimamizi wa Business anapitia ombi.',
          'Ombi likiwa linasubiri, chukulia akaunti kama yenye kikomo: usilazimishe njia za mkato. Ikiidhinishwa, shirika linaweza kutumia kile **mpango** unachofungua.',
          'Mashirika **yalothibitishwa** mara ya kwanza mipango ikiwa imewashwa yanaweza kupata **mwezi wa bure** (nafasi za **Passaport**, **siku 30**), **mara moja kwa shirika**. Yaliyothibitishwa kabla ya swichi yanapokea wakati mipango inawashwa.',
        ],
        items: [
          'Tumia **jina halali**, kama katika usajili.',
          'Tuma hati wazi; maombi yasiyokamilika yanachelewesha uamuzi.',
          'Baada ya idhini, washa au thibitisha **mpango** kabla ya kufungua **kazi**.',
        ],
        alerts: [
          'Usibuni hati wala majina. Maombi ya udanganyifu yanaweza **kukataliwa** na akaunti inaweza kuwekwa chini ya **mapitio**.',
        ],
      },
      {
        heading: 'Mipango Passaport, Trip na VISA',
        quote: 'Mipango mitatu inashiriki uwezo ule ule; inabadilisha **muda** na **bei ya USD**.',
        paragraphs: [
          '**Mipango ya shirika** (**Passaport**, **Trip**, **VISA**) ni **usajili** wa **HIMMIH Business**. Si vifurushi vya kredit vya **Panfilo.ai** (**Starter** / **Growth** / **Scale**) wala kichupo cha **Passaporte** ndani ya **Advocacia**.',
          'Mipango iko kwa **dola za Marekani (USD)** na inauzwa tu kwenye business.immitrip.com: **Passaport** **$29** / **mwezi 1**, **Trip** **$149** / **miezi 6**, **VISA** **$249** / **miezi 12**.',
          'Zote zinajumuisha hadi **wanachama 10** (mmiliki na mialiko inayosubiri inahesabiwa) na hadi **kazi 10 zilizo wazi**, pamoja na **Talents** na **Panfilo.ai** kwa business bidhaa hizo zikiwa zimewashwa. **Vipengele ni sawa** kwa tatu — kinachobadilika hasa ni muda na gharama halisi ya mwezi.',
          '**Mwezi wa bure** (chaguo-msingi: nafasi za **Passaport**, **siku 30**) hutokea **mara moja kwa shirika** **uthibitisho** unapotokea mipango ikiwa imewashwa — au, ikiwa tayari umethibitishwa, swichi ya mipango inapowashwa mara ya kwanza.',
          'Mpango unapoisha, **hakuna kinachofutwa**: kazi ya kila siku **inasitisha** **kazi zilizo wazi**. Wanachama, maombi na bomba vinabaki. Sasisha kwa wakati ukitaka kufungua tena.',
        ],
        examples: [
          '**Trip** **$149** kwa **miezi 6** ≈ **$24.83**/mwezi — chini ya **Passaport** kwa **$29**/mwezi ukikaa nusu mwaka.',
          '**VISA** **$249** kwa **miezi 12** ≈ **$20.75**/mwezi — gharama ya chini zaidi kwa mwezi kati ya tatu.',
          'Ukiwa na **mwezi wa bure** (**siku 30**, nafasi za **Passaport**): unatumia bidhaa bila kulipa mwezi huo; kisha chagua **Passaport**, **Trip** au **VISA** kuendelea.',
        ],
                tables: [
          {
            caption: 'Mipango ya shirika',
            head: ['Mpango', 'Bei (USD)', 'Muda', '≈ / mwezi'],
            rows: [
              ['**Passaport**', '**$29**', '**mwezi 1**', '**$29**'],
              ['**Trip**', '**$149**', '**miezi 6**', '≈ **$24.83**'],
              ['**VISA**', '**$249**', '**miezi 12**', '≈ **$20.75**'],
            ],
          },
          {
            caption: 'Usichanganye majina haya',
            head: ['Jina', 'Ni nini', 'Inaonekana wapi'],
            rows: [
              ['**Passaport**', 'Mpango / usajili wa **shirika**', 'Ukurasa wa **Mpango** wa Business'],
              ['**Starter** / **Growth** / **Scale**', 'Vifurushi vya **kredit** vya **Panfilo.ai**', 'Ununuzi wa kredit (baada ya mgao)'],
              ['**Passaporte**', 'Kichupo cha **Advocacia** (kinaweza kuwa placeholder)', 'Sehemu ya **Advocacia**'],
            ],
          },
        ],
        items: [
          'Linganisha muda na gharama halisi ya mwezi, si bei ya lebo tu.',
          'Thibitisha kama **mwezi wa bure** bado unapatikana kwa shirika lako.',
          'Anayelipa anahitaji **billing.manage**.',
          'Malipo huhifadhi bei ya wakati huo; mabadiliko ya baadaye ya katalogi hayabadilishi ulicholipa.',
        ],
        alerts: [
          '**Passaport** ≠ **Starter**. **Passaport** / **Trip** / **VISA** = mpango wa shirika. **Starter** / **Growth** / **Scale** = vifurushi vya kredit vya **Panfilo.ai** (baada ya mgao tu). **Passaporte** katika Advocacia = kichupo cha eneo la kisheria, si mpango.',
        ],
      },
      {
        heading: 'Wanachama na majukumu',
        quote: 'Alika wanaohitaji tu; kila jukumu linaona na kufanya mambo tofauti.',
        paragraphs: [
          '**Wanachama** huingia kwa mwaliko wenye barua pepe na jukumu. Kiwango cha juu cha mpango ni **10** (pamoja na mmiliki na mialiko inayosubiri).',
          'Majukumu yanatenganisha kusoma, kuajiri, bili na **Panfilo.ai**. Mwanachama bila `panfilo.use` hatumii mgao wa shirika; bila `billing.manage` hanunui mipango wala kredit.',
          'Mwaliko **haudhihirishi** kama barua pepe tayari ina akaunti: jukwaa huunda ombi kila wakati na mpokeaji pekee anatatua ufikiaji.',
        ],
        items: [
          'Chagua jukumu sahihi kabla ya kutuma mwaliko.',
          'Kagua orodha mtu anapoondoka — usiache majukumu ya bili yatengwa.',
          'Usishiriki vikao; kila mtu aingie kwa akaunti yake ya **HIMMIH TRIP**.',
          'Kumbuka kiwango cha **10** kabla ya kualika kwa wingi.',
        ],
      },
      {
        heading: 'Kazi na maombi',
        quote: '**DRAFT** → **OPEN**; maombi tu kwenye immitrip.com kupitia **talent_apply**.',
        paragraphs: [
          '**Kazi** huanza kama **DRAFT**. Inakuwa **OPEN** tu **mpango** unaporuhusu (hadi **10** wazi). Kusitisha au kufunga hakuhitaji mpango.',
          'Maombi hutokea **tu kwenye jukwaa**: mwanachama anatumia **talent_apply** kwenye immitrip.com. **Hakuna URL za kuomba nje** — hiyo inazuia kukwepa mtiririko na inalinda wagombeaji na mashirika.',
          'Bomba la ndani linafuata **APPLIED** → **SCREENING** → **INTERVIEW** → **OFFER** → **HIRED** au **REJECTED**. Maelezo na maamuzi yanabaki kwenye ombi.',
          '**Mpango** unapoisha, kazi **OPEN** **zinasitishwa** kiotomatiki; historia inabaki utakaporejesha.',
        ],
        examples: [
          'Unaandika kichwa na maelezo, uhifadhi kama **DRAFT**, ukague mahitaji, kisha uchapishe kuwa **OPEN** — wagombeaji kwenye immitrip.com wanasonga **APPLIED** → **SCREENING**.',
        ],
        items: [
          'Andika vichwa na mahitaji ya kweli.',
          'Chapisha tu ukiwa tayari (usiach **OPEN** isiyokamilika).',
          'Endeleza hatua kwa mazungumzo halisi, si njia za mkato.',
          'Usiombe maombi kupitia kiungo cha nje.',
          'Mpango ukiisha, chukulia **kusitisha** kama ishara ya kusasisha — si upotevu wa data.',
        ],
        alerts: [
          '**Marufuku** kuchapisha viungo vya kuomba nje ya **HIMMIH TRIP**. Mlango pekee ni **talent_apply** kwenye jukwaa.',
        ],
      },
      {
        heading: 'Talents — kugundua wasifu',
        quote: '**Wasifu wa Kitaalamu** unaoweza kugunduliwa tu; **kamwe** wasifu wa faragha.',
        paragraphs: [
          '**Talents** inaruhusu shirika kutafuta watu kwa ustadi, lugha au nchi — lakini wale tu waliochagua **Wasifu wa Kitaalamu** unaoweza kugunduliwa.',
          'Wasifu wa faragha na data nyeti za safari **haziingii** katika ugunduzi huu. Unaona kile mtu alichagua kuonyesha kwa kazi.',
          'Tumia **Talents** kupata wagombeaji na kuwaalika kuomba **kazi** zako kwenye jukwaa — si kusafirisha orodha wala kuwasiliana nje ya sheria.',
        ],
        items: [
          'Chuja kwa ustadi na lugha halisi za tangazo.',
          'Heshimu kile wasifu unaonyesha; usiombe data nje ya mtiririko.',
          'Unganisha ugunduzi na **kazi OPEN** zilizo wazi.',
        ],
        alerts: [
          '**Kamwe** usichukulie data ya **Talents** kama orodha ya uuzaji. Wasifu **unaoweza kugunduliwa** tu na kwa ajira kwenye jukwaa tu.',
        ],
      },
      {
        heading: 'Miunganisho — mialiko na walioajiriwa',
        quote: 'Mahali pamoja pa **paneli ya safari** na watu waliowekwa **Walioajiriwa** — waajiri na mashirika yamejumuishwa.',
        paragraphs: [
          '**Miunganisho** ni sehemu ya **HIMMIH Business** ambapo unaalika mtu kushiriki **Painel de Viagem** na kufuatilia talanta ambazo shirika limeweka **Walioajiriwa** katika **Kazi**.',
          'Haiishi ndani ya **Advocacia**: mwajiri au wakala wa safari hutumia mtiririko ule ule bila kuwa ofisi ya sheria. Ufikiaji unasubiri hadi watakapotoa; kisha shirika linaona paneli kamili wanayoshiriki.',
          'Kwenye kichupo cha **walioajiriwa** unafungua ombi au kutuma mwaliko wa kushiriki bila kuondoka **Miunganisho**. Viungo vya zamani vya **Casos** / **/relocation** vinaelekeza hapa.',
          'Mwaliko na kioo cha paneli vinaheshimu faragha ya mtu: hakuna chochote cha mpango wake kinachoshirikiwa hadi akubali, na anaweza kubatilisha wakati wowote.',
        ],
        items: [
          'Fungua **Miunganisho** kuwalika paneli ya safari — si Advocacia.',
          'Weka **Walioajiriwa** katika Kazi na ufuatilie mtu kwenye kichupo cha walioajiriwa.',
          'Subiri watakapotoa ufikiaji kabla ya kuchukulia paneli kama iliyoshirikiwa.',
          'Tumia sehemu ile ile iwe wewe ni mwajiri, wakala au ofisi.',
        ],
        alerts: [
          '**Miunganisho** ≠ **Advocacia**. Zana za kisheria zinabaki Advocacia; mialiko na walioajiriwa wako katika Miunganisho.',
        ],
      },
      {
        heading: 'Advocacia: Panfilo, Sala do Caso na zana za kisheria',
        quote: 'Msingi muhimu leo: **Panfilo.ai**, **Sala do Caso**, **Passaporte** na fomu. Mialiko iko katika **Miunganisho**.',
        paragraphs: [
          'Eneo la **Advocacia** kwenye **HIMMIH Business** linakusanya **zana za kisheria** za ofisi: gumzo la **Panfilo.ai**, **Sala do Caso** (idhini za binadamu), **Passaporte**, **Formulários** na **Clientes**.',
          '**Sala do Caso** ndipo unathibitisha au kukataa vitendo vilivyotayarishwa na msaidizi — hakuna maamuzi yasiyoonekana katika gumzo pekee. Mialiko ya **paneli ya safari** na ufuatiliaji wa **walioajiriwa** uko katika **Miunganisho**, nje ya eneo hili.',
          'Sehemu za **Passaporte**, **Formulários** na **Clientes** ni **vichupo vya Advocacia** (vinaweza bado kuwa **nafasi zilizohifadhiwa**). **Passaporte** hapa **si** mpango wa shirika **Passaport** wala kifurushi cha kredit **Starter**.',
          'Nyaraka zinazotengenezwa na msaidizi ni **rasimu kwa ukaguzi wa binadamu**. Wakili wa shirika anathibitisha kabla ya kutuma kwa mteja au mamlaka.',
        ],
        items: [
          'Tumia **Sala do Caso** kuidhinisha kile **Panfilo.ai** alichotayarisha.',
          'Chukulia **Passaporte** / **Formulários** / **Clientes** kama zana za kisheria — zikiwa placeholder, zichukulie hivyo.',
          'Kuwaalika paneli ya safari, nenda **Miunganisho**.',
          'Usimwambie mteja kwamba rasimu ya msaidizi tayari ni tendo rasmi.',
        ],
        alerts: [
          '**Passaporte** (Advocacia) ≠ **Passaport** (mpango). Kichupo kikiwa placeholder, usibuni vipengele: fuata maandishi ya ukurasa na **Sala do Caso**.',
        ],
      },
      {
        heading: 'Panfilo.ai kwa business',
        quote: 'Mgao **unaoshirikiwa na shirika**; mabadiliko tu kwa kadi ya **Confirm**.',
        paragraphs: [
          '**Panfilo.ai** kwenye Business hutumia **mgao wa shirika** (mipaka ya kikao na wiki kutoka mpango wa AI uliounganishwa na mpango wako wa Business **Passaport** / **Trip** / **VISA**), unaoshirikiwa na timu yenye `panfilo.use`. Mgao ukiisha, **kredit** zilizonunuliwa zinalipa.',
          '**Starter**, **Growth** na **Scale** **si** mipango ya shirika. Ni **vifurushi vya kredit** (USD) kuendelea kutumia **Panfilo.ai** baada ya mgao: **Starter** **2500** / **$5**, **Growth** **10000** / **$18**, **Scale** **30000** / **$49**. Nunua kwa bili (`billing.manage`) katika shirika **lililothibitishwa** ambalo tayari lina **mpango** hai.',
          'Msaidizi **anasoma** muktadha unaoruhusiwa na anapendekeza mabadiliko kwenye **kadi za Confirm** (rasimu ya kazi, bidhaa ya duka, kampeni ya Ads iliyounganishwa). Bila uthibitisho, **hachapishi** wala kutoza matangazo.',
          '**Kamwe haorodheshi wala kuamua kuhusu watu**. Takwimu za **hadhira** zinaonyesha tu vikundi vya **≥ 20**, vilivyozungushwa **chini hadi makumi** — kamwe orodha binafsi wala `journey_profiles`.',
        ],
        examples: [
          'Mgao ukiisha, unanunua **Growth** (**kredit 10000** kwa **$18**) na timu inaendelea kuzungumza kwenye pochi ile ile ya shirika — mpango unabaki **Passaport**, **Trip** au **VISA**, si “Growth”.',
          'Msaidizi anapendekeza **DRAFT** ya kazi: baada tu ya kugusa **Confirm** rasimu inahifadhiwa timu iikague.',
        ],
                tables: [
          {
            caption: 'Vifurushi vya kredit vya Panfilo.ai (si mipango)',
            head: ['Kifurushi', 'Kredit', 'Bei (USD)'],
            rows: [
              ['**Starter**', '**2500**', '**$5**'],
              ['**Growth**', '**10000**', '**$18**'],
              ['**Scale**', '**30000**', '**$49**'],
            ],
          },
        ],
        items: [
          'Eleza ombi kwa ukweli wa shirika, bila data nyeti za wateja.',
          'Thibitisha kadi kila wakati kabla ya kudhani kitu kimeundwa.',
          'Nunua kredit tu mgao wa wiki/kikao usipotosha.',
          'Tumia maarifa ya hadhira kama jumla zilizozungushwa, kamwe kama orodha ya majina.',
        ],
        alerts: [
          '**Panfilo.ai** **haorodheshi watu**. Ukihitaji kuamua kuhusu mgombeaji, tumia bomba la **kazi** na hukumu ya binadamu.',
          'Usichanganye **Starter** na **Passaport**: moja ni salio la mazungumzo; nyingine ni usajili unaofungua Business.',
        ],
      },
      {
        heading: 'Malipo ya mpango',
        quote: 'Uhamisho wa benki wenye rejea **HB-…** au kadi **HandyPay** yenye purpose **business_plan**.',
        paragraphs: [
          'Kulipa kwa **uhamisho wa benki**, unaomba mpango na unapata rejea kwa muundo **HB-…** (msimbo, jina kamili na wakati). Lipa kwa rejea hiyo na tuma uthibitisho katika usaidizi kwenye immitrip.com; msimamizi wa Business anaidhinisha na muda unaongezwa kwa ulichokuwa nacho.',
          'Kulipa kwa **kadi**, mtiririko unatumia **HandyPay** yenye purpose **business_plan** (swichi ya kadi ikiwa wazi kwa purpose hiyo). Bei inatoka kwenye hifadhidata — kivinjari hakibuni kiasi.',
          'Ombi moja tu la uhamisho linasubiri kwa wakati; maombi yasiyojibiwa yanaisha muda. Marejesho kamili au migogoro ya kadi inaweza kuondoa muda; hakuna kinachofuta wanachama wala maombi.',
        ],
        examples: [
          'Unachagua **Trip** (**$149** / **miezi 6**) → omba uhamisho → rejea **HB-…** → lipa na tuma uthibitisho → wafanyakazi wanaidhinisha → `paid_until` / `active_until` zinasonga **miezi 6**.',
          'Kwa kadi: checkout ya **HandyPay** (**business_plan**) → rudi `/plan` → uthibitisho na webhook hurekodi malipo **mara moja**.',
        ],
                tables: [
          {
            caption: 'Jinsi ya kulipa mpango',
            head: ['Njia', 'Jinsi', 'Inaanza lini'],
            rows: [
              ['**Uhamisho**', 'Rejea **HB-…** + uthibitisho kwenye support', 'Baada ya **idhinisho** la wafanyakazi'],
              ['**Kadi**', '**HandyPay** yenye purpose **business_plan**', 'Baada ya uthibitisho / webhook (**mara moja**)'],
            ],
          },
        ],
        items: [
          'Nakili rejea **HB-…** haswa kwenye uhamisho.',
          'Hifadhi uthibitisho hadi idhini ionekane kwenye shirika.',
          'Thibitisha una **billing.manage** kabla ya kuanza.',
          'Mpango ukiisha, sasisha — **kazi** zilizositishwa zinaweza kufunguliwa tena na mpango amilifu.',
        ],
      },
      {
        heading: 'Sheria usizozipuuza',
        quote: 'Jukwaa lililofungwa: **hakuna** maombi ya nje, **hakuna** kufuta historia mpango unapoisha, **hakuna** kuorodhesha watu kwa msaidizi.',
        paragraphs: [
          '**HIMMIH Business** lipo ili mashirika yafanye kazi **ndani** ya jukwaa: **kazi** na maombi kwenye immitrip.com, malipo yenye sheria wazi, na msaidizi wenye uthibitisho wa binadamu.',
          'Chukulia data za wagombeaji na wateja kwa kiwango cha chini kinachohitajika. **Talents** inaonyesha wasifu unaoweza kugunduliwa tu; hadhira ni jumla kubwa zilizozungushwa tu.',
          'Bidhaa bado ikiwa placeholder (**Passaporte** / **Formulários** / **Clientes** katika baadhi ya hali), usibuni uwezo — wasiliana kwa uaminifu na timu na wateja.',
        ],
        items: [
          'Heshimu kiwango cha **wanachama 10** na **kazi 10 OPEN**.',
          'Tumia **talent_apply** tu kwa maombi.',
          'Thibitisha kadi za **Panfilo.ai** kabla ya kutenda.',
          'Sasisha **mpango** kwa wakati ukihitaji kazi zilizo wazi.',
        ],
        alerts: [
          '**Udanganyifu** katika uthibitisho au uthibitisho wa malipo unaweza kufunga ufikiaji na kusababisha mapitio ya wafanyakazi.',
          '**Kamwe** usichapishe data za faragha za wagombeaji nje ya mtiririko wa jukwaa.',
        ],
      }
    ]),
  },
};

