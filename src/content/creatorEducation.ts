/**
 * Creator / specialist education — clear training for someone new to the hub.
 * Product numbers (companions gates) come from src/lib/specialistCompanions.ts.
 */

import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../lib/specialistCompanions';

export type CreatorEducationLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

export interface CreatorEducationSection {
  id: string;
  heading: string;
  /** Short professional takeaway shown as a citation under the theme title. */
  quote: string;
  paragraphs: string[];
  items?: string[];
  /**
   * Red warning lines (platform error tone). Use for trust / report / legal
   * liability alerts that must stay visible in every look.
   */
  alerts?: string[];
}

export interface CreatorEducationGuide {
  title: string;
  /** Large H1 under the page chrome — SEO primary title. */
  heroTitle: string;
  /** Meta description / Open Graph (plain text, no ** marks). */
  seoDescription: string;
  intro: string;
  themeLabel: string;
  searchPlaceholder: string;
  filterThemes: string;
  filterAll: string;
  emptySearch: string;
  sections: CreatorEducationSection[];
  ctaPanfilo: string;
  ctaBusiness: string;
  ctaAds: string;
  ctaServices: string;
  ctaSchedule: string;
}

const SECTION_IDS = [
  'start',
  'companions',
  'bookings',
  'platform',
  'services',
  'mentoring',
  'engagement',
  'article_recs',
  'external_videos',
  'rules',
  'panfilo',
  'business',
  'ads',
] as const;

function build(
  copy: Omit<CreatorEducationSection, 'id'>[],
): CreatorEducationSection[] {
  return SECTION_IDS.map((id, index) => ({ id, ...copy[index] }));
}

const COMPANIONS_SPECIALIST = SPECIALIST_MIN_COMPANIONS;
const COMPANIONS_SERVICES = SERVICE_CREATE_MIN_COMPANIONS;

export const CREATOR_EDUCATION: Record<CreatorEducationLang, CreatorEducationGuide> = {
  pt: {
    title: 'Formação de criador',
    heroTitle: 'Formação para CRIADORES DA HIMMIH TRIP.',
    seoDescription: 'Formação para criadores da HIMMIH TRIP: companheiros, chats de comunidade, marcações, serviços, engajamento, recomendações de artigos, vídeos do YouTube e regras — guia claro para especialistas.',
    intro: 'Guia prático do painel de especialista: **companheiros**, **chats de comunidade**, **marcações**, **serviços**, **horários**, **mentorias**, **engajamento**, **recomendações de artigos**, **vídeos do YouTube** e regras. Escrito para quem começa — leitura clara, passos concretos, sem jargão desnecessário.',
    themeLabel: 'Tema',
    searchPlaceholder: 'Pesquisar na formação…',
    filterThemes: 'Temas da formação',
    filterAll: 'Todos os temas',
    emptySearch: 'Nenhum tema corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
    ctaPanfilo: 'Abrir a página do **Panfilo.ai**',
    ctaBusiness: 'Abrir **HIMMIH Business**',
    ctaAds: 'Abrir **HIMMIH Ads**',
    ctaServices: 'Ir a **Serviços**',
    ctaSchedule: 'Ir a Horário',
    sections: build([
      {
        heading: 'Por onde começar',
        quote: 'Primeiro a **confiança** do perfil; depois o ritmo de publicação; só então a monetização.',
        paragraphs: [
          'O painel junta o dia a dia de um especialista: publicar, responder, receber **marcações** e ver o que está a funcionar.',
          'Não precisas de dominar tudo no primeiro dia. Trata cada tema deste guia como uma aula curta — completa uma, pratica, e passa à seguinte.',
          'A **Visão geral** é o teu mapa: semana, análises, comunidade, **serviços** e monetização. Usa-a para decidir o próximo passo, não para comparar números com outras pessoas.',
          'Se a página ainda não está **verificada**, prioriza identidade verdadeira, foto clara e descrição honesta do que fazes — a **verificação** abre ferramentas como o **Modo Panfilo.ai**.',
        ],
        items: [
          'Confirma que a **página de especialista** está activa.',
          'Completa nome, foto e cartaz: é a primeira impressão antes de qualquer marcação.',
          'Publica com regularidade e responde com clareza.',
          'Marca na **agenda** 15 minutos por dia só para **comentários** e pedidos pendentes.',
          'Guarda este guia e volta a ele quando mudares de fase (**companheiros** → **serviços** → **mentorias**).',
        ],
      },
      {
        heading: 'Alcançar mais **companheiros**',
        quote: '**Companheiros** crescem com **confiança** e conversa real — nunca com atalhos.',
        paragraphs: [
          `Na **HIMMIH TRIP**, “**companheiros**” são pessoas que te acompanham. Precisas de pelo menos ${COMPANIONS_SPECIALIST} para registar a **página de especialista**, e de ${COMPANIONS_SERVICES} para criares **serviços**.`,
          'O crescimento sustentável vem de conteúdo útil (vistos, estudos, trabalho, família), presença constante e resposta aos **comentários**.',
          'Participa com força nos **chats de comunidade** que forem o teu alvo: responde dúvidas, apoia e mostra o teu trabalho com respeito. Assim ganhas **confiança**, geras **segurança** e somas **companheiros** — e qualquer um pode solicitar os teus **serviços** com facilidade.',
          'Quem sente que foi ouvido acompanha-te com mais facilidade. Um post forte sem conversa depois perde força; um post simples com respostas claras cria hábito.',
          'Partilha a página pública e o teu trabalho. Nunca peças dados sensíveis, dinheiro antecipado ou “seguir” em troca de promessas vagas.',
        ],
        items: [
          'Escolhe os **chats de comunidade** do teu público-alvo e entra todos os dias com respostas úteis.',
          'Publica posts e **Shorts** que resolvam dúvidas reais do teu público.',
          'Responde aos **comentários** desta semana (estão em Comunidade no painel).',
          'Mantém histórias e publicações regulares; o painel mostra metas simples.',
          'Explica no perfil o tipo de ajuda que dás e o que não fazes.',
          'Evita engodos: números inflados sem valor destroem a **confiança** a médio prazo.',
        ],
        alerts: [
          'Evita sempre que possível passar **má impressão** ou **desconfiança**. Os membros podem **denunciar** e isso prejudica a tua conta. Em casos graves — **assédio**, abuso de **serviços** ou **ameaças** — podes ser localizado e **responder criminalmente**. A **HIMMIH** tem controlo de tudo. O melhor é trabalhar, apoiar e gerar **receitas** — é o que importa.',
        ],
      },
      {
        heading: 'Alcançar mais **marcações**',
        quote: 'Uma marcação clara (serviço + preço + horário) reduz a hesitação do membro.',
        paragraphs: [
          'Uma marcação acontece quando um membro escolhe um serviço teu e um horário livre.',
          'Quanto mais claros forem o título, a descrição, a duração, o preço e a disponibilidade, mais fácil é marcar.',
          '**Marcações** aprovadas e concluídas são o sinal mais forte de que o teu trabalho serve pessoas reais.',
          'A demora a responder a pedidos pendentes esfria a decisão: trata a **Agenda** como caixa de entrada profissional.',
        ],
        items: [
          'Cria **serviços** fáceis de perceber (o que inclui e o que fica de fora).',
          'Mantém o horário semanal actualizado: buracos e bloqueios claros.',
          'Responde rápido aos pedidos na **Agenda**.',
          'Depois da sessão, pede uma **avaliação** com respeito — avaliações boas ajudam a próxima marcação.',
          'Se precisares de pausar, pausa o serviço em vez de deixar **horários** fantasma.',
        ],
      },
      {
        heading: 'Usar a plataforma como criador ou especialista',
        quote: 'Criador publica; especialista acrescenta **serviços**, **agenda** e responsabilidade profissional.',
        paragraphs: [
          'Como criador, publicas no feed, em **Shorts** e em histórias. Como especialista, acrescentas **serviços**, **agenda**, **Finanças** e o **Modo Panfilo.ai** (**página verificada**).',
          'O painel resume a semana: análises, conteúdo, comunidade, **serviços** e monetização.',
          'Trata o conteúdo e o serviço como o mesmo negócio: o post educa; o serviço aprofunda; a marcação entrega.',
          '**Finanças** e preços devem ser honestos e estáveis. Mudanças bruscas sem explicação geram desconfiança.',
        ],
        items: [
          'Análises: visualizações, interação e **companheiros** ao longo do tempo.',
          'Conteúdo: última publicação e ritmo da semana.',
          'Comunidade: **comentários** sem resposta desta semana.',
          '**Serviços** e **Agenda**: o que está marcado e o que falta aprovar.',
          '**Modo Panfilo.ai**: só com **verificação** — define se recebes pedidos e quantos.',
        ],
      },
      {
        heading: '**Serviços** e **horários**',
        quote: 'Um calendário limpo vale mais do que dez **serviços** confusos.',
        paragraphs: [
          'Um serviço é a oferta que o membro reserva (consulta, revisão de documento, sessão de vídeo, etc.).',
          'O horário é um calendário semanal único partilhado por todos os teus **serviços**.',
          `Só podes criar **serviços** depois de teres pelo menos ${COMPANIONS_SERVICES} **companheiros**. Até lá, prepara o perfil e o conteúdo.`,
          'Define duração, preço, moeda e se a confirmação é automática ou manual. Se o serviço admite vídeo **face a face**, diz-o com clareza na descrição.',
        ],
        items: [
          'Escreve o que o membro deve trazer e o que não está incluído.',
          'Pausa um serviço se precisares de parar novas **marcações** sem o apagar.',
          'Não removas um serviço com **marcações** futuras: cancela ou conclui primeiro.',
          'Revê o horário no início de cada semana.',
          'Alinha o fuso e a duração com a realidade do teu dia — faltas repetidas custam a página.',
        ],
      },
      {
        heading: '**Mentorias** online (chat e vídeo **face a face**)',
        quote: 'A sala de vídeo é para **marcações** aprovadas; o contrato profissional continua a ser teu.',
        paragraphs: [
          'Podes ajudar por mensagem e, quando o serviço e a marcação o permitem, por chamada de vídeo dentro da **HIMMIH TRIP**.',
          'A sala de vídeo da plataforma é para **marcações** aprovadas em modo vídeo.',
          'O pagamento combina-se contigo e com o membro; a plataforma liga as pessoas, não substitui o teu acordo profissional.',
          'Mantém a conversa profissional: não peças palavras-passe, códigos bancários nem documentos fora do fluxo seguro.',
        ],
        items: [
          'Explica no serviço o que está incluído (duração, materiais, limites).',
          'Só entra na chamada quando a marcação está aprovada e no horário combinado.',
          'Se não puderes comparecer, avisa cedo e reagenda.',
          'Resume no fim os próximos passos por escrito, com clareza.',
          'Nunca partilhes dados de um cliente noutro canal sem necessidade e consentimento.',
        ],
        alerts: [
          'Nas mentorias e no chat, evita qualquer atitude que gere **desconfiança**. **Denúncias** afectam a conta; **assédio**, abuso de **serviços** e **ameaças** podem ter **consequências criminais** — a **HIMMIH** tem controlo de tudo. Foca-te em apoiar bem e gerar **receitas** com trabalho sério.',
        ],
      },
      {
        heading: '**Engajamento** e a importância dos **comentários**',
        quote: 'Um comentário respondido convida a próxima pergunta — e muitas vezes uma marcação.',
        paragraphs: [
          '**Engajamento** é a soma de likes, **comentários**, partilhas e visualizações. Não é um concurso de vaidade: é prova de que o conteúdo ajuda alguém.',
          'Responder a **comentários** multiplica o alcance: as pessoas voltam a quem conversa. Um comentário ignorado esfria a conversa.',
          'Nos **chats de comunidade** do teu alvo, participa de forma forte e constante: ajuda sem pressão, explica com clareza e mostra que és de confiança. Essa presença gera **segurança**, mais **companheiros** e pedidos de **serviço** naturais.',
          'Prioriza os **comentários** sem resposta desta semana (Comunidade no painel). Responde com respeito, mesmo a dúvidas simples.',
          'Podes convidar à consulta certa sem pressão: “posso ajudar-te nisto numa sessão” funciona melhor do que spam.',
        ],
        items: [
          'Reserva tempo diário só para **comentários** e para os **chats de comunidade** do teu público.',
          'Não uses **comentários** nem chats para insultos, spam ou dados privados de terceiros.',
          'Quando a dúvida for complexa, aponta para o serviço adequado.',
          'Agradece feedback útil — reforça o hábito de quem pergunta.',
          'Mede qualidade: conversas que terminam em marcação importam mais do que likes soltos.',
        ],
        alerts: [
          'Má impressão e desconfiança destroem o teu trabalho. Evita-as sempre que possível: **denúncias** prejudicam a conta; **assédio**, abuso de **serviços** e **ameaças** podem levar a **responsabilidade criminal** — a **HIMMIH** tem controlo de tudo. Trabalha, apoia e gera **receitas**: é o que importa.',
        ],
      },
      {
        heading: 'Crescer rápido com **artigos recomendados**',
        quote: 'Cada **Sim** num artigo teu abre o teu perfil, posts e Shorts aos companheiros e acompanhados de quem recomendou.',
        paragraphs: [
          'Nos teus artigos, a plataforma pergunta no topo e no fim: **“Recomendas este conteúdo?”** com **Sim** ou **Não**.',
          'Quanto mais leitores disserem **Sim**, mais os **companheiros** e **acompanhados** dessas pessoas veem os teus artigos, posts, Shorts e perfil nos feeds — é assim que sobes ao topo de muita gente, de forma orgânica.',
          'As **avaliações** que os clientes deixam na tua página **restringem** esse impulso: mesmo com muitos **Sim**, uma média fraca de avaliações corta o alcance. Cuida do serviço e das avaliações com o mesmo cuidado que das publicações.',
          'Escreve artigos úteis e honestos; o pedido de recomendação já está no leitor. Não cries atalhos nem peças votos em troca de nada fora das regras.',
        ],
        items: [
          'Publica artigos claros sobre o que realmente sabes ajudar.',
          'Responde a quem comenta o artigo — a conversa gera mais leituras e mais **Sim**.',
          'Mantém **avaliações** de clientes sólidas: elas protegem ou limitam as recomendações.',
          'Combina artigos com posts, Shorts e **vídeos do YouTube**: o impulso social espalha todo o teu conteúdo.',
          'Lê esta formação e mede no painel o que cresce depois de cada artigo forte.',
        ],
      },
      {
        heading: 'Publicar **vídeos do YouTube** e crescer em duas plataformas',
        quote: 'Ligar o canal ao feed é um **diferencial** da **HIMMIH TRIP**: elevas **visualizações** no **YouTube** enquanto cresces aqui. Não encontrarás este modelo noutro espaço social.',
        paragraphs: [
          'Na **HIMMIH TRIP** não envias o ficheiro do vídeo: publicas o **link** de um vídeo do **YouTube** que já está no teu canal. Os membros vêem-no no feed; o conteúdo continua disponível no **YouTube**. Assim cresces em **duas plataformas** com um só trabalho criativo.',
          'Como publicar: abre **Criar Publicação**. No compositor, escolhe o tipo **Vídeo**. Cola o link obtido no botão **Partilhar** do vídeo no **YouTube** e confirma a pré-visualização. Escreve o **título** (obrigatório) e, se quiseres, a descrição. Preenche as **hashtags** e a **frase de direção** — ambas obrigatórias, para os Paths mostrarem o vídeo a quem procura o tema. Escolhe grupos se fizer sentido e toca em **Publicar**. Depois de publicada, uma publicação de vídeo **não pode ser editada**.',
          'Conteúdo útil e bem feito traz muitas **visualizações no YouTube a partir da HIMMIH TRIP**: cada reprodução e cada conversa no feed enviam atenção para o teu canal. Cuida do título, da clareza e da utilidade — a **confiança** e os **ganhos** sobem aqui e fora. A **HIMMIH TRIP** é o melhor lugar para crescer com a tua **criatividade**.',
        ],
        items: [
          'No compositor, escolhe **Vídeo** e cola apenas links válidos do **YouTube**; a pré-visualização confirma que o link está correcto.',
          'Preenche **título**, **hashtags** e **frase de direção** antes de **Publicar** — sem isso a plataforma não aceita o vídeo.',
          'Alinha o título com o que o vídeo no canal realmente entrega: a **confiança** atravessa as duas plataformas.',
          'Responde aos **comentários** no feed: a conversa na **HIMMIH TRIP** reforça quem te segue também no **YouTube**.',
          'Trata cada vídeo como conteúdo sólido: qualidade estável multiplica as **visualizações** no **YouTube** que nascem aqui.',
          'Combina vídeos com posts, Shorts e artigos; mede no painel o que cresce depois de cada publicação.',
        ],
      },
      {
        heading: 'Regras para não seres **banido** ou **restringido**',
        quote: 'Promete só o que a plataforma e a tua ética profissional permitem cumprir.',
        paragraphs: [
          'A plataforma protege membros e especialistas. Quebras graves (fraude, assédio, spam, conteúdo ilegal, burla) podem restringir a página ou banir a conta.',
          'Não prometas vistos, não finjas ser autoridade, não peças pagamentos escondidos dentro do chat da plataforma.',
          'Mantém a página e o conteúdo verdadeiros: identidade, preços e o que o serviço inclui.',
          'Trata dados de clientes com cuidado: só o necessário, só nos sítios certos da plataforma.',
        ],
        items: [
          'Não publiques conteúdo ilegal, ódio, spam ou material sexual envolvendo menores.',
          'Não contornes bloqueios, denúncias ou decisões de moderação.',
          'Se a página for desactivada ou rejeitada, lê a mensagem da equipa e corrige o que pedirem.',
          'Documenta acordos importantes com o cliente de forma clara.',
          'Em dúvida, escolhe a opção mais transparente — a **confiança** é o activo principal.',
        ],
        alerts: [
          'Evita sempre **má impressão** e **desconfiança**: membros podem **denunciar** e prejudicar a tua conta. Em casos graves — **assédio**, abuso de **serviços**, **ameaças** — podes ser localizado facilmente e **responder criminalmente**. A **HIMMIH** tem controlo de tudo. O melhor a fazer é trabalhar, apoiar e gerar **receitas** — é o que importa.',
        ],
      },
      {
        heading: 'Preparar o processo de um cliente com o **Panfilo.ai**',
        quote: 'Tu orientas o humano; o **Panfilo.ai** ajuda o membro a preparar o processo em paralelo.',
        paragraphs: [
          'Como especialista, podes orientar o cliente e, em paralelo, o membro pode preparar o próprio processo com o **Panfilo.ai** — plano, documentos, entrevistas e pedidos de proposta a especialistas verificados.',
          'O **Modo Panfilo.ai** (no teu painel) deixa o **Panfilo.ai** pedir-te **propostas** quando um membro precisa de ajuda humana.',
          'Só está disponível com **página verificada**; tu defines se recebes pedidos e quantos.',
          'Quando receberes um pedido, responde com proposta clara: âmbito, prazo e preço. Nunca peças palavras-passe nem pagamentos dentro da conversa do **Panfilo.ai**.',
        ],
        items: [
          'Abre a página do **Panfilo.ai** para perceber o que o membro já conhece.',
          'Mantém **propostas** honestas e alinhadas com o teu serviço real.',
          'O pagamento combina-se como no resto das **marcações**.',
          'Se pedirem ajuste, responde com clareza e prazos realistas.',
          'Usa o **Modo Panfilo.ai** só quando tens capacidade de cumprir.',
        ],
      },
      {
        heading: '**HIMMIH Business**',
        quote: 'Organizações, equipa e Talentos vivem no Business — com início de sessão próprio.',
        paragraphs: [
          'O **HIMMIH Business** é o espaço das organizações: planos, equipa, Talentos (empregos), **Panfilo.ai** para empresas e loja.',
          'Se representas uma organização, pode interessar-te abrir o Business a partir daqui.',
          'A sessão passa por um início de sessão dedicado (não partilha o cookie do site social).',
          'Planos e permissões decidem o que a equipa pode fazer — convites, vagas e ferramentas avançadas seguem as regras do Business.',
        ],
        items: [
          'Usa o botão abaixo só se fores o contacto certo da organização.',
          'Não mistures a página pessoal de especialista com a conta da organização.',
          'Lê as políticas internas da tua organização antes de publicar vagas.',
          'O **Panfilo.ai** para empresas gasta a margem da organização, não a tua pessoal.',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        quote: 'Anúncios ampliam alcance; as políticas da plataforma definem o que pode ser promovido.',
        paragraphs: [
          'O **HIMMIH Ads** é o gestor de anúncios da plataforma para campanhas que respeitam as políticas de publicidade da **HIMMIH TRIP**.',
          'Há regras mais estritas em temas sensíveis — lê-as antes de investir.',
          'Se quiseres alcançar mais pessoas com anúncios, abre o Ads pelo botão abaixo. O início de sessão é próprio do Ads.',
          'Um bom anúncio reforça conteúdo e **serviços** honestos; não substitui **confiança** nem conversa nos **comentários**.',
        ],
        items: [
          'Começa com um objectivo claro (visitas à página, **marcações**, reconhecimento).',
          'Alinha a criativo com o que o teu perfil realmente oferece.',
          'Monitoriza resultados e pausa o que não servir o membro.',
          'Nunca uses anúncios para promessas proibidas pelas regras da plataforma.',
        ],
      },
    ]),
  },

  en: {
    title: 'Creator education',
    heroTitle: 'Training for HIMMIH TRIP CREATORS.',
    seoDescription: 'Creator training on HIMMIH TRIP: companions, community chats, bookings, services, engagement, article recommendations, YouTube videos and rules — a clear guide for specialists.',
    intro: 'A practical guide to the specialist hub: **companions**, **community chats**, **bookings**, **services**, **schedule**, **mentoring**, **engagement**, **article recommendations**, **YouTube videos** and rules. Written for beginners — clear reading, concrete steps, no needless jargon.',
    themeLabel: 'Theme',
    searchPlaceholder: 'Search this guide…',
    filterThemes: 'Guide themes',
    filterAll: 'All themes',
    emptySearch: 'No theme matches your search. Try other words or clear the filter.',
    ctaPanfilo: 'Open the **Panfilo.ai** page',
    ctaBusiness: 'Open **HIMMIH Business**',
    ctaAds: 'Open **HIMMIH Ads**',
    ctaServices: 'Go to **Services**',
    ctaSchedule: 'Go to **Schedule**',
    sections: build([
      {
        heading: 'Where to start',
        quote: '**Trust** in the profile first; publishing rhythm next; monetisation only after that.',
        paragraphs: [
          'The hub brings together a specialist’s day: publish, reply, take **bookings** and see what works.',
          'You do not need everything on day one. Treat each theme as a short lesson — finish one, practise, then move on.',
          'Overview is your map: week, analytics, community, **services** and monetisation. Use it to choose the next step, not to compare vanity numbers.',
          'If your page is not **verified** yet, prioritise a true identity, a clear photo and an honest description — **verification** unlocks tools such as **Panfilo.ai Mode**.',
        ],
        items: [
          'Make sure your **specialist page** is active.',
          'Complete name, photo and cover: first impression before any booking.',
          'Publish regularly and reply clearly.',
          'Block 15 minutes a day for **comments** and pending requests.',
          'Return to this guide when you change stage (**companions** → **services** → **mentoring**).',
        ],
      },
      {
        heading: 'Reach more **companions**',
        quote: '**Companions** grow from **trust** and real conversation — never from shortcuts.',
        paragraphs: [
          `On **HIMMIH TRIP**, “**companions**” are people who accompany you. You need at least ${COMPANIONS_SPECIALIST} to register a **specialist page**, and ${COMPANIONS_SERVICES} to create **services**.`,
          'Sustainable growth comes from useful content, steady presence and replies to **comments**.',
          'Take a strong part in the **community chats** that match your audience: answer questions, support people and show your work with respect. That builds **trust**, creates **safety** and adds **companions** — so anyone can request your **services** easily.',
          'People who feel heard are more likely to accompany you. A strong post without conversation fades; a simple post with clear replies builds habit.',
          'Share your public page and your work. Never trade sensitive data, upfront cash or vague promises for follows.',
        ],
        items: [
          'Pick the **community chats** for your target audience and show up every day with useful replies.',
          'Publish posts and **Shorts** that answer real questions.',
          'Reply to this week’s **comments** (Community on the hub).',
          'Keep a steady rhythm of stories and posts.',
          'State in your profile what help you give — and what you do not.',
          'Avoid gimmicks: inflated numbers without value destroy **trust**.',
        ],
        alerts: [
          'Avoid giving a **bad impression** or raising **distrust** whenever you can. Members can **report** you and that harms your account. In serious cases — **harassment**, abuse of **services** or **threats** — you can be located and face **criminal liability**. **HIMMIH** has control of everything on the platform. The best path is to work, support people and earn **revenue** — that is what matters.',
        ],
      },
      {
        heading: 'Reach more **bookings**',
        quote: 'A clear booking (service + price + slot) reduces hesitation.',
        paragraphs: [
          'A booking happens when a member picks one of your **services** and an open slot.',
          'Clear title, description, duration, price and availability make booking easier.',
          'Approved and completed **bookings** are the strongest signal that your work helps real people.',
          'Slow answers to pending requests cool the decision — treat **Agenda** as a professional inbox.',
        ],
        items: [
          'Create **services** that are easy to understand (what is in and out).',
          'Keep the weekly **schedule** updated.',
          'Answer **Agenda** requests quickly.',
          'After a session, kindly invite a review.',
          'If you need a break, pause the service instead of leaving ghost slots.',
        ],
      },
      {
        heading: 'Using the platform as a creator or specialist',
        quote: 'Creators publish; specialists add **services**, **schedule** and professional responsibility.',
        paragraphs: [
          'As a creator you publish to the feed, **Shorts** and stories. As a specialist you also add **services**, **schedule**, **Finance** and **Panfilo.ai Mode** (**verified** pages).',
          'The hub summarises the week: analytics, content, community, **services** and monetisation.',
          'Treat content and service as one business: the post teaches; the service deepens; the booking delivers.',
          'Keep prices honest and stable. Sudden unexplained changes create distrust.',
        ],
        items: [
          'Analytics: views, **engagement** and **companions** over time.',
          'Content: latest post and this week’s pace.',
          'Community: unanswered **comments** this week.',
          '**Services** and **Agenda**: booked and still pending.',
          '**Panfilo.ai Mode**: **verified** only — you choose whether to receive requests.',
        ],
      },
      {
        heading: '**Services** and **schedule**',
        quote: 'A clean calendar beats ten confusing **services**.',
        paragraphs: [
          'A service is what the member books (consultation, document review, video session, and so on).',
          'The **schedule** is one weekly calendar shared by all your **services**.',
          `You can create **services** only after you have at least ${COMPANIONS_SERVICES} **companions**. Until then, build profile and content.`,
          'Set duration, price, currency and automatic or manual confirmation. If **face-to-face** video is offered, say so clearly.',
        ],
        items: [
          'Write what to bring and what is not included.',
          'Pause a service to stop new **bookings** without deleting it.',
          'Do not remove a service with upcoming **bookings** — cancel or complete first.',
          'Review the **schedule** at the start of each week.',
          'Align timezone and duration with your real day — repeated no-shows cost the page.',
        ],
      },
      {
        heading: 'Online **mentoring** (chat and **face-to-face** video)',
        quote: 'The video room is for approved **bookings**; your professional agreement remains yours.',
        paragraphs: [
          'You can help by message and, when the service and booking allow it, by video call inside **HIMMIH TRIP**.',
          'The platform video room is for approved video **bookings**.',
          'Payment is agreed between you and the member; **HIMMIH TRIP** connects people — it does not replace your professional agreement.',
          'Stay professional: never ask for passwords, bank codes or documents outside safe flows.',
        ],
        items: [
          'State what is included (length, materials, limits).',
          'Join only when the booking is approved and on time.',
          'If you cannot attend, say so early and reschedule.',
          'End with clear next steps in writing.',
          'Never share a client’s data on another channel without need and consent.',
        ],
        alerts: [
          'In mentoring and chat, avoid anything that creates **distrust**. **Reports** hurt the account; **harassment**, abuse of **services** and **threats** can bring **criminal consequences** — **HIMMIH** has control of everything. Focus on solid support and earning **revenue** through serious work.',
        ],
      },
      {
        heading: '**Engagement** and why **comments** matter',
        quote: 'A replied comment invites the next question — and often a booking.',
        paragraphs: [
          '**Engagement** is likes, **comments**, shares and views. It is not a vanity contest — it shows that content helps someone.',
          'Replying multiplies reach: people return to creators who converse. An ignored comment cools the thread.',
          'In the **community chats** for your audience, participate strongly and often: help without pressure, explain clearly and show you are trustworthy. That presence builds **safety**, more **companions** and natural **service** requests.',
          'Prioritise this week’s unanswered **comments** (Community on the hub). Reply with respect, even to simple questions.',
          'You can invite the right consultation without pressure: “I can help with this in a session” beats spam.',
        ],
        items: [
          'Reserve daily time for **comments** and for the **community chats** of your audience.',
          'Do not use **comments** or chats for insults, spam or third-party private data.',
          'When the question is complex, point to the right service.',
          'Thank useful feedback — it reinforces asking.',
          'Measure quality: conversations that become **bookings** matter more than lone likes.',
        ],
        alerts: [
          'A bad impression and distrust destroy your work. Avoid them whenever you can: **reports** harm the account; **harassment**, abuse of **services** and **threats** can lead to **criminal liability** — **HIMMIH** has control of everything. Work, support people and earn **revenue**: that is what matters.',
        ],
      },
      {
        heading: 'Grow fast with **recommended articles**',
        quote: 'Every **Yes** on your article opens your profile, posts and Shorts to the companions and people accompanied by whoever recommended you.',
        paragraphs: [
          'On your articles, the platform asks at the top and at the end: **“Do you recommend this content?”** with **Yes** or **No**.',
          'The more readers say **Yes**, the more those people’s **companions** and **accompanied** contacts see your articles, posts, Shorts and profile in their feeds — that is how you rise for many people, organically.',
          '**Client ratings** on your page **restrict** that boost: even with many **Yes** votes, a weak average rating cuts reach. Care for service and ratings as carefully as for publishing.',
          'Write useful, honest articles; the recommendation ask is already in the reader. Do not create shortcuts or trade votes outside the rules.',
        ],
        items: [
          'Publish clear articles about what you truly help with.',
          'Reply to article comments — conversation brings more reads and more **Yes**.',
          'Keep solid client **ratings**: they protect or limit recommendations.',
          'Pair articles with posts, Shorts and **YouTube videos**: the social boost spreads all your content.',
          'Read this guide and watch the hub after each strong article.',
        ],
      },
      {
        heading: 'Publish **YouTube videos** and grow on two platforms',
        quote: 'Connecting your channel to the feed is a **HIMMIH TRIP** **differentiator**: you raise **YouTube** views while you grow here. You will not find this model on another social space.',
        paragraphs: [
          'On **HIMMIH TRIP** you do not upload the video file. You publish the **link** of a **YouTube** video that is already on your channel. Members watch it in the feed; the content remains available on **YouTube**. You grow on **two platforms** with one creative effort.',
          'How to publish: open **Create Post**. In the composer, choose the **Video** type. Paste the link from the video’s **Share** button on **YouTube** and confirm the preview. Write the **title** (required) and, if you wish, a description. Fill in **hashtags** and the **route phrase** — both required, so Paths can show the video to people searching that theme. Pick groups if useful, then tap **Post**. After it is published, a video post **cannot be edited**.',
          'Useful, well-made content brings many **YouTube views from HIMMIH TRIP**: every play and every conversation in the feed sends attention to your channel. Care for title, clarity and usefulness — **trust** and **earnings** rise here and outside. **HIMMIH TRIP** is the best place to grow with your **creativity**.',
        ],
        items: [
          'In the composer, choose **Video** and paste only valid **YouTube** links; the preview confirms the link is correct.',
          'Complete **title**, **hashtags** and **route phrase** before you **Post** — without them the platform will not accept the video.',
          'Align the title with what the video on your channel actually delivers: **trust** crosses both platforms.',
          'Reply to **comments** in the feed: conversation on **HIMMIH TRIP** strengthens people who also follow you on **YouTube**.',
          'Treat each video as solid content: steady quality multiplies the **YouTube** **views** that start here.',
          'Combine videos with posts, Shorts and articles; watch the hub after each publication.',
        ],
      },
      {
        heading: 'Rules so you are not **banned** or **restricted**',
        quote: 'Promise only what the platform and your professional ethics let you deliver.',
        paragraphs: [
          'The platform protects members and specialists. Serious breaches (fraud, harassment, spam, illegal content, scams) can restrict the page or ban the account.',
          'Do not promise visas, impersonate authorities, or ask for hidden payments inside platform chat.',
          'Keep page and content truthful: identity, prices and what the service includes.',
          'Handle client data carefully: only what is needed, only in the right places on the platform.',
        ],
        items: [
          'Do not publish illegal content, hate, spam or sexual material involving minors.',
          'Do not bypass blocks, reports or moderation decisions.',
          'If the page is deactivated or rejected, read the team message and fix what they ask.',
          'Document important client agreements clearly.',
          'When unsure, choose the most transparent option — **trust** is the main asset.',
        ],
        alerts: [
          'Always avoid a **bad impression** and **distrust**: members can **report** you and harm your account. In serious cases — **harassment**, abuse of **services**, **threats** — you can be located easily and face **criminal liability**. **HIMMIH** has control of everything. The best thing to do is work, support people and earn **revenue** — that is what matters.',
        ],
      },
      {
        heading: 'Preparing a client’s process with **Panfilo.ai**',
        quote: 'You guide the human; **Panfilo.ai** helps the member prepare the process in parallel.',
        paragraphs: [
          'As a specialist you can guide the client while the member prepares their own process with **Panfilo.ai** — plan, documents, interviews and proposal requests to **verified** specialists.',
          '**Panfilo.ai Mode** (on your hub) lets **Panfilo.ai** ask you for **proposals** when a member needs human help.',
          'It requires a **verified page**; you choose whether to receive requests and how many.',
          'When a request arrives, answer with a clear proposal: scope, timeline and price. Never ask for passwords or payments inside the **Panfilo.ai** chat.',
        ],
        items: [
          'Open the **Panfilo.ai** page to see what the member already knows.',
          'Keep **proposals** honest and aligned with your real service.',
          'Payment is agreed like other **bookings**.',
          'If they ask for an adjustment, reply with clarity and realistic timelines.',
          'Use **Panfilo.ai Mode** only when you can deliver.',
        ],
      },
      {
        heading: '**HIMMIH Business**',
        quote: 'Organisations, teams and Talent live in Business — with its own sign-in.',
        paragraphs: [
          '**HIMMIH Business** is the space for organisations: plans, team, Talent (jobs), **Panfilo.ai** for business and shop.',
          'If you represent an organisation, you may want to open Business from here.',
          'Sign-in uses a dedicated handoff (it does not share the social site cookie).',
          'Plans and permissions decide what the team can do — invites, openings and advanced tools follow Business rules.',
        ],
        items: [
          'Use the button below only if you are the right organisation contact.',
          'Do not mix your personal **specialist page** with the organisation account.',
          'Read your organisation’s policies before posting jobs.',
          '**Panfilo.ai** for business spends the organisation’s allowance, not your personal one.',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        quote: 'Ads widen reach; platform policies decide what may be promoted.',
        paragraphs: [
          '**HIMMIH Ads** is the platform’s ad manager for campaigns that follow **HIMMIH TRIP** advertising policies.',
          'Stricter rules apply to sensitive topics — read them before you spend.',
          'To reach more people with ads, open Ads with the button below. Ads uses its own sign-in.',
          'A good ad reinforces honest content and **services**; it does not replace **trust** or comment conversation.',
        ],
        items: [
          'Start with a clear goal (page visits, **bookings**, recognition).',
          'Align creative with what your profile actually offers.',
          'Watch results and pause what does not serve the member.',
          'Never use ads for promises forbidden by platform rules.',
        ],
      },
    ]),
  },

  es: {
    title: 'Formación de creador',
    heroTitle: 'Formación para CREADORES DE HIMMIH TRIP.',
    seoDescription: 'Formación para creadores de HIMMIH TRIP: compañeros, chats de comunidad, citas, servicios, interacción, recomendaciones de artículos, vídeos de YouTube y reglas — guía clara para especialistas.',
    intro: 'Guía práctica del panel de especialista: **compañeros**, **citas**, **servicios**, **horario**, **mentorías**, **interacción**, **recomendaciones de artículos**, **vídeos de YouTube** y reglas. Pensada para quien empieza — lectura clara, pasos concretos, sin jerga innecesaria.',
    themeLabel: 'Tema',
    searchPlaceholder: 'Buscar en la formación…',
    filterThemes: 'Temas de la formación',
    filterAll: 'Todos los temas',
    emptySearch: 'Ningún tema coincide con la búsqueda. Prueba otras palabras o limpia el filtro.',
    ctaPanfilo: 'Abrir la página de **Panfilo.ai**',
    ctaBusiness: 'Abrir **HIMMIH Business**',
    ctaAds: 'Abrir **HIMMIH Ads**',
    ctaServices: 'Ir a **Servicios**',
    ctaSchedule: 'Ir a **Horario**',
    sections: build([
      {
        heading: 'Por dónde empezar',
        quote: 'Primero la **confianza** del perfil; después el ritmo de publicación; solo entonces la monetización.',
        paragraphs: [
          'El panel reúne el día a día de un especialista: publicar, responder, recibir **citas** y ver qué funciona.',
          'No hace falta saberlo todo el primer día. Trata cada tema como una clase breve: termina una, practica y sigue.',
          'La visión general es tu mapa: semana, análisis, comunidad, **servicios** y monetización. Úsala para decidir el siguiente paso, no para comparar vanidad.',
          'Si la página aún no está **verificada**, prioriza identidad verdadera, foto clara y descripción honesta: la **verificación** abre herramientas como el **Modo Panfilo.ai**.',
        ],
        items: [
          'Confirma que tu **página de especialista** está activa.',
          'Completa nombre, foto y portada: primera impresión antes de cualquier cita.',
          'Publica con regularidad y responde con claridad.',
          'Reserva 15 minutos al día solo para **comentarios** y pedidos pendientes.',
          'Vuelve a esta guía cuando cambies de etapa (**compañeros** → **servicios** → **mentorías**).',
        ],
      },
      {
        heading: 'Conseguir más **compañeros**',
        quote: 'Los **compañeros** crecen con **confianza** y conversación real — nunca con atajos.',
        paragraphs: [
          `En **HIMMIH TRIP**, los “**compañeros**” te acompañan. Necesitas al menos ${COMPANIONS_SPECIALIST} para registrar la **página de especialista** y ${COMPANIONS_SERVICES} para crear **servicios**.`,
          'El crecimiento sostenible viene de contenido útil, presencia constante y respuesta a **comentarios**.',
          'Participa con fuerza en los **chats de comunidad** de tu público objetivo: responde dudas, apoya y muestra tu trabajo con respeto. Así ganas **confianza**, generas **seguridad** y sumas **compañeros** — y cualquiera puede solicitar tus **servicios** con facilidad.',
          'Quien se siente oído te acompaña con más facilidad. Un post fuerte sin conversación pierde fuerza; uno simple con respuestas claras crea hábito.',
          'Comparte tu página pública y tu trabajo. Nunca pidas datos sensibles, dinero por adelantado o promesas vagas a cambio de seguir.',
        ],
        items: [
          'Elige los **chats de comunidad** de tu público y entra cada día con respuestas útiles.',
          'Publica posts y **Shorts** que resuelvan dudas reales.',
          'Responde a los **comentarios** de esta semana (Comunidad en el panel).',
          'Mantén un ritmo de historias y publicaciones.',
          'Explica en el perfil qué ayuda das y qué no haces.',
          'Evita trucos: números inflados sin valor destruyen la **confianza**.',
        ],
        alerts: [
          'Evita siempre que puedas dar **mala impresión** o **desconfianza**. Los miembros pueden **denunciar** y eso perjudica tu cuenta. En casos graves — **acoso**, abuso de **servicios** o **amenazas** — puedes ser localizado y **responder penalmente**. **HIMMIH** tiene el control de todo. Lo mejor es trabajar, apoyar y generar **ingresos** — eso es lo que importa.',
        ],
      },
      {
        heading: 'Conseguir más **citas**',
        quote: 'Una cita clara (servicio + precio + **horario**) reduce la duda del miembro.',
        paragraphs: [
          'Una cita ocurre cuando un miembro elige un servicio tuyo y un hueco libre.',
          'Cuanto más claros sean título, descripción, duración, precio y disponibilidad, más fácil es reservar.',
          'Las **citas** aprobadas y completadas son la señal más fuerte de que tu trabajo sirve a personas reales.',
          'Retrasar la respuesta a pedidos pendientes enfría la decisión: trata la **Agenda** como bandeja profesional.',
        ],
        items: [
          'Crea **servicios** fáciles de entender (qué incluye y qué no).',
          'Mantén el **horario** semanal actualizado.',
          'Responde rápido en la **Agenda**.',
          'Después de la sesión, pide una valoración con respeto.',
          'Si necesitas pausar, pausa el servicio en lugar de dejar huecos fantasma.',
        ],
      },
      {
        heading: 'Usar la plataforma como creador o especialista',
        quote: 'El creador publica; el especialista añade **servicios**, **agenda** y responsabilidad profesional.',
        paragraphs: [
          'Como creador publicas en el feed, **Shorts** e historias. Como especialista añades **servicios**, **agenda**, **Finanzas** y **Modo Panfilo.ai** (**página verificada**).',
          'El panel resume la semana: análisis, contenido, comunidad, **servicios** y monetización.',
          'Trata contenido y servicio como el mismo negocio: el post educa; el servicio profundiza; la cita entrega.',
          'Precios honestos y estables. Cambios bruscos sin explicación generan desconfianza.',
        ],
        items: [
          'Análisis: vistas, **interacción** y **compañeros** en el tiempo.',
          'Contenido: última publicación y ritmo de la semana.',
          'Comunidad: **comentarios** sin respuesta de esta semana.',
          '**Servicios** y **Agenda**: lo reservado y lo pendiente.',
          '**Modo Panfilo.ai**: solo con **verificación** — decides si recibes pedidos.',
        ],
      },
      {
        heading: '**Servicios** y **horario**',
        quote: 'Un calendario limpio vale más que diez **servicios** confusos.',
        paragraphs: [
          'Un servicio es lo que el miembro reserva (consulta, revisión de documento, sesión de vídeo, etc.).',
          'El **horario** es un calendario semanal único compartido por todos tus **servicios**.',
          `Solo puedes crear **servicios** con al menos ${COMPANIONS_SERVICES} **compañeros**. Hasta entonces, prepara perfil y contenido.`,
          'Define duración, precio, moneda y confirmación automática o manual. Si admite vídeo **cara a cara**, dilo con claridad.',
        ],
        items: [
          'Escribe qué debe traer el miembro y qué no está incluido.',
          'Pausa un servicio para detener nuevas **citas** sin borrarlo.',
          'No elimines un servicio con **citas** futuras: cancela o completa primero.',
          'Revisa el **horario** al inicio de cada semana.',
          'Alinea huso y duración con tu día real: las faltas repetidas cuestan la página.',
        ],
      },
      {
        heading: '**Mentorías** online (chat y vídeo **cara a cara**)',
        quote: 'La sala de vídeo es para **citas** aprobadas; el acuerdo profesional sigue siendo tuyo.',
        paragraphs: [
          'Puedes ayudar por mensaje y, cuando el servicio y la cita lo permiten, por videollamada dentro de **HIMMIH TRIP**.',
          'La sala de vídeo de la plataforma es para **citas** de vídeo aprobadas.',
          'El pago se acuerda contigo y el miembro; la plataforma conecta personas, no sustituye tu acuerdo profesional.',
          'Mantén la conversación profesional: no pidas contraseñas, códigos bancarios ni documentos fuera del flujo seguro.',
        ],
        items: [
          'Explica qué incluye el servicio (duración, materiales, límites).',
          'Entra a la llamada solo con cita aprobada y a la hora.',
          'Si no puedes asistir, avisa pronto y reprograma.',
          'Al final, resume por escrito los siguientes pasos.',
          'Nunca compartas datos de un cliente en otro canal sin necesidad y consentimiento.',
        ],
        alerts: [
          'En las mentorías y el chat, evita cualquier actitud que genere **desconfianza**. Las **denuncias** afectan la cuenta; el **acoso**, el abuso de **servicios** y las **amenazas** pueden tener **consecuencias penales** — **HIMMIH** tiene el control de todo. Concéntrate en apoyar bien y generar **ingresos** con trabajo serio.',
        ],
      },
      {
        heading: '**Interacción** y la importancia de los **comentarios**',
        quote: 'Un comentario respondido invita a la siguiente pregunta — y a menudo a una cita.',
        paragraphs: [
          'La **interacción** es likes, **comentarios**, compartidos y vistas. No es un concurso de vanidad: demuestra que el contenido ayuda.',
          'Responder multiplica el alcance: la gente vuelve a quien conversa. Un comentario ignorado enfría el hilo.',
          'En los **chats de comunidad** de tu público, participa con fuerza y constancia: ayuda sin presión, explica con claridad y demuestra que eres de confianza. Esa presencia genera **seguridad**, más **compañeros** y pedidos de **servicio** naturales.',
          'Prioriza los **comentarios** sin respuesta de esta semana (Comunidad). Responde con respeto, incluso a dudas simples.',
          'Puedes invitar a la consulta adecuada sin presión: “puedo ayudarte en una sesión” funciona mejor que el spam.',
        ],
        items: [
          'Reserva tiempo diario para **comentarios** y para los **chats de comunidad** de tu público.',
          'No uses **comentarios** ni chats para insultos, spam o datos privados de terceros.',
          'Si la duda es compleja, orienta al servicio correcto.',
          'Agradece el feedback útil.',
          'Mide calidad: conversaciones que terminan en cita importan más que likes sueltos.',
        ],
        alerts: [
          'La mala impresión y la desconfianza destruyen tu trabajo. Evítalas siempre que puedas: las **denuncias** perjudican la cuenta; el **acoso**, el abuso de **servicios** y las **amenazas** pueden llevar a **responsabilidad penal** — **HIMMIH** tiene el control de todo. Trabaja, apoya y genera **ingresos**: eso es lo que importa.',
        ],
      },
      {
        heading: 'Crecer rápido con **artículos recomendados**',
        quote: 'Cada **Sí** en un artículo tuyo abre tu perfil, posts y Shorts a los compañeros y acompañados de quien te recomendó.',
        paragraphs: [
          'En tus artículos, la plataforma pregunta arriba y abajo: **“¿Recomiendas este contenido?”** con **Sí** o **No**.',
          'Cuantos más lectores digan **Sí**, más **compañeros** y **acompañados** de esas personas ven tus artículos, posts, Shorts y perfil en sus feeds — así subes al tope de mucha gente, de forma orgánica.',
          'Las **valoraciones** de clientes en tu página **restringen** ese impulso: aunque tengas muchos **Sí**, una media débil corta el alcance. Cuida el servicio y las valoraciones tanto como las publicaciones.',
          'Escribe artículos útiles y honestos; la pregunta de recomendación ya está en el lector. No crees atajos ni pidas votos fuera de las reglas.',
        ],
        items: [
          'Publica artículos claros sobre lo que de verdad sabes ayudar.',
          'Responde a quien comenta el artículo — la conversación trae más lecturas y más **Sí**.',
          'Mantén **valoraciones** sólidas: protegen o limitan las recomendaciones.',
          'Combina artículos con posts, Shorts y **vídeos de YouTube**: el impulso social reparte todo tu contenido.',
          'Lee esta formación y mira el panel después de cada artículo fuerte.',
        ],
      },
      {
        heading: 'Publicar **vídeos de YouTube** y crecer en dos plataformas',
        quote: 'Conectar tu canal al feed es un **diferencial** de **HIMMIH TRIP**: elevas **visualizaciones** en **YouTube** mientras creces aquí. No encontrarás este modelo en otro espacio social.',
        paragraphs: [
          'En **HIMMIH TRIP** no subes el archivo del vídeo: publicas el **enlace** de un vídeo de **YouTube** que ya está en tu canal. Los miembros lo ven en el feed; el contenido sigue disponible en **YouTube**. Así creces en **dos plataformas** con un solo esfuerzo creativo.',
          'Cómo publicar: abre **Crear publicación**. En el compositor, elige el tipo **Vídeo**. Pega el enlace del botón **Compartir** del vídeo en **YouTube** y confirma la vista previa. Escribe el **título** (obligatorio) y, si quieres, la descripción. Completa las **hashtags** y la **frase de dirección** — ambas obligatorias, para que Paths muestre el vídeo a quien busca ese tema. Elige grupos si encaja y toca **Publicar**. Tras publicarse, una publicación de vídeo **no puede editarse**.',
          'Un contenido útil y bien hecho trae muchas **visualizaciones en YouTube desde HIMMIH TRIP**: cada reproducción y cada conversación en el feed envían atención a tu canal. Cuida el título, la claridad y la utilidad — la **confianza** y las **ganancias** suben aquí y fuera. **HIMMIH TRIP** es el mejor lugar para crecer con tu **creatividad**.',
        ],
        items: [
          'En el compositor, elige **Vídeo** y pega solo enlaces válidos de **YouTube**; la vista previa confirma que el enlace es correcto.',
          'Completa **título**, **hashtags** y **frase de dirección** antes de **Publicar** — sin eso la plataforma no acepta el vídeo.',
          'Alinea el título con lo que el vídeo del canal realmente ofrece: la **confianza** cruza las dos plataformas.',
          'Responde a los **comentarios** en el feed: la conversación en **HIMMIH TRIP** refuerza a quien también te sigue en **YouTube**.',
          'Trata cada vídeo como contenido sólido: la calidad estable multiplica las **visualizaciones** en **YouTube** que nacen aquí.',
          'Combina vídeos con posts, Shorts y artículos; mira el panel después de cada publicación.',
        ],
      },
      {
        heading: 'Reglas para no ser **baneado** o **restringido**',
        quote: 'Promete solo lo que la plataforma y tu ética profesional permiten cumplir.',
        paragraphs: [
          'La plataforma protege a miembros y especialistas. Faltas graves (fraude, acoso, spam, contenido ilegal, estafa) pueden restringir la página o banear la cuenta.',
          'No prometas visados, no finjas ser autoridad, no pidas pagos ocultos dentro del chat de la plataforma.',
          'Mantén página y contenido verdaderos: identidad, precios y lo que incluye el servicio.',
          'Trata los datos del cliente con cuidado: solo lo necesario, solo en los sitios correctos.',
        ],
        items: [
          'No publiques contenido ilegal, odio, spam ni material sexual con menores.',
          'No evadas bloqueos, denuncias o decisiones de moderación.',
          'Si la página se desactiva o rechaza, lee el mensaje del equipo y corrige.',
          'Documenta acuerdos importantes con claridad.',
          'En duda, elige la opción más transparente: la **confianza** es el activo principal.',
        ],
        alerts: [
          'Evita siempre la **mala impresión** y la **desconfianza**: los miembros pueden **denunciar** y perjudicar tu cuenta. En casos graves — **acoso**, abuso de **servicios**, **amenazas** — puedes ser localizado fácilmente y **responder penalmente**. **HIMMIH** tiene el control de todo. Lo mejor es trabajar, apoyar y generar **ingresos** — eso es lo que importa.',
        ],
      },
      {
        heading: 'Preparar el proceso de un cliente con **Panfilo.ai**',
        quote: 'Tú orientas a la persona; **Panfilo.ai** ayuda al miembro a preparar el proceso en paralelo.',
        paragraphs: [
          'Como especialista puedes orientar al cliente y, en paralelo, el miembro puede preparar su proceso con **Panfilo.ai**: plan, documentos, entrevistas y pedidos de propuesta a especialistas verificados.',
          'El **Modo Panfilo.ai** (en tu panel) permite que **Panfilo.ai** te pida **propuestas** cuando un miembro necesita ayuda humana.',
          'Requiere **página verificada**; tú defines si recibes pedidos y cuántos.',
          'Cuando llegue un pedido, responde con propuesta clara: alcance, plazo y precio. Nunca pidas contraseñas ni pagos dentro del chat de **Panfilo.ai**.',
        ],
        items: [
          'Abre la página de **Panfilo.ai** para ver qué ya conoce el miembro.',
          'Mantén **propuestas** honestas y alineadas con tu servicio real.',
          'El pago se acuerda como en el resto de **citas**.',
          'Si piden ajuste, responde con claridad y plazos realistas.',
          'Usa el **Modo Panfilo.ai** solo cuando puedas cumplir.',
        ],
      },
      {
        heading: '**HIMMIH Business**',
        quote: 'Organizaciones, equipo y Talentos viven en Business — con inicio de sesión propio.',
        paragraphs: [
          '**HIMMIH Business** es el espacio de las organizaciones: planes, equipo, Talentos (empleos), **Panfilo.ai** para empresas y tienda.',
          'Si representas una organización, puede interesarte abrir Business desde aquí.',
          'El acceso usa un inicio de sesión dedicado (no comparte la cookie del sitio social).',
          'Planes y permisos deciden qué puede hacer el equipo.',
        ],
        items: [
          'Usa el botón solo si eres el contacto correcto de la organización.',
          'No mezcles tu página personal de especialista con la cuenta de la organización.',
          'Lee las políticas internas antes de publicar vacantes.',
          '**Panfilo.ai** para empresas gasta el margen de la organización, no el tuyo personal.',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        quote: 'Los anuncios amplían el alcance; las políticas definen qué se puede promover.',
        paragraphs: [
          '**HIMMIH Ads** es el gestor de anuncios para campañas que respetan las políticas publicitarias de **HIMMIH TRIP**.',
          'Hay reglas más estrictas en temas sensibles: léelas antes de invertir.',
          'Si quieres llegar a más personas con anuncios, abre Ads con el botón de abajo. El inicio de sesión es propio de Ads.',
          'Un buen anuncio refuerza contenido y **servicios** honestos; no sustituye la **confianza** ni la conversación en **comentarios**.',
        ],
        items: [
          'Empieza con un objetivo claro (visitas, **citas**, reconocimiento).',
          'Alinea el creativo con lo que tu perfil ofrece de verdad.',
          'Supervisa resultados y pausa lo que no sirva al miembro.',
          'Nunca uses anuncios para promesas prohibidas por las reglas.',
        ],
      },
    ]),
  },

  fr: {
    title: 'Formation créateur',
    heroTitle: 'Formation pour les CRÉATEURS DE HIMMIH TRIP.',
    seoDescription: 'Formation pour créateurs HIMMIH TRIP : compagnons, chats de communauté, rendez-vous, services, engagement, recommandations d’articles, vidéos YouTube et règles — guide clair pour spécialistes.',
    intro: 'Guide pratique du tableau de bord spécialiste : **compagnons**, **rendez-vous**, **services**, **horaires**, **mentorat**, **engagement**, **recommandations d’articles**, **vidéos YouTube** et règles. Écrit pour les débutants — lecture claire, étapes concrètes, sans jargon inutile.',
    themeLabel: 'Thème',
    searchPlaceholder: 'Rechercher dans la formation…',
    filterThemes: 'Thèmes de la formation',
    filterAll: 'Tous les thèmes',
    emptySearch: 'Aucun thème ne correspond à la recherche. Essaie d’autres mots ou efface le filtre.',
    ctaPanfilo: 'Ouvrir la page **Panfilo.ai**',
    ctaBusiness: 'Ouvrir **HIMMIH Business**',
    ctaAds: 'Ouvrir **HIMMIH Ads**',
    ctaServices: 'Aller aux **Services**',
    ctaSchedule: 'Aller aux **Horaires**',
    sections: build([
      {
        heading: 'Par où commencer',
        quote: 'D’abord la **confiance** du profil ; ensuite le rythme de publication ; la monétisation seulement après.',
        paragraphs: [
          'Le tableau de bord rassemble le quotidien d’un spécialiste : publier, répondre, recevoir des **rendez-vous** et voir ce qui fonctionne.',
          'Tu n’as pas besoin de tout maîtriser le premier jour. Traite chaque thème comme une courte leçon.',
          'La vue d’ensemble est ta carte : semaine, analyses, communauté, **services** et monétisation.',
          'Si la page n’est pas encore **vérifiée**, priorise une identité vraie, une photo claire et une description honnête.',
        ],
        items: [
          'Vérifie que ta **page spécialiste** est active.',
          'Complète nom, photo et couverture.',
          'Publie régulièrement et réponds clairement.',
          'Bloque 15 minutes par jour pour les **commentaires** et les demandes.',
          'Reviens à ce guide quand tu changes d’étape.',
        ],
      },
      {
        heading: 'Attirer plus de **compagnons**',
        quote: 'Les **compagnons** naissent de la **confiance** et d’une vraie conversation — jamais de raccourcis.',
        paragraphs: [
          `Sur **HIMMIH TRIP**, les « **compagnons** » t’accompagnent. Il en faut au moins ${COMPANIONS_SPECIALIST} pour enregistrer une **page spécialiste**, et ${COMPANIONS_SERVICES} pour créer des **services**.`,
          'La croissance durable vient d’un contenu utile, d’une présence régulière et des réponses aux **commentaires**.',
          'Participe fortement aux **chats de communauté** qui ciblent ton public : réponds, soutiens et montre ton travail avec respect. Tu gagnes de la **confiance**, tu crées de la **sécurité** et tu ajoutes des **compagnons** — ainsi n’importe qui peut demander tes **services** facilement.',
          'Qui se sent entendu t’accompagne plus facilement.',
          'Partage ta page publique et ton travail. Ne demande jamais de données sensibles en échange d’un suivi.',
        ],
        items: [
          'Choisis les **chats de communauté** de ton public et sois présent chaque jour avec des réponses utiles.',
          'Publie des posts et **Shorts** qui répondent à de vraies questions.',
          'Réponds aux **commentaires** de cette semaine.',
          'Garde un rythme d’histoires et de publications.',
          'Explique dans le profil l’aide que tu donnes — et ce que tu ne fais pas.',
          'Évite les artifices : des chiffres gonflés détruisent la **confiance**.',
        ],
        alerts: [
          'Évite autant que possible de donner une **mauvaise impression** ou de la **méfiance**. Les membres peuvent te **signaler** et cela nuit à ton compte. Dans les cas graves — **harcèlement**, abus de **services** ou **menaces** — tu peux être localisé et **répondre pénalement**. **HIMMIH** a le contrôle de tout. Le meilleur chemin est de travailler, soutenir et générer des **revenus** — c’est ce qui compte.',
        ],
      },
      {
        heading: 'Obtenir plus de **rendez-vous**',
        quote: 'Un **rendez-vous** clair (service + prix + créneau) réduit l’hésitation.',
        paragraphs: [
          'Un **rendez-vous** a lieu quand un membre choisit un de tes **services** et un créneau libre.',
          'Plus le titre, la description, la durée, le prix et la disponibilité sont clairs, plus c’est facile de réserver.',
          'Les **rendez-vous** approuvés et terminés sont le signal le plus fort que ton travail aide des personnes réelles.',
          'Répondre lentement aux demandes refroidit la décision.',
        ],
        items: [
          'Crée des **services** faciles à comprendre.',
          'Tiens l’horaire hebdomadaire à jour.',
          'Réponds vite dans l’**Agenda**.',
          'Après la séance, invite poliment un avis.',
          'Si tu dois faire une pause, mets le service en pause.',
        ],
      },
      {
        heading: 'Utiliser la plateforme comme créateur ou spécialiste',
        quote: 'Le créateur publie ; le spécialiste ajoute **services**, **agenda** et responsabilité professionnelle.',
        paragraphs: [
          'Comme créateur tu publies dans le fil, les **Shorts** et les histoires. Comme spécialiste tu ajoutes **services**, **agenda**, **Finances** et **Mode Panfilo.ai** (**page vérifiée**).',
          'Le tableau résume la semaine.',
          'Traite contenu et service comme une seule activité.',
          'Garde des prix honnêtes et stables.',
        ],
        items: [
          'Analyses : vues, **engagement** et **compagnons**.',
          'Contenu : dernière publication et rythme.',
          'Communauté : **commentaires** sans réponse cette semaine.',
          '**Services** et **Agenda** : réservé et en attente.',
          '**Mode Panfilo.ai** : **page vérifiée** uniquement.',
        ],
      },
      {
        heading: '**Services** et **horaires**',
        quote: 'Un calendrier propre vaut mieux que dix **services** confus.',
        paragraphs: [
          'Un service est ce que le membre réserve.',
          'L’horaire est un calendrier hebdomadaire unique partagé par tous tes **services**.',
          `Tu ne peux créer des **services** qu’avec au moins ${COMPANIONS_SERVICES} **compagnons**.`,
          'Définis durée, prix, devise et confirmation automatique ou manuelle.',
        ],
        items: [
          'Écris ce qu’il faut apporter et ce qui n’est pas inclus.',
          'Mets un service en pause pour stopper les nouvelles réservations.',
          'Ne supprime pas un service avec des **rendez-vous** à venir.',
          'Revois l’horaire en début de semaine.',
          'Aligne fuseau et durée sur ta journée réelle.',
        ],
      },
      {
        heading: '**Mentorat** en ligne (chat et vidéo **face à face**)',
        quote: 'La salle vidéo est pour les **rendez-vous** approuvés ; ton accord professionnel reste le tien.',
        paragraphs: [
          'Tu peux aider par message et, quand le service et le **rendez-vous** le permettent, par appel vidéo dans **HIMMIH TRIP**.',
          'La salle vidéo de la plateforme est réservée aux **rendez-vous** vidéo approuvés.',
          'Le paiement se discute entre toi et le membre.',
          'Reste professionnel : jamais de mots de passe ni de codes bancaires hors des flux sûrs.',
        ],
        items: [
          'Explique ce qui est inclus.',
          'Rejoins l’appel seulement si le **rendez-vous** est approuvé.',
          'Si tu ne peux pas venir, préviens tôt et reporte.',
          'Termine par des prochaines étapes écrites.',
          'Ne partage jamais les données d’un client sans besoin et consentement.',
        ],
        alerts: [
          'Dans le mentorat et le chat, évite toute attitude qui crée de la **méfiance**. Les **signalements** touchent le compte ; le **harcèlement**, l’abus de **services** et les **menaces** peuvent avoir des **conséquences pénales** — **HIMMIH** a le contrôle de tout. Concentre-toi sur un bon soutien et des **revenus** issus d’un travail sérieux.',
        ],
      },
      {
        heading: '**Engagement** et l’importance des **commentaires**',
        quote: 'Un commentaire auquel on répond invite à la question suivante — et souvent à un **rendez-vous**.',
        paragraphs: [
          'L’**engagement**, ce sont likes, **commentaires**, partages et vues. Ce n’est pas un concours de vanité.',
          'Répondre multiplie la portée : les gens reviennent vers qui converse.',
          'Dans les **chats de communauté** de ton public, participe fortement et souvent : aide sans pression, explique clairement et montre que l’on peut te faire confiance. Cette présence crée de la **sécurité**, plus de **compagnons** et des demandes de **service** naturelles.',
          'Priorise les **commentaires** sans réponse de cette semaine.',
          'Tu peux inviter à la bonne consultation sans pression.',
        ],
        items: [
          'Réserve du temps chaque jour pour les **commentaires** et les **chats de communauté** de ton public.',
          'Pas d’insultes, de spam ni de données privées de tiers dans les **commentaires** ou les chats.',
          'Si la question est complexe, oriente vers le bon service.',
          'Remercie les retours utiles.',
          'Mesure la qualité : les conversations qui deviennent **rendez-vous** comptent plus.',
        ],
        alerts: [
          'Une mauvaise impression et la méfiance détruisent ton travail. Évite-les autant que possible : les **signalements** nuisent au compte ; le **harcèlement**, l’abus de **services** et les **menaces** peuvent entraîner une **responsabilité pénale** — **HIMMIH** a le contrôle de tout. Travaille, soutiens et génère des **revenus** : c’est ce qui compte.',
        ],
      },
      {
        heading: 'Grandir vite avec des **articles recommandés**',
        quote: 'Chaque **Oui** sur ton article ouvre ton profil, tes posts et Shorts aux compagnons et accompagnés de celui qui t’a recommandé.',
        paragraphs: [
          'Sur tes articles, la plateforme demande en haut et en bas : **« Recommandes-tu ce contenu ? »** avec **Oui** ou **Non**.',
          'Plus de lecteurs disent **Oui**, plus les **compagnons** et **accompagnés** de ces personnes voient tes articles, posts, Shorts et profil dans leurs fils — c’est ainsi que tu montes pour beaucoup de monde, de façon organique.',
          'Les **avis** clients sur ta page **restreignent** cet élan : même avec beaucoup de **Oui**, une moyenne faible coupe la portée. Soigne le service et les avis autant que les publications.',
          'Écris des articles utiles et honnêtes ; la question de recommandation est déjà dans le lecteur. Pas de raccourcis ni d’échanges de votes hors règles.',
        ],
        items: [
          'Publie des articles clairs sur ce que tu aides vraiment.',
          'Réponds aux commentaires de l’article — la conversation amène plus de lectures et plus de **Oui**.',
          'Garde des **avis** clients solides : ils protègent ou limitent les recommandations.',
          'Associe articles, posts, Shorts et **vidéos YouTube** : l’élan social diffuse tout ton contenu.',
          'Lis cette formation et regarde le tableau après chaque article fort.',
        ],
      },
      {
        heading: 'Publier des **vidéos YouTube** et grandir sur deux plateformes',
        quote: 'Relier ton canal au fil est un **différentiel** de **HIMMIH TRIP** : tu élèves les **vues YouTube** tout en grandissant ici. Tu ne trouveras pas ce modèle sur un autre espace social.',
        paragraphs: [
          'Sur **HIMMIH TRIP**, tu n’envoies pas le fichier vidéo : tu publies le **lien** d’une vidéo **YouTube** déjà présente sur ton canal. Les membres la regardent dans le fil ; le contenu reste disponible sur **YouTube**. Tu grandis ainsi sur **deux plateformes** avec un seul effort créatif.',
          'Comment publier : ouvre **Créer une publication**. Dans le compositeur, choisis le type **Vidéo**. Colle le lien obtenu via **Partager** sur **YouTube** et confirme l’aperçu. Écris le **titre** (obligatoire) et, si tu veux, une description. Remplis les **hashtags** et la **phrase de direction** — toutes deux obligatoires, pour que les Paths montrent la vidéo à qui cherche ce thème. Choisis des groupes si utile, puis appuie sur **Publier**. Une fois publiée, une publication vidéo **ne peut pas être modifiée**.',
          'Un contenu utile et bien fait amène beaucoup de **vues YouTube depuis HIMMIH TRIP** : chaque lecture et chaque conversation dans le fil envoient de l’attention vers ton canal. Soigne le titre, la clarté et l’utilité — la **confiance** et les **gains** montent ici et à l’extérieur. **HIMMIH TRIP** est le meilleur endroit pour grandir avec ta **créativité**.',
        ],
        items: [
          'Dans le compositeur, choisis **Vidéo** et colle uniquement des liens **YouTube** valides ; l’aperçu confirme que le lien est correct.',
          'Remplis **titre**, **hashtags** et **phrase de direction** avant de **Publier** — sans cela la plateforme n’accepte pas la vidéo.',
          'Aligne le titre avec ce que la vidéo sur le canal apporte vraiment : la **confiance** traverse les deux plateformes.',
          'Réponds aux **commentaires** dans le fil : la conversation sur **HIMMIH TRIP** renforce aussi ceux qui te suivent sur **YouTube**.',
          'Traite chaque vidéo comme un contenu solide : une qualité stable multiplie les **vues YouTube** qui partent d’ici.',
          'Combine vidéos, posts, Shorts et articles ; regarde le tableau après chaque publication.',
        ],
      },
      {
        heading: 'Règles pour ne pas être **banni** ou **restreint**',
        quote: 'Promets seulement ce que la plateforme et ton éthique te permettent de tenir.',
        paragraphs: [
          'La plateforme protège membres et spécialistes. Les manquements graves peuvent restreindre la page ou bannir le compte.',
          'Ne promets pas de visas, ne te fais pas passer pour une autorité, ne demande pas de paiements cachés dans le chat.',
          'Garde page et contenu véridiques.',
          'Traite les données clients avec soin.',
        ],
        items: [
          'Pas de contenu illégal, de haine, de spam ni de matériel sexuel impliquant des mineurs.',
          'Ne contourne pas blocages, signalements ou décisions de modération.',
          'Si la page est désactivée, lis le message de l’équipe et corrige.',
          'Documente clairement les accords importants.',
          'En cas de doute, choisis l’option la plus transparente.',
        ],
        alerts: [
          'Évite toujours la **mauvaise impression** et la **méfiance** : les membres peuvent **signaler** et nuire à ton compte. Dans les cas graves — **harcèlement**, abus de **services**, **menaces** — tu peux être localisé facilement et **répondre pénalement**. **HIMMIH** a le contrôle de tout. Le mieux est de travailler, soutenir et générer des **revenus** — c’est ce qui compte.',
        ],
      },
      {
        heading: 'Préparer le parcours d’un client avec **Panfilo.ai**',
        quote: 'Tu guides l’humain ; **Panfilo.ai** aide le membre à préparer le parcours en parallèle.',
        paragraphs: [
          'Comme spécialiste tu peux guider le client pendant que le membre prépare son parcours avec **Panfilo.ai**.',
          'Le **Mode Panfilo.ai** laisse **Panfilo.ai** te demander des **propositions**.',
          'Il faut une **page vérifiée** ; tu choisis si tu reçois des demandes.',
          'Réponds avec une proposition claire : périmètre, délai et prix. Jamais de mot de passe ni de paiement dans le chat **Panfilo.ai**.',
        ],
        items: [
          'Ouvre la page **Panfilo.ai** pour voir ce que le membre connaît déjà.',
          'Garde des **propositions** honnêtes.',
          'Le paiement se discute comme pour les autres **rendez-vous**.',
          'Si un ajustement est demandé, réponds clairement.',
          'Utilise le **Mode Panfilo.ai** seulement si tu peux tenir.',
        ],
      },
      {
        heading: '**HIMMIH Business**',
        quote: 'Organisations, équipes et Talent vivent dans Business — avec une connexion dédiée.',
        paragraphs: [
          '**HIMMIH Business** est l’espace des organisations : plans, équipe, Talent, **Panfilo.ai** pour les entreprises et boutique.',
          'Si tu représentes une organisation, tu peux ouvrir Business depuis ici.',
          'La connexion passe par un accès dédié.',
          'Plans et permissions décident ce que l’équipe peut faire.',
        ],
        items: [
          'Utilise le bouton seulement si tu es le bon contact.',
          'Ne mélange pas ta **page spécialiste** personnelle et le compte organisation.',
          'Lis les politiques internes avant de publier des offres.',
          '**Panfilo.ai** pour entreprises dépense l’enveloppe de l’organisation.',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        quote: 'Les annonces élargissent la portée ; les politiques définissent ce qui peut être promu.',
        paragraphs: [
          '**HIMMIH Ads** est le gestionnaire de publicités conforme aux politiques **HIMMIH TRIP**.',
          'Des règles plus strictes s’appliquent aux sujets sensibles.',
          'Pour toucher plus de personnes, ouvre Ads via le bouton ci-dessous.',
          'Une bonne annonce renforce un contenu honnête ; elle ne remplace ni la **confiance** ni les **commentaires**.',
        ],
        items: [
          'Commence avec un objectif clair.',
          'Aligne le créatif sur ce que ton profil offre vraiment.',
          'Surveille les résultats et pause ce qui ne sert pas.',
          'N’utilise jamais les annonces pour des promesses interdites.',
        ],
      },
    ]),
  },

  sw: {
    title: 'Elimu ya mtayarishaji',
    heroTitle: 'Elimu kwa WATAYARISHAJI WA HIMMIH TRIP.',
    seoDescription: 'Elimu ya watayarishaji wa HIMMIH TRIP: wenza, gumzo za jamii, miadi, huduma, ushiriki, mapendekezo ya makala, video za YouTube na sheria — mwongozo wazi kwa wataalamu.',
    intro: 'Mwongozo wa paneli ya mtaalamu: **wenza**, **miadi**, **huduma**, **ratiba**, **ushauri**, **ushiriki**, **mapendekezo ya makala**, **video za YouTube** na sheria. Umeandikwa kwa anayeanza — kusoma kwa uwazi, hatua halisi, bila maneno magumu yasiyo ya lazima.',
    themeLabel: 'Mada',
    searchPlaceholder: 'Tafuta katika elimu…',
    filterThemes: 'Mada za elimu',
    filterAll: 'Mada zote',
    emptySearch: 'Hakuna mada inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
    ctaPanfilo: 'Fungua ukurasa wa **Panfilo.ai**',
    ctaBusiness: 'Fungua **HIMMIH Business**',
    ctaAds: 'Fungua **HIMMIH Ads**',
    ctaServices: 'Nenda kwenye **Huduma**',
    ctaSchedule: 'Nenda kwenye **Ratiba**',
    sections: build([
      {
        heading: 'Anzia wapi',
        quote: 'Kwanza **uaminifu** wa wasifu; kisha mdundo wa kuchapisha; mapato baadaye.',
        paragraphs: [
          'Paneli inaunganisha siku ya mtaalamu: kuchapisha, kujibu, kupokea **miadi** na kuona kinachofanya kazi.',
          'Huhitaji kujua yote siku ya kwanza. Chukulia kila mada kama somo fupi.',
          'Muhtasari ni ramani yako: wiki, uchambuzi, jamii, **huduma** na mapato.',
          'Ukurasa bado haujathibitishwa, tanguliza utambulisho wa kweli, picha wazi na maelezo ya **uaminifu**.',
        ],
        items: [
          'Hakikisha **ukurasa wa mtaalamu** ni hai.',
          'Kamilisha jina, picha na bango.',
          'Chapisha mara kwa mara na ujibu wazi.',
          'Weka dakika 15 kwa siku kwa **maoni** na maombi.',
          'Rudi kwenye mwongozo huu unapobadilisha hatua.',
        ],
      },
      {
        heading: 'Kupata **wenza** zaidi',
        quote: '**Wenza** hukua kwa **uaminifu** na mazungumzo halisi — si njia za mkato.',
        paragraphs: [
          `Katika **HIMMIH TRIP**, “**wenza**” ni wanaokuandamana. Unahitaji angalau ${COMPANIONS_SPECIALIST} kusajili **ukurasa wa mtaalamu**, na ${COMPANIONS_SERVICES} kuunda **huduma**.`,
          'Ukuaji endelevu unatokana na maudhui yenye manufaa, uwepo thabiti na majibu ya **maoni**.',
          'Shiriki kwa nguvu katika **gumzo za jamii** zinazolenga hadhira yako: jibu maswali, saidia na onyesha kazi yako kwa heshima. Hivyo unapata **uaminifu**, unaunda **usalama** na unaongeza **wenza** — na mtu yeyote anaweza kuomba **huduma** zako kwa urahisi.',
          'Anayehisi amesikilizwa hukufuata kwa urahisi zaidi.',
          'Shiriki ukurasa wa umma na kazi yako. Usiombe data nyeti kwa ajili ya kufuatilia.',
        ],
        items: [
          'Chagua **gumzo za jamii** za hadhira yako na uonekane kila siku kwa majibu yenye manufaa.',
          'Chapisha machapisho na **Shorts** zinazojibu maswali halisi.',
          'Jibu **maoni** ya wiki hii.',
          'Dumisha mdundo wa hadithi na machapisho.',
          'Eleza kwenye wasifu msaada unaotoa — na usichofanyi.',
          'Epuka mbinu bandia: nambari zilizopulizwa zinaharibu **uaminifu**.',
        ],
        alerts: [
          'Epuka kadri uwezavyo kutoa **hisia mbaya** au **kutokuaminiana**. Wanachama wanaweza **kuripoti** na hiyo inadhuru akaunti yako. Katika visa vibaya — **unyanyasaji**, matumizi mabaya ya **huduma** au **vitisho** — unaweza kutambulika na **kujibu kijinai**. **HIMMIH** ina udhibiti wa kila kitu. Njia bora ni kufanya kazi, kusaidia na kupata **mapato** — ndiyo muhimu.',
        ],
      },
      {
        heading: 'Kupata **miadi** zaidi',
        quote: '**Miadi** wazi (**huduma** + bei + muda) inapunguza kusita.',
        paragraphs: [
          '**Miadi** hutokea mwanachama anapochagua **huduma** yako na muda ulio wazi.',
          'Kadri kichwa, maelezo, muda, bei na upatikanaji vinavyoeleweka, ndivyo uhifadhi unavyokuwa rahisi.',
          '**Miadi** iliyoidhinishwa na kukamilika ni ishara yenye nguvu.',
          'Kuchelewa kujibu maombi kunapunguza uamuzi.',
        ],
        items: [
          'Unda **huduma** zinazoeleweka.',
          'Dumisha **ratiba** ya wiki.',
          'Jibu haraka kwenye **Ajenda**.',
          'Baada ya kikao, alika ukaguzi kwa heshima.',
          'Ukhitaji pause, sitisha **huduma** badala ya kuacha nafasi za uongo.',
        ],
      },
      {
        heading: 'Kutumia jukwaa kama mtayarishaji au mtaalamu',
        quote: 'Mtayarishaji anachapisha; mtaalamu anaongeza **huduma**, **ajenda** na uwajibikaji.',
        paragraphs: [
          'Kama mtayarishaji unachapisha kwenye feed, **Shorts** na hadithi. Kama mtaalamu unaongeza **huduma**, **ajenda**, **Fedha** na **Hali ya Panfilo.ai**.',
          'Paneli inafupisha wiki.',
          'Chukulia maudhui na **huduma** kama biashara moja.',
          'Dumisha bei za **uaminifu** na thabiti.',
        ],
        items: [
          'Uchambuzi: **maoni**, **ushiriki** na **wenza**.',
          'Maudhui: chapisho la hivi karibuni na mdundo.',
          'Jamii: **maoni** yasiyojibiwa wiki hii.',
          '**Huduma** na **Ajenda**: yaliyohifadhiwa na yanayosubiri.',
          '**Hali ya Panfilo.ai**: **ukurasa uliothibitishwa** pekee.',
        ],
      },
      {
        heading: '**Huduma** na **ratiba**',
        quote: 'Kalenda safi ina thamani kuliko **huduma** kumi zenye kuchanganya.',
        paragraphs: [
          '**Huduma** ndiyo mwanachama anayohifadhi.',
          '**Ratiba** ni kalenda moja ya wiki inayoshirikiwa na **huduma** zako zote.',
          `Unaweza kuunda **huduma** tu ukiwa na angalau ${COMPANIONS_SERVICES} **wenza**.`,
          'Weka muda, bei, sarafu na uthibitisho wa kiotomatiki au wa mkono.',
        ],
        items: [
          'Andika nini cha kuleta na kisichojumuishwa.',
          'Sitisha **huduma** kuzuia **miadi** mpya bila kuifuta.',
          'Usifute **huduma** yenye **miadi** ijayo.',
          'Kagua **ratiba** mwanzoni mwa kila wiki.',
          'Linganisha saa na muda na siku yako halisi.',
        ],
      },
      {
        heading: '**Ushauri** mtandaoni (gumzo na video **uso kwa uso**)',
        quote: 'Chumba cha video ni kwa **miadi** iliyoidhinishwa; makubaliano yako ya kitaalamu yanabakia yako.',
        paragraphs: [
          'Unaweza kusaidia kwa ujumbe na, inaporuhusiwa, kwa video ndani ya **HIMMIH TRIP**.',
          'Chumba cha video ni kwa **miadi** ya video iliyoidhinishwa.',
          'Malipo yanakubaliwa kati yako na mwanachama.',
          'Endelea kuwa mtaalamu: usiombe nywila wala misimbo ya benki nje ya mtiririko salama.',
        ],
        items: [
          'Eleza kinachojumuishwa.',
          'Jiunge tu **miadi** ikisha idhinishwa.',
          'Usipoweza kuhudhuria, juulishe mapema.',
          'Malizia kwa hatua zijazo kwa maandishi.',
          'Usishiriki data za mteja bila haja na idhini.',
        ],
        alerts: [
          'Katika ushauri na gumzo, epuka tabia yoyote inayoleta **kutokuaminiana**. **Ripoti** zinadhuru akaunti; **unyanyasaji**, matumizi mabaya ya **huduma** na **vitisho** vinaweza kuleta **madhara ya jinai** — **HIMMIH** ina udhibiti wa kila kitu. Zingatia kusaidia vizuri na kupata **mapato** kwa kazi ya kuaminika.',
        ],
      },
      {
        heading: '**Ushiriki** na umuhimu wa **maoni**',
        quote: '**Maoni** yaliyojibiwa yanaalika swali linalofuata — na mara nyingi **miadi**.',
        paragraphs: [
          '**Ushiriki** ni likes, **maoni**, kushiriki na kutazama. Si shindano la kiburi.',
          'Kujibu kunaongeza ufikiaji: watu hurudi kwa anayezungumza.',
          'Katika **gumzo za jamii** za hadhira yako, shiriki kwa nguvu na mara kwa mara: saidia bila shinikizo, eleza wazi na onyesha kuwa unaaminika. Uwepo huo unaunda **usalama**, **wenza** zaidi na maombi ya **huduma** ya asili.',
          'Tanguliza **maoni** yasiyojibiwa wiki hii.',
          'Unaweza kualika kwenye **ushauri** sahihi bila shinikizo.',
        ],
        items: [
          'Weka muda wa kila siku kwa **maoni** na **gumzo za jamii** za hadhira yako.',
          'Usitumie **maoni** wala gumzo kwa matusi, spam wala data za wengine.',
          'Swali likiwa gumu, elekeza kwenye **huduma** sahihi.',
          'Shukuru **maoni** yenye manufaa.',
          'Pima ubora: mazungumzo yanayokuwa **miadi** yana thamani zaidi.',
        ],
        alerts: [
          'Hisia mbaya na kutokuaminiana vinaharibu kazi yako. Viepuke kadri uwezavyo: **ripoti** zinadhuru akaunti; **unyanyasaji**, matumizi mabaya ya **huduma** na **vitisho** vinaweza kuleta **dhima ya jinai** — **HIMMIH** ina udhibiti wa kila kitu. Fanya kazi, saidia na pata **mapato**: ndiyo muhimu.',
        ],
      },
      {
        heading: 'Kukua haraka kwa **makala zilizopendekezwa**',
        quote: 'Kila **Ndiyo** kwenye makala yako inafungua wasifu, post na Shorts kwa wenza na unaowaambatana wa aliyekupendekeza.',
        paragraphs: [
          'Kwenye makala zako, jukwaa linauliza juu na chini: **“Je, unapendekeza maudhui haya?”** kwa **Ndiyo** au **Hapana**.',
          'Kadri wasomaji wanasema **Ndiyo**, ndivyo **wenza** na **unaowaambatana** wa watu hao wanaona makala, post, Shorts na wasifu wako kwenye feed zao — ndivyo unavyopanda juu kwa watu wengi, kwa njia ya asili.',
          '**Tathmini** za wateja kwenye ukurasa wako **zinazuia** msukumo huo: hata ukiwa na **Ndiyo** nyingi, wastani dhaifu unapunguza ufikiaji. Tunza huduma na tathmini kama unavyotunza machapisho.',
          'Andika makala zenye manufaa na uaminifu; swali la pendekezo tayari lipo kwa msomaji. Usitengeneze njia za mkato wala kuomba kura nje ya sheria.',
        ],
        items: [
          'Chapisha makala wazi kuhusu unachosaidia kweli.',
          'Jibu maoni ya makala — mazungumzo huleta usomaji zaidi na **Ndiyo** zaidi.',
          'Dumisha **tathmini** thabiti za wateja: zinalinda au kupunguza mapendekezo.',
          'Unganisha makala na post, Shorts na **video za YouTube**: msukumo wa kijamii unasambaza maudhui yako yote.',
          'Soma mwongozo huu na angalia paneli baada ya kila makala yenye nguvu.',
        ],
      },
      {
        heading: 'Chapisha **video za YouTube** na kukua kwenye majukwaa mawili',
        quote: 'Kuunganisha kituo chako na feed ni **tofauti** ya **HIMMIH TRIP**: unaongeza **mitazamo** kwenye **YouTube** huku ukikua hapa. Hutaipata modeli hii mahali pengine pa kijamii.',
        paragraphs: [
          'Kwenye **HIMMIH TRIP** hupaki faili la video: unachapisha **kiungo** cha video ya **YouTube** ambayo tayari iko kwenye kituo chako. Wanachama wanaitazama kwenye feed; maudhui yanaendelea kupatikana kwenye **YouTube**. Hivyo unakua kwenye **majukwaa mawili** kwa juhudi moja ya ubunifu.',
          'Jinsi ya kuchapisha: fungua **Unda chapisho**. Kwenye kihariri, chagua aina ya **Video**. Bandika kiungo kutoka kitufe cha **Shiriki** kwenye **YouTube** na thibitisha muhtasari. Andika **kichwa** (lazima) na, ukitaka, maelezo. Jaza **hashtags** na **sentensi ya mwelekeo** — zote ni lazima, ili Paths ionyeshe video kwa anayetafuta mada hiyo. Chagua vikundi ikiwa inafaa, kisha gusa **Chapisha**. Baada ya kuchapishwa, chapisho la video **haliwezi kuhaririwa**.',
          'Maudhui yenye manufaa na yaliyotayarishwa vizuri huleta **mitazamo mingi ya YouTube kutoka HIMMIH TRIP**: kila uchezaji na kila mazungumzo kwenye feed hutuma umakini kwenye kituo chako. Tunza kichwa, uwazi na manufaa — **uaminifu** na **mapato** hupanda hapa na nje. **HIMMIH TRIP** ndiyo sehemu bora ya kukua kwa **ubunifu** wako.',
        ],
        items: [
          'Kwenye kihariri, chagua **Video** na bandika tu viungo halali vya **YouTube**; muhtasari unathibitisha kiungo ni sahihi.',
          'Jaza **kichwa**, **hashtags** na **sentensi ya mwelekeo** kabla ya **Chapisha** — bila hivyo jukwaa halikubali video.',
          'Patanisha kichwa na kile video kwenye kituo inachotoa kweli: **uaminifu** unavuka majukwaa yote mawili.',
          'Jibu **maoni** kwenye feed: mazungumzo kwenye **HIMMIH TRIP** yanawaimarisha wanaokufuata pia kwenye **YouTube**.',
          'Chukulia kila video kama maudhui thabiti: ubora thabiti huongeza **mitazamo** ya **YouTube** yanayotoka hapa.',
          'Changanya video na post, Shorts na makala; angalia paneli baada ya kila chapisho.',
        ],
      },
      {
        heading: 'Sheria ili usipigwe **marufuku** au **kuzuiliwa**',
        quote: 'Ahidi tu kile jukwaa na maadili yako yanayokuruhusu kutimiza.',
        paragraphs: [
          'Jukwaa linawalinda wanachama na wataalamu. Ukiukaji mkubwa unaweza kuzuia ukurasa au kupiga **marufuku** akaunti.',
          'Usiahidi visa, usijifanye mamlaka, usiombe malipo ya siri ndani ya gumzo.',
          'Dumisha ukurasa na maudhui ya kweli.',
          'Shughulikia data za wateja kwa uangalifu.',
        ],
        items: [
          'Usichapishe maudhui haramu, chuki, spam wala nyenzo za ngono zinazohusisha watoto.',
          'Usipite vizuizi, ripoti wala maamuzi ya usimamizi.',
          'Ukurasa ukizimwa, soma ujumbe wa timu na rekebisha.',
          'Andika makubaliano muhimu kwa uwazi.',
          'Ukiwa na shaka, chagua chaguo lenye uwazi zaidi.',
        ],
        alerts: [
          'Epuka daima **hisia mbaya** na **kutokuaminiana**: wanachama wanaweza **kuripoti** na kudhuru akaunti yako. Katika visa vibaya — **unyanyasaji**, matumizi mabaya ya **huduma**, **vitisho** — unaweza kutambulika kwa urahisi na **kujibu kijinai**. **HIMMIH** ina udhibiti wa kila kitu. Bora zaidi ni kufanya kazi, kusaidia na kupata **mapato** — ndiyo muhimu.',
        ],
      },
      {
        heading: 'Kuandaa mchakato wa mteja na **Panfilo.ai**',
        quote: 'Wewe unaongoza binadamu; **Panfilo.ai** inasaidia mwanachama kuandaa mchakato sambamba.',
        paragraphs: [
          'Kama mtaalamu unaongoza mteja; mwanachama anaweza kuandaa mchakato wake na **Panfilo.ai**.',
          '**Hali ya Panfilo.ai** inaruhusu **Panfilo.ai** kukuomba **mapendekezo**.',
          'Inahitaji **ukurasa uliothibitishwa**; wewe unaamua kama unapokea maombi.',
          'Jibu kwa pendekezo wazi: uwanja, muda na bei. Usiombe nywila wala malipo ndani ya gumzo la **Panfilo.ai**.',
        ],
        items: [
          'Fungua ukurasa wa **Panfilo.ai** kuona mwanachama anajua nini.',
          'Dumisha **mapendekezo** ya **uaminifu**.',
          'Malipo yanakubaliwa kama **miadi** nyingine.',
          'Wakiomba marekebisho, jibu kwa uwazi.',
          'Tumia **Hali ya Panfilo.ai** tu unapoweza kutimiza.',
        ],
      },
      {
        heading: '**HIMMIH Business**',
        quote: 'Mashirika, timu na Vipaji vinaishi kwenye Business — kwa kuingia kwake.',
        paragraphs: [
          '**HIMMIH Business** ni nafasi ya mashirika: mipango, timu, Vipaji, **Panfilo.ai** kwa biashara na duka.',
          'Ukiwakilisha shirika, unaweza kufungua Business kutoka hapa.',
          'Kuingia kunatumia ufikiaji maalum.',
          'Mipango na ruhusa huamua timu inaweza kufanya nini.',
        ],
        items: [
          'Tumia kitufe tu kama wewe ndiye mawasiliano sahihi.',
          'Usichanganye ukurasa wako wa mtaalamu na akaunti ya shirika.',
          'Soma sera za ndani kabla ya kuchapisha kazi.',
          '**Panfilo.ai** kwa biashara inatumia posho ya shirika.',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        quote: 'Matangazo yanaongeza ufikiaji; sera zinaamua kinachoruhusiwa kutangazwa.',
        paragraphs: [
          '**HIMMIH Ads** ni kidhibiti matangazo kinachofuata sera za **HIMMIH TRIP**.',
          'Kuna sheria kali zaidi kwa mada nyeti.',
          'Ili kufikia watu zaidi, fungua Ads kwa kitufe hapa chini.',
          'Tangazo zuri linaimarisha maudhui ya **uaminifu**; halibadilishi **uaminifu** wala **maoni**.',
        ],
        items: [
          'Anza kwa lengo wazi.',
          'Linganisha creative na unachotoa kweli.',
          'Fuatilia matokeo na sitisha kisichosaidia.',
          'Usitumie matangazo kwa ahadi zilizokatazwa.',
        ],
      },
    ]),
  },
};

export const CREATOR_EDUCATION_SECTION_IDS: readonly string[] = [...SECTION_IDS];
