/**
 * PANFILO.ai — what it is, which problems it takes on, and how usage is counted.
 * No model names and no internal price rules: the member sees the allowance, not the stack.
 */

export type GuideLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

export interface GuideSection {
  id: string;
  heading: string;
  /** Short professional takeaway under the theme title. */
  quote?: string;
  paragraphs: string[];
  items?: string[];
}

export interface PanfiloGuide {
  kicker: string;
  title: string;
  heroTitle: string;
  intro: string;
  themeLabel: string;
  searchPlaceholder: string;
  filterThemes: string;
  filterAll: string;
  emptySearch: string;
  sections: GuideSection[];
  start: string;
  credits: string;
}

const sections = (copy: Omit<GuideSection, 'id'>[], ids: string[]): GuideSection[] =>
  ids.map((id, index) => ({ id, ...copy[index] }));

const IDS = ['what', 'problems', 'how', 'usage', 'limits'] as const;

export const PANFILO_GUIDE: Record<GuideLang, PanfiloGuide> = {
  pt: {
    kicker: 'HIMMIH TRIP',
    title: 'PANFILO.ai',
    heroTitle: 'O perfil do **Panfilo.ai** na HIMMIH TRIP.',
    intro: 'O **Panfilo.ai** é o assistente da **HIMMIH TRIP** para quem está a planear viajar, estudar, trabalhar ou viver noutro país. Ajuda a perceber o caso, a organizar o que falta e a preparar cada etapa. **Não decide** um visto e **não substitui** um advogado nem uma autoridade.',
    themeLabel: 'Tema',
    searchPlaceholder: 'Pesquisar no guia…',
    filterThemes: 'Temas do guia',
    filterAll: 'Todos os temas',
    emptySearch: 'Nenhum tema corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
    sections: sections([
      {
        heading: 'O que é',
        quote: 'Uma conversa ligada ao teu plano — **nada muda** sem a tua confirmação.',
        paragraphs: [
          'É uma conversa sobre o teu caso, ligada ao que já está na plataforma: o teu **plano**, os teus **documentos**, as tarefas e os **serviços** que existem na **HIMMIH TRIP**.',
          'Nada é alterado, enviado ou marcado sem a tua confirmação. Quando a resposta precisa de uma pessoa, o **Panfilo.ai** pede **propostas** a especialistas verificados. O pagamento combina-se com o especialista. O **Panfilo.ai** não pede pagamentos, palavras-passe nem códigos.',
        ],
      },
      {
        heading: 'Que problemas resolve',
        quote: 'Serve quando o processo pára por falta de um **próximo passo** claro.',
        paragraphs: ['Serve para os momentos em que o processo pára por falta de um próximo passo claro.'],
        items: [
          'Não sabes por onde começar: contas a situação e ficas com um caminho, um **plano** e uma lista do que falta.',
          'Os **documentos** estão espalhados ou não sabes se um ficheiro serve: juntas o documento e recebes uma leitura — se está aceitável, o que corrigir e o que ainda falta.',
          'A entrevista preocupa-te: treinas uma simulação de visto, de fronteira ou de proteção, ou esclareces dúvidas antes do dia.',
          'O caso precisa de uma pessoa e não há um serviço à medida: o **Panfilo.ai** pede **propostas**. Tu decides se aceitas.',
          'Procuras emprego, alojamento, comunidades, eventos ou um especialista a partir do teu próprio caso, dentro da **HIMMIH TRIP**.',
        ],
      },
      {
        heading: 'Como se usa',
        quote: 'Começa por onde estás. Podes parar e continuar — o plano fica no **Painel de Viagem**.',
        paragraphs: ['Começa por onde estás. Podes parar e continuar mais tarde: o plano fica no **Painel de Viagem**.'],
        items: [
          'Conta a situação: origem, destino, estudos, trabalho, família ou prazos.',
          'Revê o **plano**, as tarefas e a lista de **documentos**.',
          'Junta os ficheiros que já tens e lê o que o **Panfilo.ai** diz de cada um.',
          'Treina a entrevista, ou pergunta o que ainda não está claro.',
          'Se fizer falta uma pessoa, pede que os especialistas respondam com uma **proposta**.',
        ],
      },
      {
        heading: 'Como o uso é contado',
        quote: 'A percentagem no ecrã é a parte da **margem** da sessão e da semana já usada.',
        paragraphs: [
          'Cada resposta usa uma parte da **margem da sessão** e da **margem da semana** do teu plano. A percentagem no ecrã é a parte dessa margem que já foi usada.',
          'Uma pergunta curta usa menos do que uma conversa longa, um documento ou uma preparação longa. O gasto acompanha o tamanho do que pediste e do que foi respondido.',
          'Antes da resposta, fica reservado o suficiente para ela. No fim fica só o que foi usado, e o resto volta à sessão e à semana. A percentagem desce para o valor real.',
          'A sessão dura algumas horas e depois recomeça. A semana recomeça no ciclo do plano. Quando a margem do plano acaba, passam a usar-se os **créditos** extra. Documentos e fotos têm uma margem semanal à parte.',
        ],
      },
      {
        heading: 'O que não faz',
        quote: 'Ajuda a preparar — **não decide** vistos nem fala em nome de uma autoridade.',
        paragraphs: [
          'Não aprova vistos, não fala em nome de um consulado e não é aconselhamento jurídico. Uma leitura de documento é uma ajuda para te preparares, não uma decisão de uma autoridade.',
          'Não pede que pagues dentro da conversa, nem palavras-passe, nem códigos. Uma marcação ou uma proposta só avança depois de confirmares.',
        ],
      },
    ], [...IDS]),
    start: 'Abrir a minha jornada',
    credits: 'Ver a margem e os créditos',
  },
  en: {
    kicker: 'HIMMIH TRIP',
    title: 'PANFILO.ai',
    heroTitle: 'The **Panfilo.ai** profile on HIMMIH TRIP.',
    intro: '**Panfilo.ai** is the **HIMMIH TRIP** assistant for anyone planning to travel, study, work or live in another country. It helps you understand your case, organise what is missing and prepare each step. It **does not decide** a visa and it **does not replace** a lawyer or an authority.',
    themeLabel: 'Theme',
    searchPlaceholder: 'Search this guide…',
    filterThemes: 'Guide themes',
    filterAll: 'All themes',
    emptySearch: 'No theme matches your search. Try other words or clear the filter.',
    sections: sections([
      {
        heading: 'What it is',
        quote: 'A conversation tied to your plan — **nothing changes** without your confirmation.',
        paragraphs: [
          'It is a conversation about your case, tied to what is already on the platform: your **plan**, your **documents**, your tasks and the **services** that exist on **HIMMIH TRIP**.',
          'Nothing is changed, sent or booked without your confirmation. When the answer needs a person, **Panfilo.ai** asks verified specialists for **proposals**. Payment is arranged with the specialist. **Panfilo.ai** never asks for payments, passwords or codes.',
        ],
      },
      {
        heading: 'What it helps with',
        quote: 'For the moments when the process stops because the **next step** is unclear.',
        paragraphs: ['It is for the moments when the process stops because the next step is not clear.'],
        items: [
          'You do not know where to start: you describe the situation and you get a path, a **plan** and a list of what is missing.',
          'Your **documents** are scattered, or you are not sure a file is the right one: you add it and you get a reading — whether it is acceptable, what to fix and what is still missing.',
          'The interview worries you: you practise a visa, border or protection simulation, or you clear up questions before the day.',
          'The case needs a person and there is no listed service for it: **Panfilo.ai** asks for **proposals**. You decide whether to accept.',
          'You look for work, housing, communities, events or a specialist from your own case, inside **HIMMIH TRIP**.',
        ],
      },
      {
        heading: 'How to use it',
        quote: 'Start from where you are. You can stop and continue — the plan stays on the **Travel Panel**.',
        paragraphs: ['Start from where you are. You can stop and continue later: the plan stays on the **Travel Panel**.'],
        items: [
          'Describe the situation: origin, destination, studies, work, family or deadlines.',
          'Review the **plan**, the tasks and the **document** list.',
          'Add the files you already have and read what **Panfilo.ai** says about each one.',
          'Practise the interview, or ask what is still unclear.',
          'If you need a person, ask the specialists to answer with a **proposal**.',
        ],
      },
      {
        heading: 'How usage is counted',
        quote: 'The percentage on screen is the share of session and week **allowance** already used.',
        paragraphs: [
          'Each answer uses part of your plan’s **session allowance** and part of the **weekly allowance**. The percentage on the screen is the share of that allowance already used.',
          'A short question uses less than a long conversation, a document or a long preparation. The spend follows the size of what you asked and of what was answered.',
          'Before the answer, enough is reserved for it. At the end only what was used stays, and the rest returns to the session and the week. The percentage moves back to the real amount.',
          'A session lasts a few hours and then starts again. The week starts again on the plan’s cycle. When the plan allowance runs out, extra **credits** are used. Documents and photos have their own weekly allowance.',
        ],
      },
      {
        heading: 'What it does not do',
        quote: 'It helps you prepare — it **does not decide** visas or speak for an authority.',
        paragraphs: [
          'It does not grant visas, it does not speak for a consulate and it is not legal advice. A document reading helps you prepare. It is not a decision by an authority.',
          'It does not ask you to pay inside the conversation, and it does not ask for passwords or codes. A booking or a proposal goes ahead only after you confirm.',
        ],
      },
    ], [...IDS]),
    start: 'Open my journey',
    credits: 'See the allowance and credits',
  },
  es: {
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
    ], [...IDS]),
    start: 'Abrir mi jornada',
    credits: 'Ver el margen y los créditos',
  },
  fr: {
    kicker: 'HIMMIH TRIP',
    title: 'PANFILO.ai',
    heroTitle: 'Le profil de **Panfilo.ai** sur HIMMIH TRIP.',
    intro: '**Panfilo.ai** est l’assistant de **HIMMIH TRIP** pour qui prépare un voyage, des études, un travail ou une vie dans un autre pays. Il aide à comprendre le dossier, à ranger ce qui manque et à préparer chaque étape. Il **ne décide pas** d’un visa et **ne remplace** ni un avocat ni une autorité.',
    themeLabel: 'Thème',
    searchPlaceholder: 'Rechercher dans le guide…',
    filterThemes: 'Thèmes du guide',
    filterAll: 'Tous les thèmes',
    emptySearch: 'Aucun thème ne correspond à la recherche. Essaie d’autres mots ou efface le filtre.',
    sections: sections([
      {
        heading: 'Ce que c’est',
        quote: 'Une conversation liée à ton plan — **rien ne change** sans ta confirmation.',
        paragraphs: [
          'C’est une conversation sur ton dossier, reliée à ce qui est déjà sur la plateforme : ton **plan**, tes **documents**, tes tâches et les **services** qui existent sur **HIMMIH TRIP**.',
          'Rien n’est modifié, envoyé ou réservé sans ta confirmation. Quand la réponse a besoin d’une personne, **Panfilo.ai** demande des **propositions** à des spécialistes vérifiés. Le paiement se convient avec le spécialiste. **Panfilo.ai** ne demande ni paiement, ni mot de passe, ni code.',
        ],
      },
      {
        heading: 'Quels problèmes il traite',
        quote: 'Il sert quand le parcours s’arrête parce que la **prochaine étape** n’est pas claire.',
        paragraphs: ['Il sert quand le parcours s’arrête parce que la prochaine étape n’est pas claire.'],
        items: [
          'Tu ne sais pas par où commencer : tu décris la situation et tu obtiens un chemin, un **plan** et la liste de ce qui manque.',
          'Tes **documents** sont éparpillés, ou tu ne sais pas si un fichier convient : tu l’ajoutes et tu reçois une lecture — s’il est acceptable, quoi corriger et ce qui manque encore.',
          'L’entretien t’inquiète : tu t’entraînes à une simulation de visa, de frontière ou de protection, ou tu éclaircis tes questions avant le jour.',
          'Le dossier a besoin d’une personne et aucun service ne correspond : **Panfilo.ai** demande des **propositions**. Tu décides si tu acceptes.',
          'Tu cherches un emploi, un logement, des communautés, des événements ou un spécialiste à partir de ton propre dossier, dans **HIMMIH TRIP**.',
        ],
      },
      {
        heading: 'Comment l’utiliser',
        quote: 'Commence là où tu en es. Tu peux t’arrêter et reprendre — le plan reste dans le **Panneau de voyage**.',
        paragraphs: ['Commence là où tu en es. Tu peux t’arrêter et reprendre plus tard : le plan reste dans le **Panneau de voyage**.'],
        items: [
          'Décris la situation : origine, destination, études, travail, famille ou délais.',
          'Relis le **plan**, les tâches et la liste de **documents**.',
          'Ajoute les fichiers que tu as déjà et lis ce que **Panfilo.ai** en dit.',
          'Entraîne l’entretien, ou demande ce qui n’est pas encore clair.',
          'S’il faut une personne, demande aux spécialistes de répondre par une **proposition**.',
        ],
      },
      {
        heading: 'Comment l’usage est compté',
        quote: 'Le pourcentage à l’écran est la part de la **marge** de session et de semaine déjà utilisée.',
        paragraphs: [
          'Chaque réponse utilise une part de la **marge de la session** et de la **marge de la semaine** de ton plan. Le pourcentage à l’écran est la part de cette marge déjà utilisée.',
          'Une question courte utilise moins qu’une longue conversation, un document ou une longue préparation. La dépense suit la taille de ce que tu as demandé et de ce qui a été répondu.',
          'Avant la réponse, le nécessaire est réservé. À la fin, seul ce qui a été utilisé reste, et le reste revient à la session et à la semaine. Le pourcentage revient au montant réel.',
          'Une session dure quelques heures, puis recommence. La semaine recommence sur le cycle du plan. Quand la marge du plan est finie, les **crédits** supplémentaires sont utilisés. Les documents et les photos ont une marge hebdomadaire à part.',
        ],
      },
      {
        heading: 'Ce qu’il ne fait pas',
        quote: 'Il aide à te préparer — il **ne décide pas** de visas et ne parle pas pour une autorité.',
        paragraphs: [
          'Il n’accorde pas de visas, il ne parle pas au nom d’un consulat et ce n’est pas un conseil juridique. La lecture d’un document aide à te préparer. Ce n’est pas une décision d’une autorité.',
          'Il ne demande pas de payer dans la conversation, ni de mot de passe, ni de code. Une réservation ou une proposition n’avance qu’après ta confirmation.',
        ],
      },
    ], [...IDS]),
    start: 'Ouvrir mon parcours',
    credits: 'Voir la marge et les crédits',
  },
  sw: {
    kicker: 'HIMMIH TRIP',
    title: 'PANFILO.ai',
    heroTitle: 'Wasifu wa **Panfilo.ai** kwenye HIMMIH TRIP.',
    intro: '**Panfilo.ai** ni msaidizi wa **HIMMIH TRIP** kwa anayepanga kusafiri, kusoma, kufanya kazi au kuishi nchi nyingine. Husaidia kuelewa kesi yako, kupanga kilichokosekana na kujiandaa kwa kila hatua. **Haamui** viza na **hachukui** nafasi ya mwanasheria wala mamlaka.',
    themeLabel: 'Mada',
    searchPlaceholder: 'Tafuta katika mwongozo…',
    filterThemes: 'Mada za mwongozo',
    filterAll: 'Mada zote',
    emptySearch: 'Hakuna mada inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
    sections: sections([
      {
        heading: 'Ni nini',
        quote: 'Mazungumzo yaliyounganishwa na mpango wako — **hakuna kinachobadilika** bila uthibitisho wako.',
        paragraphs: [
          'Ni mazungumzo kuhusu kesi yako, yaliyounganishwa na yaliyopo tayari: **mpango** wako, **hati** zako, kazi zako na **huduma** zilizopo **HIMMIH TRIP**.',
          'Hakuna kinachobadilishwa, kutumwa au kuwekwa nafasi bila uthibitisho wako. Jibu linapohitaji mtu, **Panfilo.ai** huomba **mapendekezo** kwa wataalamu waliothibitishwa. Malipo hupangwa na mtaalamu. **Panfilo.ai** haombi malipo, nenosiri wala msimbo.',
        ],
      },
      {
        heading: 'Matatizo yanayosaidia',
        quote: 'Inatumika pale mchakato unaposimama kwa sababu **hatua inayofuata** haijulikani.',
        paragraphs: ['Inatumika pale mchakato unaposimama kwa sababu hatua inayofuata haijulikani.'],
        items: [
          'Hujui pa kuanzia: unaeleza hali yako na unapata njia, **mpango** na orodha ya kilichokosekana.',
          '**Hati** zako zimetawanyika, au hujui kama faili inafaa: unaiongeza na unapata tathmini — kama inakubalika, cha kurekebisha na kilichobaki.',
          'Mahojiano yanakusumbua: unajizoeza viza, mpaka au ulinzi, au unauliza maswali kabla ya siku.',
          'Kesi inahitaji mtu na hakuna huduma inayofaa: **Panfilo.ai** huomba **mapendekezo**. Wewe unaamua kama unakubali.',
          'Unatafuta kazi, makazi, jumuiya, matukio au mtaalamu kutoka kesi yako, ndani ya **HIMMIH TRIP**.',
        ],
      },
      {
        heading: 'Jinsi ya kutumia',
        quote: 'Anza ulipo. Unaweza kusimama na kuendelea — mpango unabaki kwenye **Paneli ya Safari**.',
        paragraphs: ['Anza ulipo. Unaweza kusimama na kuendelea baadaye: mpango unabaki kwenye **Paneli ya Safari**.'],
        items: [
          'Eleza hali: asili, mwisho, masomo, kazi, familia au muda.',
          'Kagua **mpango**, kazi na orodha ya **hati**.',
          'Ongeza faili ulizonazo na usome **Panfilo.ai** anachosema kwa kila moja.',
          'Jizoeze mahojiano, au uliza kisicho wazi.',
          'Ikihitajika mtu, omba wataalamu wajibu kwa **pendekezo**.',
        ],
      },
      {
        heading: 'Jinsi matumizi yanavyohesabiwa',
        quote: 'Asilimia kwenye skrini ni sehemu ya **nafasi** ya kipindi na wiki ambayo tayari imetumika.',
        paragraphs: [
          'Kila jibu linatumia sehemu ya **nafasi ya kipindi** na ya **wiki** ya mpango wako. Asilimia kwenye skrini ni sehemu ya nafasi hiyo ambayo tayari imetumika.',
          'Swali fupi linatumia kidogo kuliko mazungumzo marefu, hati au maandalizi marefu. Matumizi hufuata ukubwa wa ulichoomba na wa lililojibiwa.',
          'Kabla ya jibu, kinachotosha huhifadhiwa. Mwishoni kinachotumika tu hubaki, na kilichobaki hurudi kwenye kipindi na wiki. Asilimia inarudi kwenye kiasi halisi.',
          'Kipindi hudumu masaa machache kisha huanza upya. Wiki huanza upya kwenye mzunguko wa mpango. Nafasi ya mpango ikiisha, **mikopo** ya ziada hutumika. Hati na picha zina nafasi yao ya kila wiki.',
        ],
      },
      {
        heading: 'Asichofanya',
        quote: 'Husaidia kujiandaa — **haamui** viza wala hazungumzi kwa niaba ya mamlaka.',
        paragraphs: [
          'Hatoi viza, hazungumzi kwa niaba ya ubalozi, na si ushauri wa kisheria. Usomaji wa hati unakusaidia kujiandaa. Si uamuzi wa mamlaka.',
          'Haombi malipo ndani ya mazungumzo, wala nenosiri, wala msimbo. Nafasi au pendekezo huendelea tu baada ya kuthibitisha.',
        ],
      },
    ], [...IDS]),
    start: 'Fungua safari yangu',
    credits: 'Ona nafasi na mikopo',
  },
};
