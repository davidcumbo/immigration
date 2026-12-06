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
  paragraphs: string[];
  items?: string[];
}

export interface CreatorEducationGuide {
  kicker: string;
  title: string;
  intro: string;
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
    kicker: 'HIMMIH TRIP',
    title: 'Formação de criador',
    intro: 'Este guia explica, passo a passo, como usar o painel de especialista: companheiros, marcações, serviços, horários, mentorias, engajamento e as regras que protegem a tua página. Foi escrito para quem está a começar — sem jargão desnecessário.',
    ctaPanfilo: 'Abrir a página do Panfilo.ai',
    ctaBusiness: 'Abrir HIMMIH Business',
    ctaAds: 'Abrir HIMMIH Ads',
    ctaServices: 'Ir a Serviços',
    ctaSchedule: 'Ir a Horário',
    sections: build([
      {
        heading: 'Por onde começar',
        paragraphs: [
          'O painel junta o que um especialista precisa no dia a dia: publicar, responder, receber marcações e acompanhar o que corre bem.',
          'Não precisas de saber tudo de uma vez. Segue as secções abaixo na ordem, ou salta para o tema que te falta agora.',
        ],
        items: [
          'Confirma que a tua página de especialista está activa e, quando possível, verificada.',
          'Completa o perfil (nome, foto, cartaz): é o que o membro vê antes de te contactar.',
          'Publica com regularidade e responde com clareza — isso alimenta companheiros e marcações.',
        ],
      },
      {
        heading: 'Alcançar mais companheiros',
        paragraphs: [
          `Na HIMMIH TRIP, “companheiros” são pessoas que te acompanham. Precisas de pelo menos ${COMPANIONS_SPECIALIST} companheiros para registar a página de especialista, e de ${COMPANIONS_SERVICES} para criares serviços.`,
          'Companheiros crescem com confiança: conteúdo útil, presença constante e conversa real nos comentários — não com atalhos.',
        ],
        items: [
          'Publica posts e Shorts que resolvam dúvidas reais do teu público (vistos, estudos, trabalho, família).',
          'Responde aos comentários desta semana: quem sente que foi ouvido acompanha-te com mais facilidade.',
          'Mantém histórias e publicações regulares; o painel mostra metas simples para a semana.',
          'Partilha a tua página pública e o teu trabalho — nunca peças dados sensíveis em troca de “seguir”.',
        ],
      },
      {
        heading: 'Alcançar mais marcações',
        paragraphs: [
          'Uma marcação acontece quando um membro escolhe um serviço teu e um horário livre. Quanto mais claros forem o serviço, o preço e a disponibilidade, mais fácil é marcar.',
          'Marcações aprovadas e concluídas são o sinal mais forte de que o teu trabalho está a servir pessoas reais.',
        ],
        items: [
          'Cria serviços com título, descrição, duração e preço fáceis de perceber.',
          'Mantém o horário semanal actualizado: buracos e bloqueios claros evitam pedidos impossíveis.',
          'Responde rápido aos pedidos pendentes na Agenda — a espera esfria a decisão.',
          'Depois da sessão, pede (com respeito) uma avaliação: avaliações boas ajudam a próxima marcação.',
        ],
      },
      {
        heading: 'Usar a plataforma como criador ou especialista',
        paragraphs: [
          'Como criador, publicas no feed, em Shorts e em histórias. Como especialista, acrescentas serviços, agenda, Finanças e o Modo Panfilo.ai (só com página verificada).',
          'O painel (Visão geral) resume a semana, as análises, a comunidade, os serviços e a monetização — usa-o como mapa, não como prova de vaidade.',
        ],
        items: [
          'Análises: vê visualizações, interação e companheiros ao longo do tempo.',
          'Conteúdo: a última publicação e o ritmo da semana.',
          'Comunidade: comentários sem resposta desta semana.',
          'Serviços e Agenda: o que está marcado e o que ainda falta aprovar.',
        ],
      },
      {
        heading: 'Serviços e horários',
        paragraphs: [
          'Um serviço é a oferta que o membro reserva (consulta, revisão de documento, sessão de vídeo, etc.). O horário é um calendário semanal único partilhado por todos os teus serviços.',
          `Só podes criar serviços depois de teres pelo menos ${COMPANIONS_SERVICES} companheiros. Até lá, prepara o perfil e o conteúdo.`,
        ],
        items: [
          'Define duração, preço, moeda e se a confirmação é automática ou manual.',
          'Escolhe se o serviço admite modo presencial por vídeo (face a face) quando a plataforma o oferece.',
          'Pausa um serviço se precisares de parar novas marcações sem o apagar.',
          'Não removas um serviço com marcações futuras: cancela ou conclui essas marcações primeiro.',
        ],
      },
      {
        heading: 'Mentorias online (chat e vídeo face a face)',
        paragraphs: [
          'Podes ajudar por mensagem e, quando o serviço e a marcação o permitem, por chamada de vídeo dentro da HIMMIH TRIP.',
          'A sala de vídeo da plataforma é para marcações aprovadas em modo vídeo. O pagamento combina-se contigo e com o membro; a plataforma liga as pessoas, não substitui o teu contrato profissional.',
        ],
        items: [
          'Explica no serviço o que está incluído (duração, o que o membro deve trazer, o que não fazes).',
          'Só entra na chamada quando a marcação está aprovada e no horário combinado.',
          'Mantém a conversa profissional: não peças palavras-passe, códigos bancários nem documentos fora do fluxo seguro.',
          'Se não puderes comparecer, avisa cedo e reagenda — a confiança é o teu maior activo.',
        ],
      },
      {
        heading: 'Engajamento e a importância dos comentários',
        paragraphs: [
          'Engajamento é a soma de likes, comentários, partilhas e visualizações. Não é um concurso de números: é prova de que o teu conteúdo ajuda alguém.',
          'Responder a comentários multiplica o alcance: o algoritmo e as pessoas voltam a quem conversa. Um comentário ignorado esfria a conversa; uma resposta útil convida a próxima pergunta — e muitas vezes a uma marcação.',
        ],
        items: [
          'Prioriza os comentários sem resposta desta semana (estão no painel em Comunidade).',
          'Responde com respeito, mesmo a dúvidas simples: quem pergunta pode estar no início do processo.',
          'Convida a continuar no serviço certo (“posso ajudar-te nisto numa consulta”) sem pressão.',
          'Não uses comentários para spam, insultos ou dados privados de terceiros.',
        ],
      },
      {
        heading: 'Regras para não seres banido ou restringido',
        paragraphs: [
          'A plataforma protege membros e especialistas. Quebras graves (fraude, assédio, spam, conteúdo ilegal, burla) podem levar a restrição da página ou banimento da conta.',
          'Segue o que o produto realmente faz: não prometas vistos, não finjas ser autoridade, não peças pagamentos escondidos dentro do chat da plataforma.',
        ],
        items: [
          'Mantém a página e o conteúdo verdadeiros: identidade, preços e o que o serviço inclui.',
          'Não publiques conteúdo ilegal, ódio, spam ou material sexual envolvendo menores.',
          'Não contornes bloqueios, denúncias ou decisões de moderação.',
          'Trata dados de clientes com cuidado: só o necessário, só nos sítios certos da plataforma.',
          'Se a página for desactivada ou rejeitada, lê a mensagem da equipa e corrige o que pedirem.',
        ],
      },
      {
        heading: 'Preparar o processo de um cliente com o Panfilo.ai',
        paragraphs: [
          'Como especialista, podes orientar o cliente e, em paralelo, o membro pode preparar o próprio processo com o Panfilo.ai — plano, documentos, entrevistas e pedidos de proposta a especialistas verificados.',
          'O Modo Panfilo.ai (no teu painel) deixa o Panfilo.ai pedir-te propostas quando um membro precisa de ajuda humana. Só está disponível com página verificada; tu defines se recebes pedidos e quantos.',
        ],
        items: [
          'Usa o botão abaixo para abrir a página do Panfilo.ai e perceber o que o membro já conhece.',
          'Quando receberes um pedido Panfilo.ai, responde com uma proposta clara (âmbito, prazo, preço).',
          'Nunca peças palavras-passe nem pagamentos dentro da conversa do Panfilo.ai — o pagamento combina-se fora, como no resto das marcações.',
        ],
      },
      {
        heading: 'HIMMIH Business',
        paragraphs: [
          'O HIMMIH Business é o espaço das organizações: planos, equipa, Talentos (empregos), Panfilo.ai para empresas e loja. Se representas uma organização, pode interessar-te abrir o Business a partir daqui.',
          'A sessão passa por um início de sessão dedicado (não partilha o cookie do site social).',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        paragraphs: [
          'O HIMMIH Ads é o gestor de anúncios da plataforma. Serve para campanhas que respeitam as políticas de publicidade da HIMMIH TRIP (incluindo regras mais estritas em temas sensíveis).',
          'Se quiseres alcançar mais pessoas com anúncios, abre o Ads pelo botão abaixo. Também aqui o início de sessão é próprio do Ads.',
        ],
      },
    ]),
  },

  en: {
    kicker: 'HIMMIH TRIP',
    title: 'Creator education',
    intro: 'This guide walks you through the specialist hub: companions, bookings, services, schedule, mentoring, engagement and the rules that protect your page. Written for beginners — clear steps, no needless jargon.',
    ctaPanfilo: 'Open the Panfilo.ai page',
    ctaBusiness: 'Open HIMMIH Business',
    ctaAds: 'Open HIMMIH Ads',
    ctaServices: 'Go to Services',
    ctaSchedule: 'Go to Schedule',
    sections: build([
      {
        heading: 'Where to start',
        paragraphs: [
          'The hub brings together what a specialist needs day to day: publish, reply, take bookings and see what is working.',
          'You do not need everything at once. Follow the sections in order, or jump to what you need now.',
        ],
        items: [
          'Make sure your specialist page is active and, when you can, verified.',
          'Complete your profile (name, photo, cover): that is what members see before contacting you.',
          'Publish regularly and reply clearly — that grows companions and bookings.',
        ],
      },
      {
        heading: 'Reach more companions',
        paragraphs: [
          `On HIMMIH TRIP, “companions” are people who accompany you. You need at least ${COMPANIONS_SPECIALIST} companions to register a specialist page, and ${COMPANIONS_SERVICES} to create services.`,
          'Companions grow from trust: useful content, steady presence and real conversation in comments — not shortcuts.',
        ],
        items: [
          'Publish posts and Shorts that answer real questions (visas, study, work, family).',
          'Reply to this week’s comments: people who feel heard are more likely to accompany you.',
          'Keep a steady rhythm of stories and posts; the hub shows simple weekly goals.',
          'Share your public page and your work — never trade sensitive data for “follow”.',
        ],
      },
      {
        heading: 'Reach more bookings',
        paragraphs: [
          'A booking happens when a member picks one of your services and an open slot. Clear services, prices and availability make booking easier.',
          'Approved and completed bookings are the strongest signal that your work helps real people.',
        ],
        items: [
          'Create services with a plain title, description, duration and price.',
          'Keep the weekly schedule up to date: clear gaps and blocks avoid impossible requests.',
          'Answer pending Agenda requests quickly — delay cools the decision.',
          'After a session, kindly invite a review: good reviews help the next booking.',
        ],
      },
      {
        heading: 'Using the platform as a creator or specialist',
        paragraphs: [
          'As a creator you publish to the feed, Shorts and stories. As a specialist you also add services, schedule, Finance and Panfilo.ai Mode (verified pages only).',
          'Overview summarises the week, analytics, community, services and monetisation — use it as a map, not a vanity score.',
        ],
        items: [
          'Analytics: views, engagement and companions over time.',
          'Content: your latest post and this week’s pace.',
          'Community: unanswered comments from this week.',
          'Services and Agenda: what is booked and what still needs approval.',
        ],
      },
      {
        heading: 'Services and schedule',
        paragraphs: [
          'A service is what the member books (consultation, document review, video session, and so on). The schedule is one weekly calendar shared by all your services.',
          `You can create services only after you have at least ${COMPANIONS_SERVICES} companions. Until then, build your profile and content.`,
        ],
        items: [
          'Set duration, price, currency and whether confirmation is automatic or manual.',
          'Choose whether the service allows face-to-face video when the platform offers it.',
          'Pause a service if you need to stop new bookings without deleting it.',
          'Do not remove a service that still has upcoming bookings — cancel or complete those first.',
        ],
      },
      {
        heading: 'Online mentoring (chat and face-to-face video)',
        paragraphs: [
          'You can help by message and, when the service and booking allow it, by video call inside HIMMIH TRIP.',
          'The platform video room is for approved video bookings. Payment is agreed between you and the member; HIMMIH TRIP connects people — it does not replace your professional agreement.',
        ],
        items: [
          'State in the service what is included (length, what to bring, what you do not do).',
          'Join the call only when the booking is approved and at the agreed time.',
          'Stay professional: never ask for passwords, bank codes or documents outside safe flows.',
          'If you cannot attend, say so early and reschedule — trust is your main asset.',
        ],
      },
      {
        heading: 'Engagement and why comments matter',
        paragraphs: [
          'Engagement is likes, comments, shares and views. It is not a vanity contest — it shows that your content helps someone.',
          'Replying to comments multiplies reach: people (and ranking) return to creators who converse. An ignored comment cools the thread; a useful reply invites the next question — and often a booking.',
        ],
        items: [
          'Prioritise this week’s unanswered comments (Community on the hub).',
          'Reply respectfully even to simple questions: the asker may be at the start of their journey.',
          'Invite them to the right service (“I can help with this in a consultation”) without pressure.',
          'Never use comments for spam, insults or other people’s private data.',
        ],
      },
      {
        heading: 'Rules so you are not banned or restricted',
        paragraphs: [
          'The platform protects members and specialists. Serious breaches (fraud, harassment, spam, illegal content, scams) can restrict your page or ban the account.',
          'Match what the product actually does: do not promise visas, do not pretend to be an authority, do not ask for hidden payments inside platform chat.',
        ],
        items: [
          'Keep your page and content truthful: identity, prices and what the service includes.',
          'Do not post illegal content, hate, spam or sexual material involving minors.',
          'Do not bypass blocks, reports or moderation decisions.',
          'Handle client data carefully: only what is needed, only in the right places on the platform.',
          'If your page is deactivated or rejected, read the team message and fix what they ask.',
        ],
      },
      {
        heading: 'Prepare a client’s process with Panfilo.ai',
        paragraphs: [
          'As a specialist you guide the client; the member can also prepare their own process with Panfilo.ai — plan, documents, interviews and quote requests to verified specialists.',
          'Panfilo.ai Mode (on your hub) lets Panfilo.ai ask you for proposals when a member needs a human. It requires a verified page; you choose whether you receive requests and how many.',
        ],
        items: [
          'Use the button below to open the Panfilo.ai page and see what members already learn there.',
          'When you get a Panfilo.ai request, reply with a clear proposal (scope, timing, price).',
          'Never ask for passwords or payments inside the Panfilo.ai chat — payment is agreed as with other bookings.',
        ],
      },
      {
        heading: 'HIMMIH Business',
        paragraphs: [
          'HIMMIH Business is for organisations: plans, team, Talent (jobs), Panfilo.ai for business and the shop. If you represent an organisation, you may want to open Business from here.',
          'Sign-in uses a dedicated handoff (it does not share the social site cookie).',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        paragraphs: [
          'HIMMIH Ads is the platform’s ad manager for campaigns that follow HIMMIH TRIP advertising policies (including stricter rules for sensitive topics).',
          'If you want to reach more people with ads, open Ads with the button below. Ads also uses its own sign-in handoff.',
        ],
      },
    ]),
  },

  es: {
    kicker: 'HIMMIH TRIP',
    title: 'Formación de creador',
    intro: 'Esta guía explica el panel de especialista: compañeros, citas, servicios, horario, mentorías, interacción y las reglas que protegen tu página. Pensada para quien empieza — pasos claros, sin jerga innecesaria.',
    ctaPanfilo: 'Abrir la página de Panfilo.ai',
    ctaBusiness: 'Abrir HIMMIH Business',
    ctaAds: 'Abrir HIMMIH Ads',
    ctaServices: 'Ir a Servicios',
    ctaSchedule: 'Ir a Horario',
    sections: build([
      {
        heading: 'Por dónde empezar',
        paragraphs: [
          'El panel reúne lo que un especialista necesita cada día: publicar, responder, recibir citas y ver qué funciona.',
          'No hace falta saberlo todo de golpe. Sigue las secciones en orden o salta a lo que te falte ahora.',
        ],
        items: [
          'Confirma que tu página de especialista está activa y, si puedes, verificada.',
          'Completa el perfil (nombre, foto, portada): es lo que el miembro ve antes de contactarte.',
          'Publica con regularidad y responde con claridad: eso aumenta compañeros y citas.',
        ],
      },
      {
        heading: 'Conseguir más compañeros',
        paragraphs: [
          `En HIMMIH TRIP, los “compañeros” son quienes te acompañan. Necesitas al menos ${COMPANIONS_SPECIALIST} para registrar la página de especialista y ${COMPANIONS_SERVICES} para crear servicios.`,
          'Los compañeros crecen con confianza: contenido útil, presencia constante y conversación real en los comentarios — no con atajos.',
        ],
        items: [
          'Publica posts y Shorts que resuelvan dudas reales (visados, estudios, trabajo, familia).',
          'Responde a los comentarios de esta semana: quien se siente oído te acompaña con más facilidad.',
          'Mantén un ritmo de historias y publicaciones; el panel muestra metas semanales simples.',
          'Comparte tu página pública y tu trabajo — nunca pidas datos sensibles a cambio de “seguir”.',
        ],
      },
      {
        heading: 'Conseguir más citas',
        paragraphs: [
          'Una cita ocurre cuando un miembro elige un servicio tuyo y un hueco libre. Cuanto más claros sean el servicio, el precio y la disponibilidad, más fácil es reservar.',
          'Las citas aprobadas y completadas son la señal más fuerte de que tu trabajo ayuda a personas reales.',
        ],
        items: [
          'Crea servicios con título, descripción, duración y precio fáciles de entender.',
          'Mantén el horario semanal al día: huecos y bloqueos claros evitan peticiones imposibles.',
          'Responde pronto a las peticiones pendientes en Agenda: la espera enfría la decisión.',
          'Después de la sesión, invita con respeto a una valoración: las buenas valoraciones ayudan a la siguiente cita.',
        ],
      },
      {
        heading: 'Usar la plataforma como creador o especialista',
        paragraphs: [
          'Como creador publicas en el feed, Shorts e historias. Como especialista añades servicios, agenda, Finanzas y el Modo Panfilo.ai (solo con página verificada).',
          'La vista general resume la semana, los análisis, la comunidad, los servicios y la monetización: úsala como mapa, no como vanidad.',
        ],
        items: [
          'Análisis: visualizaciones, interacción y compañeros a lo largo del tiempo.',
          'Contenido: la última publicación y el ritmo de la semana.',
          'Comunidad: comentarios sin respuesta de esta semana.',
          'Servicios y Agenda: lo reservado y lo que aún falta aprobar.',
        ],
      },
      {
        heading: 'Servicios y horarios',
        paragraphs: [
          'Un servicio es lo que el miembro reserva (consulta, revisión de documento, sesión de vídeo, etc.). El horario es un calendario semanal único compartido por todos tus servicios.',
          `Solo puedes crear servicios cuando tengas al menos ${COMPANIONS_SERVICES} compañeros. Hasta entonces, prepara el perfil y el contenido.`,
        ],
        items: [
          'Define duración, precio, moneda y si la confirmación es automática o manual.',
          'Elige si el servicio admite vídeo cara a cara cuando la plataforma lo ofrece.',
          'Pausa un servicio si necesitas detener nuevas citas sin borrarlo.',
          'No elimines un servicio con citas futuras: cancélalas o conclúyelas antes.',
        ],
      },
      {
        heading: 'Mentorías en línea (chat y vídeo cara a cara)',
        paragraphs: [
          'Puedes ayudar por mensaje y, cuando el servicio y la cita lo permiten, por videollamada dentro de HIMMIH TRIP.',
          'La sala de vídeo de la plataforma es para citas de vídeo aprobadas. El pago se acuerda contigo y el miembro; la plataforma conecta personas, no sustituye tu acuerdo profesional.',
        ],
        items: [
          'Explica en el servicio qué incluye (duración, qué traer, qué no haces).',
          'Entra a la llamada solo con la cita aprobada y a la hora acordada.',
          'Mantén el tono profesional: no pidas contraseñas, códigos bancarios ni documentos fuera de los flujos seguros.',
          'Si no puedes asistir, avisa pronto y reprograma: la confianza es tu mayor activo.',
        ],
      },
      {
        heading: 'Interacción y la importancia de los comentarios',
        paragraphs: [
          'La interacción son “me gusta”, comentarios, compartidos y vistas. No es un concurso de números: demuestra que tu contenido ayuda a alguien.',
          'Responder comentarios multiplica el alcance: la gente vuelve a quien conversa. Un comentario ignorado enfría el hilo; una respuesta útil invita a la siguiente pregunta — y a menudo a una cita.',
        ],
        items: [
          'Prioriza los comentarios sin respuesta de esta semana (Comunidad en el panel).',
          'Responde con respeto incluso a dudas simples: quien pregunta puede estar al inicio del proceso.',
          'Invita al servicio adecuado (“puedo ayudarte con esto en una consulta”) sin presión.',
          'No uses los comentarios para spam, insultos ni datos privados de terceros.',
        ],
      },
      {
        heading: 'Reglas para no ser banido o restringido',
        paragraphs: [
          'La plataforma protege a miembros y especialistas. Faltas graves (fraude, acoso, spam, contenido ilegal, estafas) pueden restringir tu página o banir la cuenta.',
          'Alinea lo que dices con lo que el producto hace: no prometas visados, no finjas ser una autoridad, no pidas pagos ocultos dentro del chat de la plataforma.',
        ],
        items: [
          'Mantén la página y el contenido veraces: identidad, precios y qué incluye el servicio.',
          'No publiques contenido ilegal, odio, spam ni material sexual que involucre menores.',
          'No eludas bloqueos, denuncias ni decisiones de moderación.',
          'Trata los datos de clientes con cuidado: solo lo necesario, solo en los sitios correctos de la plataforma.',
          'Si la página se desactiva o rechaza, lee el mensaje del equipo y corrige lo que pidan.',
        ],
      },
      {
        heading: 'Preparar el proceso de un cliente con Panfilo.ai',
        paragraphs: [
          'Como especialista orientas al cliente; el miembro también puede preparar su propio proceso con Panfilo.ai — plan, documentos, entrevistas y peticiones de propuesta a especialistas verificados.',
          'El Modo Panfilo.ai (en tu panel) permite que Panfilo.ai te pida propuestas cuando un miembro necesita ayuda humana. Requiere página verificada; tú decides si recibes peticiones y cuántas.',
        ],
        items: [
          'Usa el botón de abajo para abrir la página de Panfilo.ai y ver lo que el miembro ya conoce.',
          'Cuando recibas una petición Panfilo.ai, responde con una propuesta clara (alcance, plazo, precio).',
          'Nunca pidas contraseñas ni pagos dentro del chat de Panfilo.ai: el pago se acuerda como en el resto de las citas.',
        ],
      },
      {
        heading: 'HIMMIH Business',
        paragraphs: [
          'HIMMIH Business es el espacio de las organizaciones: planes, equipo, Talentos (empleos), Panfilo.ai para empresas y tienda. Si representas una organización, puede interesarte abrir Business desde aquí.',
          'El inicio de sesión usa un acceso dedicado (no comparte la cookie del sitio social).',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        paragraphs: [
          'HIMMIH Ads es el gestor de anuncios de la plataforma, para campañas que respetan las políticas publicitarias de HIMMIH TRIP (con reglas más estrictas en temas sensibles).',
          'Si quieres llegar a más personas con anuncios, abre Ads con el botón de abajo. También aquí el inicio de sesión es propio de Ads.',
        ],
      },
    ]),
  },

  fr: {
    kicker: 'HIMMIH TRIP',
    title: 'Formation créateur',
    intro: 'Ce guide explique le tableau de bord spécialiste : compagnons, rendez-vous, services, horaires, mentorat, engagement et les règles qui protègent ta page. Écrit pour les débutants — étapes claires, sans jargon inutile.',
    ctaPanfilo: 'Ouvrir la page Panfilo.ai',
    ctaBusiness: 'Ouvrir HIMMIH Business',
    ctaAds: 'Ouvrir HIMMIH Ads',
    ctaServices: 'Aller aux Services',
    ctaSchedule: 'Aller aux Horaires',
    sections: build([
      {
        heading: 'Par où commencer',
        paragraphs: [
          'Le tableau de bord rassemble ce dont un spécialiste a besoin au quotidien : publier, répondre, recevoir des rendez-vous et voir ce qui fonctionne.',
          'Tu n’as pas besoin de tout savoir d’un coup. Suis les sections dans l’ordre, ou va directement à ce qui te manque.',
        ],
        items: [
          'Vérifie que ta page spécialiste est active et, si possible, vérifiée.',
          'Complète le profil (nom, photo, couverture) : c’est ce que le membre voit avant de te contacter.',
          'Publie régulièrement et réponds clairement — cela fait croître compagnons et rendez-vous.',
        ],
      },
      {
        heading: 'Attirer plus de compagnons',
        paragraphs: [
          `Sur HIMMIH TRIP, les « compagnons » sont les personnes qui t’accompagnent. Il en faut au moins ${COMPANIONS_SPECIALIST} pour enregistrer une page spécialiste, et ${COMPANIONS_SERVICES} pour créer des services.`,
          'Les compagnons naissent de la confiance : contenu utile, présence régulière et vraie conversation dans les commentaires — pas de raccourcis.',
        ],
        items: [
          'Publie des posts et Shorts qui répondent à de vraies questions (visas, études, travail, famille).',
          'Réponds aux commentaires de cette semaine : qui se sent entendu t’accompagne plus facilement.',
          'Garde un rythme d’histoires et de publications ; le tableau montre des objectifs hebdomadaires simples.',
          'Partage ta page publique et ton travail — ne demande jamais de données sensibles en échange d’un « suivi ».',
        ],
      },
      {
        heading: 'Obtenir plus de rendez-vous',
        paragraphs: [
          'Un rendez-vous a lieu quand un membre choisit un de tes services et un créneau libre. Plus le service, le prix et les disponibilités sont clairs, plus la réservation est simple.',
          'Les rendez-vous approuvés et terminés sont le signal le plus fort que ton travail aide de vraies personnes.',
        ],
        items: [
          'Crée des services avec un titre, une description, une durée et un prix faciles à comprendre.',
          'Tiens l’horaire hebdomadaire à jour : créneaux et blocages clairs évitent les demandes impossibles.',
          'Réponds vite aux demandes en attente dans l’Agenda — l’attente refroidit la décision.',
          'Après la séance, invite poliment à un avis : les bons avis aident le prochain rendez-vous.',
        ],
      },
      {
        heading: 'Utiliser la plateforme comme créateur ou spécialiste',
        paragraphs: [
          'Comme créateur, tu publies dans le fil, les Shorts et les histoires. Comme spécialiste, tu ajoutes services, agenda, Finances et le Mode Panfilo.ai (page vérifiée uniquement).',
          'La vue d’ensemble résume la semaine, les analyses, la communauté, les services et la monétisation — utilise-la comme carte, pas comme vanité.',
        ],
        items: [
          'Analyses : vues, interaction et compagnons dans le temps.',
          'Contenu : ta dernière publication et le rythme de la semaine.',
          'Communauté : commentaires sans réponse cette semaine.',
          'Services et Agenda : ce qui est réservé et ce qui reste à approuver.',
        ],
      },
      {
        heading: 'Services et horaires',
        paragraphs: [
          'Un service est ce que le membre réserve (consultation, relecture de document, séance vidéo, etc.). L’horaire est un calendrier hebdomadaire unique partagé par tous tes services.',
          `Tu ne peux créer des services qu’avec au moins ${COMPANIONS_SERVICES} compagnons. D’ici là, prépare le profil et le contenu.`,
        ],
        items: [
          'Définis durée, prix, devise et si la confirmation est automatique ou manuelle.',
          'Choisis si le service autorise la vidéo en face à face lorsque la plateforme l’offre.',
          'Mets un service en pause pour stopper les nouvelles réservations sans le supprimer.',
          'Ne supprime pas un service avec des rendez-vous à venir : annule-les ou termine-les d’abord.',
        ],
      },
      {
        heading: 'Mentorat en ligne (chat et vidéo face à face)',
        paragraphs: [
          'Tu peux aider par message et, quand le service et le rendez-vous le permettent, par appel vidéo dans HIMMIH TRIP.',
          'La salle vidéo de la plateforme est réservée aux rendez-vous vidéo approuvés. Le paiement s’accorde entre toi et le membre ; HIMMIH TRIP relie les personnes, sans remplacer ton accord professionnel.',
        ],
        items: [
          'Indique dans le service ce qui est inclus (durée, quoi apporter, ce que tu ne fais pas).',
          'Rejoins l’appel seulement si le rendez-vous est approuvé et à l’heure convenue.',
          'Reste professionnel : ne demande jamais mots de passe, codes bancaires ni documents hors des flux sûrs.',
          'Si tu ne peux pas venir, préviens tôt et reprogramme — la confiance est ton principal actif.',
        ],
      },
      {
        heading: 'Engagement et l’importance des commentaires',
        paragraphs: [
          'L’engagement, ce sont les likes, commentaires, partages et vues. Ce n’est pas un concours de chiffres : cela montre que ton contenu aide quelqu’un.',
          'Répondre aux commentaires multiplie la portée : les gens reviennent vers qui converse. Un commentaire ignoré refroidit le fil ; une réponse utile invite à la question suivante — et souvent à un rendez-vous.',
        ],
        items: [
          'Priorise les commentaires sans réponse de cette semaine (Communauté sur le tableau).',
          'Réponds avec respect même aux questions simples : la personne peut être au début du parcours.',
          'Invite vers le bon service (« je peux t’aider lors d’une consultation ») sans pression.',
          'N’utilise pas les commentaires pour du spam, des insultes ou des données privées de tiers.',
        ],
      },
      {
        heading: 'Règles pour ne pas être banni ou restreint',
        paragraphs: [
          'La plateforme protège membres et spécialistes. Des manquements graves (fraude, harcèlement, spam, contenu illégal, arnaques) peuvent restreindre ta page ou bannir le compte.',
          'Aligne tes propos sur ce que le produit fait vraiment : ne promets pas de visas, ne te fais pas passer pour une autorité, ne demande pas de paiements cachés dans le chat de la plateforme.',
        ],
        items: [
          'Garde une page et un contenu sincères : identité, prix et contenu du service.',
          'Ne publie pas de contenu illégal, de haine, de spam ni de matériel sexuel impliquant des mineurs.',
          'Ne contourne pas les blocages, signalements ou décisions de modération.',
          'Traite les données clients avec soin : seulement le nécessaire, seulement aux bons endroits de la plateforme.',
          'Si la page est désactivée ou refusée, lis le message de l’équipe et corrige ce qu’ils demandent.',
        ],
      },
      {
        heading: 'Préparer le dossier d’un client avec Panfilo.ai',
        paragraphs: [
          'Comme spécialiste tu guides le client ; le membre peut aussi préparer son propre parcours avec Panfilo.ai — plan, documents, entretiens et demandes de devis aux spécialistes vérifiés.',
          'Le Mode Panfilo.ai (sur ton tableau) permet à Panfilo.ai de te demander des propositions quand un membre a besoin d’un humain. Il faut une page vérifiée ; tu choisis si tu reçois des demandes et combien.',
        ],
        items: [
          'Utilise le bouton ci-dessous pour ouvrir la page Panfilo.ai et voir ce que le membre y apprend déjà.',
          'Quand tu reçois une demande Panfilo.ai, réponds avec une proposition claire (périmètre, délai, prix).',
          'Ne demande jamais mots de passe ni paiements dans le chat Panfilo.ai — le paiement s’accorde comme pour les autres rendez-vous.',
        ],
      },
      {
        heading: 'HIMMIH Business',
        paragraphs: [
          'HIMMIH Business est l’espace des organisations : plans, équipe, Talent (emplois), Panfilo.ai pour les entreprises et boutique. Si tu représentes une organisation, tu peux ouvrir Business depuis ici.',
          'La connexion passe par un accès dédié (sans partager le cookie du site social).',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        paragraphs: [
          'HIMMIH Ads est le gestionnaire de publicités de la plateforme, pour des campagnes conformes aux politiques publicitaires HIMMIH TRIP (règles plus strictes sur les sujets sensibles).',
          'Pour toucher plus de personnes avec des annonces, ouvre Ads via le bouton ci-dessous. La connexion Ads est aussi dédiée.',
        ],
      },
    ]),
  },

  sw: {
    kicker: 'HIMMIH TRIP',
    title: 'Elimu ya mtayarishaji',
    intro: 'Mwongozo huu unaeleza paneli ya mtaalamu: wenza, miadi, huduma, ratiba, ushauri, ushiriki na sheria zinazolinda ukurasa wako. Umeandikwa kwa anayeanza — hatua wazi, bila maneno magumu yasiyo ya lazima.',
    ctaPanfilo: 'Fungua ukurasa wa Panfilo.ai',
    ctaBusiness: 'Fungua HIMMIH Business',
    ctaAds: 'Fungua HIMMIH Ads',
    ctaServices: 'Nenda kwenye Huduma',
    ctaSchedule: 'Nenda kwenye Ratiba',
    sections: build([
      {
        heading: 'Anzia wapi',
        paragraphs: [
          'Paneli inaunganisha yanayohitajika kila siku: kuchapisha, kujibu, kupokea miadi na kuona kinachofanya kazi.',
          'Huhitaji kujua yote kwa mara moja. Fuata sehemu kwa mpangilio, au ruka hadi unachokihitaji sasa.',
        ],
        items: [
          'Hakikisha ukurasa wako wa mtaalamu ni hai na, inapowezekana, umethibitishwa.',
          'Kamilisha wasifu (jina, picha, bango): ndivyo mwanachama anavyokuona kabla ya kuwasiliana.',
          'Chapisha mara kwa mara na ujibu wazi — hiyo inaongeza wenza na miadi.',
        ],
      },
      {
        heading: 'Kupata wenza zaidi',
        paragraphs: [
          `Katika HIMMIH TRIP, “wenza” ni watu wanaokuandamana. Unahitaji angalau ${COMPANIONS_SPECIALIST} ili kusajili ukurasa wa mtaalamu, na ${COMPANIONS_SERVICES} ili kuunda huduma.`,
          'Wenza hukua kwa uaminifu: maudhui yenye manufaa, uwepo thabiti na mazungumzo halisi kwenye maoni — si njia za mkato.',
        ],
        items: [
          'Chapisha machapisho na Shorts zinazojibu maswali halisi (visa, masomo, kazi, familia).',
          'Jibu maoni ya wiki hii: anayehisi amesikilizwa hukufuata kwa urahisi zaidi.',
          'Dumisha mdundo wa hadithi na machapisho; paneli inaonyesha malengo rahisi ya wiki.',
          'Shiriki ukurasa wako wa umma na kazi yako — usiombe data nyeti kwa ajili ya “kufuatilia”.',
        ],
      },
      {
        heading: 'Kupata miadi zaidi',
        paragraphs: [
          'Miadi hutokea mwanachama anapochagua huduma yako na muda ulio wazi. Kadri huduma, bei na upatikanaji vinavyoeleweka, ndivyo uhifadhi unavyokuwa rahisi.',
          'Miadi iliyoidhinishwa na kukamilika ni ishara yenye nguvu kwamba kazi yako inasaidia watu halisi.',
        ],
        items: [
          'Unda huduma zenye kichwa, maelezo, muda na bei zinazoeleweka.',
          'Dumisha ratiba ya wiki: mapengo na vizuizi wazi huepusha maombi yasiyowezekana.',
          'Jibu haraka maombi yanayosubiri kwenye Ajenda — kusubiri kunapunguza uamuzi.',
          'Baada ya kikao, alika kwa heshima ukaguzi: maoni mazuri husaidia miadi ijayo.',
        ],
      },
      {
        heading: 'Kutumia jukwaa kama mtayarishaji au mtaalamu',
        paragraphs: [
          'Kama mtayarishaji unachapisha kwenye feed, Shorts na hadithi. Kama mtaalamu unaongeza huduma, ajenda, Fedha na Hali ya Panfilo.ai (ukurasa uliothibitishwa pekee).',
          'Muhtasari wa paneli unaonyesha wiki, uchambuzi, jamii, huduma na mapato — tumia kama ramani, si kiburi.',
        ],
        items: [
          'Uchambuzi: maoni, ushiriki na wenza kwa muda.',
          'Maudhui: chapisho la hivi karibuni na mdundo wa wiki.',
          'Jamii: maoni yasiyojibiwa wiki hii.',
          'Huduma na Ajenda: yaliyohifadhiwa na yanayosubiri idhini.',
        ],
      },
      {
        heading: 'Huduma na ratiba',
        paragraphs: [
          'Huduma ndiyo mwanachama anayohifadhi (ushauri, ukaguzi wa hati, kikao cha video, n.k.). Ratiba ni kalenda moja ya wiki inayoshirikiwa na huduma zako zote.',
          `Unaweza kuunda huduma tu ukiwa na angalau ${COMPANIONS_SERVICES} wenza. Hadi hapo, andaa wasifu na maudhui.`,
        ],
        items: [
          'Weka muda, bei, sarafu na kama uthibitisho ni wa kiotomatiki au wa mkono.',
          'Chagua kama huduma inaruhusu video uso kwa uso jukwaa linapotoa.',
          'Sitisha huduma ukihitaji kuzuia miadi mpya bila kuifuta.',
          'Usifute huduma yenye miadi ijayo: ghairi au kamilisha kwanza.',
        ],
      },
      {
        heading: 'Ushauri mtandaoni (gumzo na video uso kwa uso)',
        paragraphs: [
          'Unaweza kusaidia kwa ujumbe na, huduma na miadi zinaporuhusu, kwa video ndani ya HIMMIH TRIP.',
          'Chumba cha video cha jukwaa ni kwa miadi ya video iliyoidhinishwa. Malipo yanakubaliwa kati yako na mwanachama; HIMMIH TRIP inaunganisha watu — haibadilishi makubaliano yako ya kitaalamu.',
        ],
        items: [
          'Eleza kwenye huduma kinachojumuishwa (muda, nini cha kuleta, usichofanya).',
          'Jiunge na simu tu miadi ikisha idhinishwa na kwa saa iliyokubaliwa.',
          'Endelea kuwa mtaalamu: usiombe nywila, misimbo ya benki wala hati nje ya mtiririko salama.',
          'Usipoweza kuhudhuria, juulishe mapema na panga upya — uaminifu ndio rasilimali yako kuu.',
        ],
      },
      {
        heading: 'Ushiriki na umuhimu wa maoni',
        paragraphs: [
          'Ushiriki ni likes, maoni, kushiriki na maoni ya kutazama. Si shindano la nambari: inaonyesha maudhui yako yanamsaidia mtu.',
          'Kujibu maoni kunaongeza ufikiaji: watu hurudi kwa anayezungumza. Maoni yaliyopuuzwa hupunguza mazungumzo; jibu lenye manufaa linaalika swali linalofuata — na mara nyingi miadi.',
        ],
        items: [
          'Tanguliza maoni yasiyojibiwa wiki hii (Jamii kwenye paneli).',
          'Jibu kwa heshima hata maswali rahisi: anauliza anaweza kuwa mwanzoni mwa safari.',
          'Alika kwenye huduma sahihi (“naweza kukusaidia katika ushauri”) bila shinikizo.',
          'Usitumie maoni kwa spam, matusi wala data binafsi za wengine.',
        ],
      },
      {
        heading: 'Sheria ili usipigwe marufuku au kuzuiliwa',
        paragraphs: [
          'Jukwaa linawalinda wanachama na wataalamu. Ukiukaji mkubwa (udanganyifu, unyanyasaji, spam, maudhui haramu, ulaghai) unaweza kuzuia ukurasa au kupiga marufuku akaunti.',
          'Linganisha unachosema na jukwaa linalofanya: usiaahidi visa, usijifanye mamlaka, usiombe malipo ya siri ndani ya gumzo la jukwaa.',
        ],
        items: [
          'Dumisha ukurasa na maudhui ya kweli: utambulisho, bei na kinachojumuishwa kwenye huduma.',
          'Usichapishe maudhui haramu, chuki, spam wala nyenzo za ngono zinazohusisha watoto.',
          'Usipite vizuizi, ripoti wala maamuzi ya usimamizi.',
          'Shughulikia data za wateja kwa uangalifu: tu zinazohitajika, tu mahali sahihi kwenye jukwaa.',
          'Ukurasa ukizimwa au kukataliwa, soma ujumbe wa timu na rekebisha wanavyoomba.',
        ],
      },
      {
        heading: 'Kuandaa mchakato wa mteja na Panfilo.ai',
        paragraphs: [
          'Kama mtaalamu unaongoza mteja; mwanachama pia anaweza kuandaa mchakato wake na Panfilo.ai — mpango, hati, mahojiano na maombi ya pendekezo kwa wataalamu waliohakikiwa.',
          'Hali ya Panfilo.ai (kwenye paneli yako) inaruhusu Panfilo.ai kukuomba mapendekezo mwanachama anapohitaji msaada wa binadamu. Inahitaji ukurasa uliothibitishwa; wewe unaamua kama unapokea maombi na wangapi.',
        ],
        items: [
          'Tumia kitufe hapa chini kufungua ukurasa wa Panfilo.ai na kuona mwanachama anajifunza nini.',
          'Ukipokea ombi la Panfilo.ai, jibu kwa pendekezo wazi (uwanja, muda, bei).',
          'Usiombe nywila wala malipo ndani ya gumzo la Panfilo.ai — malipo yanakubaliwa kama miadi nyingine.',
        ],
      },
      {
        heading: 'HIMMIH Business',
        paragraphs: [
          'HIMMIH Business ni nafasi ya mashirika: mipango, timu, Vipaji (kazi), Panfilo.ai kwa biashara na duka. Ukiwakilisha shirika, unaweza kufungua Business kutoka hapa.',
          'Kuingia kunatumia ufikiaji maalum (haushiriki cookie ya tovuti ya kijamii).',
        ],
      },
      {
        heading: 'HIMMIH Ads',
        paragraphs: [
          'HIMMIH Ads ni kidhibiti matangazo cha jukwaa, kwa kampeni zinazofuata sera za utangazaji za HIMMIH TRIP (sheria kali zaidi kwa mada nyeti).',
          'Ikiwa unataka kufikia watu zaidi kwa matangazo, fungua Ads kwa kitufe hapa chini. Ads pia ina ufikiaji wake wa kuingia.',
        ],
      },
    ]),
  },
};

export const CREATOR_EDUCATION_SECTION_IDS: readonly string[] = [...SECTION_IDS];
