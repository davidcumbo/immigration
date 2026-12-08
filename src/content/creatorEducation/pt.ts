/**
 * Creator education — one language pack (lazy-loaded on the page).
 * Keep packs separate so a weak network only downloads the delivery language.
 */
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../../lib/specialistCompanions';
import type { CreatorEducationGuide } from './types';
import { buildSections } from './shared';

const COMPANIONS_SPECIALIST = SPECIALIST_MIN_COMPANIONS;
const COMPANIONS_SERVICES = SERVICE_CREATE_MIN_COMPANIONS;

export const guide: CreatorEducationGuide = {
  title: 'Formação de criador',
  heroTitle: 'Formação para CRIADORES DA HIMMIH TRIP.',
  seoDescription: 'Formação para criadores da HIMMIH TRIP: companheiros, chats de comunidade, marcações, serviços, engajamento, recomendações de artigos, vídeos do YouTube e regras — guia claro para especialistas.',
  intro: 'Guia prático do painel de especialista: **companheiros**, **chats de comunidade**, **marcações**, **serviços**, **horários**, **mentorias**, **engajamento**, **recomendações de artigos**, **vídeos do YouTube** e regras. Escrito para quem começa — leitura clara, passos concretos, sem jargão desnecessário.',
  themeLabel: 'Tema',
  searchPlaceholder: 'Pesquisar na formação…',
  filterThemes: 'Temas da formação',
  filterAll: 'Todos os temas',
  emptySearch: 'Nenhum tema corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
  ctaPanfilo: 'Abrir a página do Panfilo.ai',
  ctaBusiness: 'Abrir HIMMIH Business',
  ctaAds: 'Abrir HIMMIH Ads',
  ctaServices: 'Ir a Serviços',
  ctaSchedule: 'Ir a Horário',
  sections: buildSections([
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
};

export default guide;
