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
  title: 'Formación de creador',
  heroTitle: 'Formación para CREADORES DE HIMMIH TRIP.',
  seoDescription: 'Formación para creadores de HIMMIH TRIP: compañeros, chats de comunidad, citas, servicios, interacción, recomendaciones de artículos, vídeos de YouTube y reglas — guía clara para especialistas.',
  intro: 'Guía práctica del panel de especialista: **compañeros**, **citas**, **servicios**, **horario**, **mentorías**, **interacción**, **recomendaciones de artículos**, **vídeos de YouTube** y reglas. Pensada para quien empieza — lectura clara, pasos concretos, sin jerga innecesaria.',
  themeLabel: 'Tema',
  searchPlaceholder: 'Buscar en la formación…',
  filterThemes: 'Temas de la formación',
  filterAll: 'Todos los temas',
  emptySearch: 'Ningún tema coincide con la búsqueda. Prueba otras palabras o limpia el filtro.',
  ctaPanfilo: 'Abrir la página de Panfilo.ai',
  ctaBusiness: 'Abrir HIMMIH Business',
  ctaAds: 'Abrir HIMMIH Ads',
  ctaServices: 'Ir a Servicios',
  ctaSchedule: 'Ir a Horario',
  sections: buildSections([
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
};

export default guide;
