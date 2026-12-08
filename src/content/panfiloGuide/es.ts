/**
 * Panfilo.ai guide — one language pack (lazy-loaded on the page).
 */
import type { PanfiloGuide } from './types';
import { sections } from './shared';

export const guide: PanfiloGuide = {
  kicker: 'HIMMIH TRIP',
  title: 'PANFILO.ai',
  heroTitle: 'El perfil de **Panfilo.ai** en HIMMIH TRIP.',
  intro: '**Panfilo.ai** es el asistente de **HIMMIH TRIP** para quien planea viajar, estudiar, trabajar o vivir en otro país. Ayuda a entender el caso, a ordenar lo que falta y a preparar cada etapa. **No decide** un visado y **no sustituye** a un abogado ni a una autoridad.',
  themeLabel: 'Tema',
  searchPlaceholder: 'Buscar en la guía…',
  filterThemes: 'Temas de la guía',
  filterAll: 'Todos los temas',
  emptySearch: 'Ningún tema coincide con la búsqueda. Prueba otras palabras o limpia el filtro.',
  sections: sections([
    {
      heading: 'Qué es',
      quote: 'Una conversación unida a tu plan — **nada cambia** sin tu confirmación.',
      paragraphs: [
        'Es una conversación sobre tu caso, unida a lo que ya está en la plataforma: tu **plan**, tus **documentos**, tus tareas y los **servicios** que existen en **HIMMIH TRIP**.',
        'Nada se cambia, se envía o se reserva sin tu confirmación. Cuando la respuesta necesita a una persona, **Panfilo.ai** pide **propuestas** a especialistas verificados. El pago se acuerda con el especialista. **Panfilo.ai** no pide pagos, contraseñas ni códigos.',
      ],
    },
    {
      heading: 'Qué problemas resuelve',
      quote: 'Sirve cuando el proceso se detiene porque el **siguiente paso** no está claro.',
      paragraphs: ['Sirve para los momentos en que el proceso se detiene porque el siguiente paso no está claro.'],
      items: [
        'No sabes por dónde empezar: cuentas la situación y obtienes un camino, un **plan** y una lista de lo que falta.',
        'Los **documentos** están dispersos o no sabes si un archivo sirve: lo añades y recibes una lectura — si es aceptable, qué corregir y qué falta.',
        'La entrevista te preocupa: entrenas una simulación de visado, de frontera o de protección, o resuelves dudas antes del día.',
        'El caso necesita a una persona y no hay un servicio a medida: **Panfilo.ai** pide **propuestas**. Tú decides si aceptas.',
        'Buscas empleo, alojamiento, comunidades, eventos o un especialista a partir de tu propio caso, dentro de **HIMMIH TRIP**.',
      ],
    },
    {
      heading: 'Cómo se usa',
      quote: 'Empieza por donde estás. Puedes parar y seguir — el plan queda en el **Panel de Viaje**.',
      paragraphs: ['Empieza por donde estás. Puedes parar y seguir más tarde: el plan queda en el **Panel de Viaje**.'],
      items: [
        'Cuenta la situación: origen, destino, estudios, trabajo, familia o plazos.',
        'Revisa el **plan**, las tareas y la lista de **documentos**.',
        'Añade los archivos que ya tienes y lee lo que **Panfilo.ai** dice de cada uno.',
        'Entrena la entrevista, o pregunta lo que aún no está claro.',
        'Si hace falta una persona, pide que los especialistas respondan con una **propuesta**.',
      ],
    },
    {
      heading: 'Cómo se cuenta el uso',
      quote: 'El porcentaje en pantalla es la parte del **margen** de sesión y semana ya usada.',
      paragraphs: [
        'Cada respuesta usa una parte del **margen de la sesión** y del **margen semanal** de tu plan. El porcentaje en pantalla es la parte de ese margen que ya se usó.',
        'Una pregunta corta usa menos que una conversación larga, un documento o una preparación larga. El gasto acompaña el tamaño de lo que pediste y de lo que se respondió.',
        'Antes de la respuesta se reserva lo suficiente. Al final solo queda lo usado, y el resto vuelve a la sesión y a la semana. El porcentaje baja al valor real.',
        'La sesión dura unas horas y luego vuelve a empezar. La semana vuelve a empezar en el ciclo del plan. Cuando se acaba el margen del plan, se usan los **créditos** extra. Los documentos y las fotos tienen un margen semanal aparte.',
      ],
    },
    {
      heading: 'Lo que no hace',
      quote: 'Ayuda a prepararte — **no decide** visados ni habla en nombre de una autoridad.',
      paragraphs: [
        'No aprueba visados, no habla en nombre de un consulado y no es asesoramiento jurídico. La lectura de un documento ayuda a prepararte. No es una decisión de una autoridad.',
        'No pide que pagues dentro de la conversación, ni contraseñas, ni códigos. Una reserva o una propuesta solo avanza después de que confirmes.',
      ],
    },
  ], ['what', 'problems', 'how', 'usage', 'limits']),
  start: 'Abrir mi jornada',
  credits: 'Ver el margen y los créditos',
};

export default guide;
