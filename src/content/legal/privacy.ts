import { operatorBlocks } from './operator';
import { PRIVACY_UPDATED } from './dates';
import type { Lang, SitePage } from './types';

const pt: SitePage = {
  slug: 'privacy',
  layout: 'legal',
  lang: 'pt',
  nav: 'Política de Privacidade',
  navDescription: 'Que dados tratamos, porquê e quais são os seus direitos.',
  kicker: 'Legal',
  title: 'Política de Privacidade',
  intro: 'Esta política explica que dados pessoais a HIMMIH TRIP trata, para quê, com quem os partilha, durante quanto tempo os guarda e como pode exercer os seus direitos.',
  seo: {
    title: 'Política de Privacidade | HIMMIH TRIP',
    description: 'Que dados pessoais a HIMMIH TRIP trata, para quê, com quem os partilha, durante quanto tempo os guarda e como exercer os seus direitos.',
  },
  updated: PRIVACY_UPDATED,
  summary: {
    title: 'Em resumo',
    points: [
      'Tratamos os dados de que precisamos para criar a sua conta, ligá-lo a especialistas, empregos, alojamento e comunidades, e manter a plataforma segura.',
      'Não vendemos os seus dados pessoais. Em immitrip.com não usamos cookies de publicidade. O Google Analytics só corre se aceitar cookies de análise.',
      'As mensagens que envia ao Panfilo.ai são processadas por fornecedores de IA. Não escreva aí o que não quer partilhar.',
      'Pode aceder aos seus dados, corrigi-los, pedir a sua cópia ou eliminação, opor-se a certos usos e retirar o consentimento. Respondemos no prazo legal, em regra até um mês.',
      'Nas Definições pode desligar a personalização com base na sua atividade: ao desligar, apagamos o que foi aprendido.',
      'Para encerrar a conta ou receber uma cópia dos seus dados, escreva-nos: a equipa trata o pedido manualmente.',
    ],
  },
  sections: [
    {
      id: 'controller',
      heading: 'Quem é o responsável pelos seus dados',
      blocks: [
        { type: 'p', text: 'A HIMMIH TRIP é a responsável pelo tratamento dos dados pessoais tratados no site e nas aplicações em immitrip.com e nos produtos ligados à marca, como o HIMMIH Business e o HIMMIH Ads.' },
        ...operatorBlocks('pt'),
        { type: 'p', text: 'Os especialistas, as organizações e os vendedores que encontra na plataforma são independentes. O que lhes enviar diretamente, ou combinar com eles fora da HIMMIH TRIP, é tratado por eles segundo as suas próprias políticas.' },
      ],
    },
    {
      id: 'data',
      heading: 'Os dados que tratamos',
      blocks: [
        { type: 'p', text: 'Tratamos os dados que nos dá, os que resultam do uso do Serviço e os que vêm do seu dispositivo.' },
        {
          type: 'table',
          caption: 'Categorias de dados pessoais',
          head: ['Categoria', 'O que inclui', 'De onde vêm'],
          rows: [
            ['Conta e perfil', 'Nome, nome de utilizador, e-mail, telefone (opcional), fotografia, país, idioma e biografia. A palavra-passe nunca é guardada em claro.', 'De si'],
            ['Perfil de migração', 'País de origem e de destino, profissão, interesses, objetivos, tarefas, orçamento e marcos no Painel de Relocação.', 'De si'],
            ['Conteúdo e comunicações', 'Publicações, histórias, vídeos, comentários, mensagens diretas, avaliações, participação em comunidades e grupos, pedidos e marcações de consultas.', 'De si e de quem interage consigo'],
            ['Documentos', 'Ficheiros que carrega no seu percurso, por exemplo para os guardar ou pedir a análise por IA. Ficam em armazenamento privado.', 'De si'],
            ['Verificação e segurança', 'Fotografia ou localização do dispositivo, quando a nossa equipa as pede, elementos enviados para o selo de verificação, autenticação de dois fatores e registos de segurança.', 'De si e do seu dispositivo'],
            ['Pagamentos', 'Referência, valor e estado dos pagamentos feitos através da HandyPay e da Stripe (créditos de IA, planos e depósitos no HIMMIH Ads). Os dados do cartão são introduzidos na página de pagamento e não passam pelos nossos servidores. As transferências bancárias são registadas pela equipa.', 'De si, da HandyPay e da Stripe'],
            ["Comprovativo de transferência bancária", "Quando paga por transferência bancária, e só se o autorizar: a localização do dispositivo (com cerca de 10 m de precisão), uma selfie, a data e a hora. A data, a hora e a localização ficam também escritas na referência da transferência.", "De si e do seu dispositivo"],
            ['Utilização e recomendações', 'O que vê, guarda, segue, pesquisa ou dispensa. Serve para ordenar conteúdos, especialistas e comunidades.', 'Da sua utilização'],
            ["Progresso no guia", "Os passos do guia da primeira vez que já concluiu em cada página do HIMMIH TRIP, do HIMMIH Business e do HIMMIH Ads, para não lho voltar a mostrar. É apagado com a conta.", "Da sua utilização"],
            ['Dados técnicos', 'Endereço IP, tipo de navegador e de dispositivo, e registos de erros e de segurança.', 'Do seu dispositivo'],
          ],
        },
        { type: 'p', text: "**Pagamentos por transferência bancária.** Quando paga por transferência bancária (um plano, um pacote de créditos, «Pagar» na conversa com o apoio, um depósito no HIMMIH Ads, ou um plano ou créditos Panfilo.ai no HIMMIH Business), a HIMMIH TRIP pede-lhe autorização para registar a localização do dispositivo, com cerca de 10 m de precisão, e para tirar uma selfie automaticamente, depois de uma contagem decrescente de 3 segundos que vê no ecrã. Cada pergunta é feita uma vez: o que autorizar fica lembrado neste dispositivo, como todas as autorizações do dispositivo na HIMMIH TRIP, e pode retirá-lo nas definições do browser ou do telemóvel. Serve para verificar o pagamento e prevenir fraudes. A data, a hora e a localização ficam também escritas na referência que indica na transferência — e essa referência é vista também pelas pessoas da sua conta HIMMIH Ads ou da sua organização que gerem a faturação, e pelos bancos por onde a transferência passa. Se recusar, ou se o dispositivo não tiver câmara, o pedido de pagamento continua e fica assinalado para a equipa. A selfie e o registo da localização só são vistos pela equipa autorizada da HIMMIH TRIP que verifica pagamentos, e cada visualização e eliminação fica registada. A selfie é apagada automaticamente 90 dias depois de o pedido ser resolvido (confirmado, rejeitado ou cancelado) e, em qualquer caso, 180 dias depois de ser tirada, mesmo que o pedido continue em aberto — ou antes, se a equipa a eliminar. Uma selfie e uma localização que não cheguem a ser usadas num pedido são apagadas ao fim de 24 horas. A localização de um pedido fica com o registo do pagamento durante o período exigido pela lei fiscal e contabilística." },
        { type: 'note', tone: 'info', title: 'Dados sensíveis', text: 'Não usamos categorias especiais de dados, como saúde, religião ou orientação sexual, para escolher anúncios. Se os publicar ou os enviar em mensagens, é por sua iniciativa: pense antes de partilhar.' },
      ],
    },
    {
      id: 'use',
      heading: 'Para que usamos os dados e com que fundamento',
      blocks: [
        { type: 'p', text: 'Cada utilização dos seus dados tem um fundamento legal. Em síntese:' },
        {
          type: 'table',
          caption: 'Finalidades e fundamentos legais',
          head: ['Finalidade', 'Fundamento legal'],
          rows: [
            ['Criar e gerir a sua conta e prestar as funções que pede: perfil, mensagens, marcação de consultas, Painel de Relocação.', 'Execução do contrato (os Termos de Serviço)'],
            ['Mostrar-lhe conteúdos, especialistas, comunidades, empregos e anúncios relevantes, com base no que indica e, se não o desligar, na sua atividade.', 'Interesse legítimo em personalizar o Serviço. Pode opor-se nas Definições'],
            ['Segurança, prevenção de fraude e de burlas, moderação, limites de utilização e verificações pedidas pela equipa.', 'Interesse legítimo em proteger a comunidade e obrigações legais'],
            ['Processar pagamentos e faturação.', 'Execução do contrato e obrigações legais, fiscais e contabilísticas'],
            ['Enviar e-mails da conta: confirmações, avisos de segurança e alterações aos Termos.', 'Execução do contrato e interesse legítimo'],
            ['Usar a localização do dispositivo ou partilhar o estado do seu plano com uma organização.', 'Consentimento, que pode retirar a qualquer momento'],
            ["Verificar pagamentos por transferência bancária com a localização do dispositivo e uma selfie.", "Consentimento, que pode retirar a qualquer momento (recusar não impede o pedido de pagamento), e interesse legítimo em prevenir fraudes"],
            ['Melhorar o Serviço: estatísticas agregadas e correção de erros.', 'Interesse legítimo'],
            ['Cumprir a lei e responder a pedidos de autoridades competentes.', 'Obrigação legal'],
          ],
        },
      ],
    },
    {
      id: 'ai',
      heading: 'Inteligência artificial e o Panfilo.ai',
      blocks: [
        { type: 'p', text: 'Quando usa o Panfilo.ai, a avaliação de imigração ou a análise de documentos, enviamos a sua mensagem, o ficheiro (na análise de documentos) e o contexto necessário do seu perfil, como os países e a fase do processo, a fornecedores de IA, que devolvem a resposta. Usamos a Cloudflare (Workers AI e AI Gateway) e, como alternativa, a Google (Gemini) e a OpenAI.' },
        {
          type: 'ul',
          items: [
            'Envie só o que quer partilhar. Não escreva palavras-passe, números de cartão nem documentos de identificação em mensagens.',
            'As respostas são geradas automaticamente, podem conter erros e não são aconselhamento jurídico. Nenhuma decisão com efeitos legais sobre si é tomada apenas por IA.',
            'As alterações que o assistente propõe ao seu plano só se aplicam depois de as confirmar.',
            'A conversa fica guardada no seu dispositivo. No servidor registamos o consumo (função usada, unidades e créditos) e as ações que o assistente executa na sua conta depois de as confirmar.',
            '**Panfilo.ai para negócio (HIMMIH Business).** As suas conversas ficam guardadas nos nossos servidores, só para si, para as poder retomar; apaga-as com «Nova conversa» e entram na exportação e no apagamento dos seus dados de IA. Quando uma organização lhe pede para procurar talentos, o Panfilo.ai recebe os factos profissionais dos perfis visíveis às organizações (título, competências, línguas e países), nunca o nome, a fotografia nem os contactos, e não classifica nem escolhe pessoas.',
          ],
        },
        { type: 'p', text: 'Cada fornecedor de IA trata os dados segundo os seus próprios termos, que não controlamos.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Com quem partilhamos os dados',
      blocks: [
        { type: 'p', text: 'Não vendemos os seus dados pessoais. Partilhamo-los apenas nestas situações:' },
        {
          type: 'ul',
          items: [
            '**Consigo e com quem escolher.** O perfil, as publicações e os comentários são vistos conforme as definições de visibilidade que escolher. Ao marcar uma consulta, o especialista recebe os dados necessários para a realizar.',
            '**Organizações, com o seu consentimento.** Se ceder a uma organização o acesso ao Painel de Viagem, ela vê esse painel por completo (progresso, etapas, tarefas, documentos, orçamento, logística, planos e mais). Nada é partilhado até ceder o acesso, e pode terminar quando quiser.',
            '**Organizações, só em números.** No HIMMIH Business, o Panfilo.ai pode dizer a uma organização quantos membros mostram no perfil um país de destino, o país onde estão ou um interesse de viagem, e quantos perfis profissionais visíveis às organizações procuram um país: apenas totais arredondados de grupos de 20 pessoas ou mais, nunca uma lista de pessoas nem os dados de um membro.',
            '**Prestadores de serviços** que tratam dados em nosso nome, listados abaixo. Escolhemos prestadores que oferecem garantias adequadas e que só podem usar os dados para nos prestar o serviço.',
            '**Autoridades**, quando a lei o exigir ou para proteger direitos, a segurança e a comunidade.',
            '**Reorganização da empresa**, como uma fusão ou venda, com aviso prévio e mantendo estas garantias.',
          ],
        },
        {
          type: 'table',
          caption: 'Principais prestadores de serviços',
          head: ['Prestador', 'Para quê', 'Dados envolvidos'],
          rows: [
            ['Supabase', 'Base de dados, autenticação e armazenamento', 'Conta, perfil, conteúdo, mensagens e ficheiros'],
            ['Cloudflare', 'Alojamento do site, entrega de ficheiros, segurança e verificação anti-robô (Turnstile), sessões de vídeo e IA (Workers AI, AI Gateway)', 'Endereço IP, pedidos ao site, ficheiros, mensagens enviadas à IA e áudio e vídeo das sessões'],
            ['Google (Gemini) e OpenAI', 'Fornecedores de IA alternativos, através do Cloudflare AI Gateway', 'Mensagens e ficheiros enviados à IA'],
            ['HandyPay e Stripe', 'Pagamentos', 'Valor, estado e referência do pagamento; os dados do cartão são tratados pela HandyPay e pela Stripe, segundo as políticas delas'],
            ['Resend', 'Envio de e-mails da conta', 'Endereço de e-mail e conteúdo da mensagem'],
            ['Google Fonts, YouTube, OpenStreetMap, MapTiler e FlagCDN', 'Tipos de letra, vídeos incorporados, mapas e bandeiras, pedidos pelo seu navegador', 'Endereço IP e dados técnicos do pedido'],
            ['Google Analytics', 'Contar visitas e páginas vistas, só depois de aceitar cookies de análise', 'Identificador de cookie, páginas vistas, endereço IP e dados técnicos do pedido'],
          ],
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'Transferências internacionais',
      blocks: [
        { type: 'p', text: 'Os nossos prestadores podem tratar dados fora do país onde vive, incluindo fora do Espaço Económico Europeu. Quando isso acontece, usamos os mecanismos reconhecidos pela lei aplicável, como as cláusulas contratuais-tipo da Comissão Europeia, as decisões de adequação ou outras garantias equivalentes. Os dados do cartão são introduzidos na página de pagamento da HandyPay e da Stripe e tratados por elas segundo as suas próprias políticas, ao abrigo das garantias deste ponto.' },
      ],
    },
    {
      id: 'retention',
      heading: 'Durante quanto tempo guardamos os dados',
      blocks: [
        { type: 'p', text: 'Guardamos os dados só pelo tempo necessário para as finalidades acima e para cumprir obrigações legais.' },
        {
          type: 'table',
          caption: 'Prazos de conservação',
          head: ['Dados', 'Durante quanto tempo'],
          rows: [
            ['Conta, perfil e conteúdo', 'Enquanto a conta existir. Depois de pedir o encerramento, eliminamos ou anonimizamos os dados, exceto os que tenhamos de conservar por lei ou por segurança.'],
            ['Telemetria de visualização de vídeos curtos', '90 dias.'],
            ['Sinais de recomendação', 'Eventos em bruto até 120 dias e registos de impressões até 45 dias. O que foi aprendido mantém-se enquanto «Usar a minha atividade» estiver ligado e é apagado quando o desliga.'],
            ['Pagamentos e faturação', 'O período exigido pela lei fiscal e contabilística.'],
            ["Selfie de um pagamento por transferência", "90 dias depois de o pedido ser resolvido (confirmado, rejeitado ou cancelado) e nunca mais de 180 dias depois de ser tirada, mesmo com o pedido em aberto; ou antes, se a equipa a eliminar. Uma selfie e uma localização que não cheguem a ser usadas num pedido: 24 horas."],
            ["Localização e hora de um pagamento por transferência", "Com o registo do pagamento, durante o período exigido pela lei fiscal e contabilística."],
            ['Registos de segurança e de abuso', 'O tempo necessário para detetar e investigar abusos e cumprir obrigações legais.'],
          ],
        },
        { type: 'p', text: 'As cópias de segurança são substituídas no seu ciclo normal, por isso os dados eliminados podem demorar algum tempo a desaparecer delas. O que outras pessoas já partilharam, como uma citação ou uma captura de ecrã, não está sob o nosso controlo.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Os seus direitos',
      blocks: [
        { type: 'p', text: 'Conforme a lei de proteção de dados que se aplica a si, como o RGPD na União Europeia e no Reino Unido ou a LGPD no Brasil, tem direito a:' },
        {
          type: 'ul',
          items: [
            '**Acesso:** saber que dados tratamos e receber uma cópia.',
            '**Retificação:** corrigir dados inexatos ou incompletos.',
            '**Apagamento:** pedir a eliminação dos seus dados, quando a lei o permita. Pode eliminar a sua conta a qualquer momento em Definições › Conta › Eliminar conta: o perfil, as publicações, as mensagens, os documentos e os registos pessoais são apagados ou anonimizados de imediato, exceto o que a lei nos obrigue a conservar.',
            '**Limitação e oposição:** pedir que suspendamos um tratamento ou opor-se a ele, incluindo à personalização baseada em interesse legítimo.',
            '**Portabilidade:** receber os dados que nos deu num formato estruturado e de uso corrente.',
            '**Retirar o consentimento** a qualquer momento, sem afetar o que foi feito antes.',
            '**Não ficar sujeito a decisões exclusivamente automatizadas** com efeitos legais. Não tomamos decisões desse tipo.',
          ],
        },
        { type: 'p', text: 'Pode corrigir a maior parte dos dados diretamente no perfil e nas [Definições](/settings), onde também pode desligar a personalização das recomendações. Para os outros direitos, como a cópia dos dados ou o encerramento da conta, escreva a partir do e-mail da conta para [privacy@immigration7.com](mailto:privacy@immigration7.com). Podemos pedir-lhe que confirme a sua identidade.' },
        { type: 'p', text: 'Respondemos no prazo legal, em regra até um mês. Se entender que tratamos os seus dados de forma indevida, pode apresentar reclamação à autoridade de proteção de dados do seu país, sem prejuízo de falar primeiro connosco.' },
      ],
    },
    {
      id: 'security',
      heading: 'Como protegemos os dados',
      blocks: [
        {
          type: 'ul',
          items: [
            'Ligações cifradas (HTTPS) em todo o site.',
            'Autenticação de dois fatores opcional e verificação anti-robô no registo e no início de sessão.',
            'Controlo de acesso na própria base de dados: cada pessoa só acede ao que lhe pertence ou ao que é público.',
            'Documentos e ficheiros privados guardados em armazenamento privado, com acesso restrito.',
            'Verificação dos ficheiros enviados no servidor e limpeza de conteúdo malicioso nos textos.',
          ],
        },
        { type: 'p', text: 'Nenhum sistema é infalível. Se ocorrer uma violação de dados pessoais que o ponha em risco, avisamo-lo e informamos as autoridades nos termos da lei. Do seu lado, use uma palavra-passe única, ative a autenticação de dois fatores e desconfie de mensagens que lhe peçam códigos.' },
      ],
    },
    {
      id: 'minors',
      heading: 'Menores',
      blocks: [
        { type: 'p', text: 'O Serviço destina-se a maiores de 18 anos. Não recolhemos intencionalmente dados de crianças e, se soubermos que uma criança criou uma conta sem autorização, eliminamo-la. Onde a lei permita uma idade inferior com a autorização do representante legal, essa pessoa é responsável pela conta. Aos menores identificados mostramos apenas anúncios contextuais, sem personalização.' },
      ],
    },
    {
      id: 'cookies',
      heading: 'Cookies e armazenamento local',
      blocks: [
        { type: 'p', text: 'Em immitrip.com não usamos cookies de publicidade. Guardamos no navegador o necessário para manter a sessão e lembrar as suas escolhas: o idioma, o tema, a acessibilidade e os passos do guia que já concluiu. Os cookies de análise do Google Analytics só entram se aceitar, e pode retirar o consentimento em Definições › Cookies. Os pormenores estão na [Política de Cookies](/cookies).' },
      ],
    },
    {
      id: 'changes',
      heading: 'Alterações a esta política',
      blocks: [
        { type: 'p', text: 'Atualizamos esta política quando mudamos a forma como tratamos os dados ou quando a lei o exige. A data da última atualização está no topo da página. Quando a alteração for relevante, avisamos com antecedência razoável, na aplicação ou por e-mail.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [
        { type: 'contact', topic: 'privacy' },
        { type: 'p', text: 'Para apoio geral e questões sobre a sua conta, escreva para [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const en: SitePage = {
  slug: 'privacy',
  layout: 'legal',
  lang: 'en',
  nav: 'Privacy Policy',
  navDescription: 'What data we handle, why, and what your rights are.',
  kicker: 'Legal',
  title: 'Privacy Policy',
  intro: 'This policy explains what personal data HIMMIH TRIP handles, why, who we share it with, how long we keep it and how you can exercise your rights.',
  seo: {
    title: 'Privacy Policy | HIMMIH TRIP',
    description: 'What personal data HIMMIH TRIP handles, why, who it is shared with, how long it is kept and how to exercise your rights.',
  },
  updated: PRIVACY_UPDATED,
  summary: {
    title: 'In short',
    points: [
      'We handle the data we need to create your account, connect you with specialists, jobs, housing and communities, and keep the platform safe.',
      'We do not sell your personal data. On immitrip.com we use no advertising cookies. Google Analytics runs only if you accept analytics cookies.',
      'Messages you send to Panfilo.ai are processed by AI providers. Do not type anything there that you do not want shared.',
      'You can access and correct your data, ask for a copy or for erasure, object to some uses and withdraw consent. We answer within the legal deadline, usually one month.',
      'In Settings you can turn off personalization based on your activity; when you do, what was learned is erased.',
      'To close your account or get a copy of your data, write to us: the team handles the request by hand.',
    ],
  },
  sections: [
    {
      id: 'controller',
      heading: 'Who is responsible for your data',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP is the controller of the personal data handled on the website and apps at immitrip.com and in the products tied to the brand, such as HIMMIH Business and HIMMIH Ads.' },
        ...operatorBlocks('en'),
        { type: 'p', text: 'The specialists, organizations and sellers you find on the platform are independent. What you send them directly, or agree with them outside HIMMIH TRIP, is handled by them under their own policies.' },
      ],
    },
    {
      id: 'data',
      heading: 'The data we handle',
      blocks: [
        { type: 'p', text: 'We handle the data you give us, the data that comes from using the Service and the data that comes from your device.' },
        {
          type: 'table',
          caption: 'Categories of personal data',
          head: ['Category', 'What it includes', 'Where it comes from'],
          rows: [
            ['Account and profile', 'Name, username, email, phone (optional), photo, country, language and bio. Your password is never stored in clear text.', 'You'],
            ['Migration profile', 'Country of origin and destination, occupation, interests, goals, tasks, budget and milestones in the Relocation Dashboard.', 'You'],
            ['Content and communications', 'Posts, stories, videos, comments, direct messages, reviews, membership of communities and groups, consultation requests and bookings.', 'You and the people who interact with you'],
            ['Documents', 'Files you upload to your journey, for example to keep them or to request AI analysis. They are kept in private storage.', 'You'],
            ['Verification and security', 'A photo or device location when our team asks for it, material submitted for the verification badge, two-factor authentication and security logs.', 'You and your device'],
            ['Payments', 'Reference, amount and status of payments made through HandyPay and Stripe (AI credits, plans and HIMMIH Ads deposits). Card details are entered on the payment page and do not pass through our servers. Bank transfers are recorded by the team.', 'You, HandyPay and Stripe'],
            ["Bank-transfer evidence", "When you pay by bank transfer, and only if you allow it: your device location (to about 10 m), a selfie, the date and the time. The date, time and location are also written into the transfer reference.", "You and your device"],
            ['Use and recommendations', 'What you view, save, follow, search for or dismiss. It is used to order content, specialists and communities.', 'Your use of the Service'],
            ["Guide progress", "Which steps of the first-visit guide you have finished on each page of HIMMIH TRIP, HIMMIH Business and HIMMIH Ads, so it is not shown to you again. It is deleted with your account.", "Your use of the Service"],
            ['Technical data', 'IP address, browser and device type, and error and security logs.', 'Your device'],
          ],
        },
        { type: 'p', text: "**Bank-transfer payments.** When you pay by bank transfer (a plan, a credit pack, \"Pagar\" in the support conversation, a HIMMIH Ads deposit, or a HIMMIH Business plan or Panfilo.ai credits), HIMMIH TRIP asks your permission to record your device location, to about 10 m, and to take a selfie automatically, after a 3-second countdown you see on the screen. Each question is asked once: what you allow is remembered on this device, like every device permission on HIMMIH TRIP, and you can take it back in your browser's or phone's settings. This is to verify the payment and prevent fraud. The date, time and location are also written into the reference you put on the transfer — and that reference is also seen by the people of your HIMMIH Ads account or your organization who manage its billing, and by the banks the transfer passes through. If you refuse, or your device has no camera, the payment request goes ahead and is flagged for our team. The selfie and the location record are seen only by authorised HIMMIH TRIP staff who verify payments, and every view and deletion is recorded. The selfie is deleted automatically 90 days after the request is resolved (confirmed, rejected or cancelled) and in any case 180 days after it was taken, even if the request is still open — or earlier if our team deletes it. A selfie and a location that are never used for a request are deleted after 24 hours. The location of a request stays with the payment record for the period required by tax and accounting law." },
        { type: 'note', tone: 'info', title: 'Sensitive data', text: 'We do not use special categories of data, such as health, religion or sexual orientation, to choose ads. If you post them or send them in messages, that is your own choice: think before you share.' },
      ],
    },
    {
      id: 'use',
      heading: 'What we use the data for, and on what basis',
      blocks: [
        { type: 'p', text: 'Every use of your data has a legal basis. In short:' },
        {
          type: 'table',
          caption: 'Purposes and legal bases',
          head: ['Purpose', 'Legal basis'],
          rows: [
            ['Create and run your account and provide the features you ask for: profile, messages, consultation bookings, Relocation Dashboard.', 'Performance of the contract (the Terms of Service)'],
            ['Show you relevant content, specialists, communities, jobs and ads, based on what you tell us and, unless you turn it off, on your activity.', 'Legitimate interest in personalizing the Service. You can object in Settings'],
            ['Security, fraud and scam prevention, moderation, usage limits and checks requested by the team.', 'Legitimate interest in protecting the community, and legal obligations'],
            ['Process payments and billing.', 'Performance of the contract and legal, tax and accounting obligations'],
            ['Send account emails: confirmations, security alerts and changes to the Terms.', 'Performance of the contract and legitimate interest'],
            ['Use your device location or share the status of your plan with an organization.', 'Consent, which you can withdraw at any time'],
            ["Verify bank-transfer payments with your device location and a selfie.", "Consent, which you can withdraw at any time (refusing does not stop the payment request), and legitimate interest in preventing fraud"],
            ['Improve the Service: aggregate statistics and bug fixing.', 'Legitimate interest'],
            ['Comply with the law and answer requests from competent authorities.', 'Legal obligation'],
          ],
        },
      ],
    },
    {
      id: 'ai',
      heading: 'Artificial intelligence and Panfilo.ai',
      blocks: [
        { type: 'p', text: 'When you use Panfilo.ai, the immigration assessment or document analysis, we send your message, the file (for document analysis) and the context needed from your profile, such as countries and stage of the process, to AI providers, which return the answer. We use Cloudflare (Workers AI and AI Gateway) and, as an alternative, Google (Gemini) and OpenAI.' },
        {
          type: 'ul',
          items: [
            'Send only what you want to share. Do not type passwords, card numbers or identity documents in messages.',
            'Answers are generated automatically, can contain mistakes and are not legal advice. No decision with legal effects on you is made by AI alone.',
            'Changes the assistant proposes to your plan only apply after you confirm them.',
            'The conversation is kept on your device. On our servers we record usage (the feature used, units and credits) and the actions the assistant carries out in your account after you confirm them.',
            '**Panfilo.ai for business (HIMMIH Business).** Your conversations are kept on our servers, for you alone, so you can come back to them; you delete them with “New conversation”, and they are part of your AI data export and erasure. When an organization asks it to search for talent, Panfilo.ai receives the professional facts of the profiles visible to organizations (headline, skills, languages and countries), never the name, photo or contact details, and it does not rank or choose people.',
          ],
        },
        { type: 'p', text: 'Each AI provider handles data under its own terms, which we do not control.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Who we share data with',
      blocks: [
        { type: 'p', text: 'We do not sell your personal data. We share it only in these situations:' },
        {
          type: 'ul',
          items: [
            '**With you and whoever you choose.** Your profile, posts and comments are seen according to the visibility settings you choose. When you book a consultation, the specialist receives the data needed to carry it out.',
            '**Organizations, with your consent.** If you grant an organization access to your Painel de Viagem, it sees that dashboard in full (progress, stages, tasks, documents, budget, logistics, plans and more). Nothing is shared until you grant access, and you can end it at any time.',
            "**Organizations, in numbers only.** In HIMMIH Business, Panfilo.ai can tell an organization how many members show on their profile a destination country, the country they are in or a travel interest, and how many Professional Profiles visible to organizations look for a country: only rounded totals of groups of 20 people or more, never a list of people or any member's details.",
            '**Service providers** that handle data on our behalf, listed below. We choose providers that offer adequate safeguards and may use the data only to provide us with the service.',
            '**Authorities**, when the law requires it or to protect rights, safety and the community.',
            '**Company reorganization**, such as a merger or sale, with prior notice and keeping these safeguards.',
          ],
        },
        {
          type: 'table',
          caption: 'Main service providers',
          head: ['Provider', 'What for', 'Data involved'],
          rows: [
            ['Supabase', 'Database, authentication and storage', 'Account, profile, content, messages and files'],
            ['Cloudflare', 'Website hosting, file delivery, security and anti-bot verification (Turnstile), video sessions and AI (Workers AI, AI Gateway)', 'IP address, requests to the site, files, messages sent to the AI, and audio and video of the sessions'],
            ['Google (Gemini) and OpenAI', 'Alternative AI providers, through Cloudflare AI Gateway', 'Messages and files sent to the AI'],
            ['HandyPay and Stripe', 'Payments', 'Amount, status and reference of the payment; card details are handled by HandyPay and Stripe under their own policies'],
            ['Resend', 'Sending account emails', 'Email address and message content'],
            ['Google Fonts, YouTube, OpenStreetMap, MapTiler and FlagCDN', 'Fonts, embedded videos, maps and flags, requested by your browser', 'IP address and technical data of the request'],
            ['Google Analytics', 'Count visits and page views, only after you accept analytics cookies', 'Cookie identifier, pages viewed, IP address and technical data of the request'],
          ],
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'International transfers',
      blocks: [
        { type: 'p', text: 'Our providers may handle data outside the country where you live, including outside the European Economic Area. When that happens, we use the mechanisms recognized by the applicable law, such as the European Commission’s standard contractual clauses, adequacy decisions or equivalent safeguards. Card details are entered on the HandyPay and Stripe payment page and handled by them under their own policies, under the safeguards in this section.' },
      ],
    },
    {
      id: 'retention',
      heading: 'How long we keep data',
      blocks: [
        { type: 'p', text: 'We keep data only as long as needed for the purposes above and to meet legal obligations.' },
        {
          type: 'table',
          caption: 'Retention periods',
          head: ['Data', 'How long'],
          rows: [
            ['Account, profile and content', 'While the account exists. After you ask to close it, we erase or anonymize the data, except what we must keep by law or for security.'],
            ['Short-video viewing telemetry', '90 days.'],
            ['Recommendation signals', 'Raw events up to 120 days and impression records up to 45 days. What was learned is kept while “Use my activity” is on and is erased when you turn it off.'],
            ['Payments and billing', 'The period required by tax and accounting law.'],
            ["Selfie of a bank-transfer payment", "90 days after the request is resolved (confirmed, rejected or cancelled), and never more than 180 days after it was taken, even if the request is still open; or earlier if our team deletes it. A selfie and a location never used for a request: 24 hours."],
            ["Location and time of a bank-transfer payment", "With the payment record, for the period required by tax and accounting law."],
            ['Security and abuse logs', 'As long as needed to detect and investigate abuse and meet legal obligations.'],
          ],
        },
        { type: 'p', text: 'Backups are replaced in their normal cycle, so erased data can take some time to disappear from them. What other people have already shared, such as a quote or a screenshot, is not under our control.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Your rights',
      blocks: [
        { type: 'p', text: 'Depending on the data-protection law that applies to you, such as the GDPR in the European Union and the United Kingdom or the LGPD in Brazil, you have the right to:' },
        {
          type: 'ul',
          items: [
            '**Access:** know what data we handle and receive a copy.',
            '**Rectification:** correct inaccurate or incomplete data.',
            '**Erasure:** ask us to delete your data, where the law allows. You can delete your account at any time in Settings › Account › Delete account: the profile, posts, messages, documents and personal records are erased or anonymized at once, except what the law requires us to keep.',
            '**Restriction and objection:** ask us to pause a use or object to it, including to personalization based on legitimate interest.',
            '**Portability:** receive the data you gave us in a structured, commonly used format.',
            '**Withdraw consent** at any time, without affecting what was done before.',
            '**Not be subject to solely automated decisions** with legal effects. We make no decisions of that kind.',
          ],
        },
        { type: 'p', text: 'You can correct most data directly in your profile and in [Settings](/settings), where you can also turn off personalized recommendations. For the other rights, such as a copy of your data or closing your account, write from your account email to [privacy@immigration7.com](mailto:privacy@immigration7.com). We may ask you to confirm your identity.' },
        { type: 'p', text: 'We answer within the legal deadline, usually one month. If you believe we are handling your data improperly, you can complain to the data-protection authority of your country, without prejudice to speaking to us first.' },
      ],
    },
    {
      id: 'security',
      heading: 'How we protect data',
      blocks: [
        {
          type: 'ul',
          items: [
            'Encrypted connections (HTTPS) across the whole site.',
            'Optional two-factor authentication and anti-bot verification at sign-up and sign-in.',
            'Access control in the database itself: each person can reach only what belongs to them or is public.',
            'Private documents and files kept in private storage, with restricted access.',
            'Server-side checks on uploaded files and clean-up of malicious content in text.',
          ],
        },
        { type: 'p', text: 'No system is infallible. If a personal-data breach puts you at risk, we will tell you and inform the authorities as the law requires. On your side, use a unique password, turn on two-factor authentication and be wary of messages that ask you for codes.' },
      ],
    },
    {
      id: 'minors',
      heading: 'Minors',
      blocks: [
        { type: 'p', text: 'The Service is for people aged 18 or over. We do not knowingly collect data from children and, if we learn that a child opened an account without authorization, we delete it. Where the law allows a lower age with the legal guardian’s authorization, that person is responsible for the account. For identified minors we show only contextual ads, with no personalization.' },
      ],
    },
    {
      id: 'cookies',
      heading: 'Cookies and local storage',
      blocks: [
        { type: 'p', text: 'On immitrip.com we use no advertising cookies. We store in the browser what is needed to keep you signed in and to remember your choices: your language, theme, accessibility settings and the guide steps you have finished. Google Analytics cookies load only if you accept, and you can withdraw consent in Settings › Cookies. The details are in the [Cookie Policy](/cookies).' },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      blocks: [
        { type: 'p', text: 'We update this policy when we change how we handle data or when the law requires it. The date of the last update is at the top of the page. When a change is significant, we give reasonable notice in the app or by email.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'privacy' },
        { type: 'p', text: 'For general help and questions about your account, write to [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const fr: SitePage = {
  slug: 'privacy',
  layout: 'legal',
  lang: 'fr',
  nav: 'Politique de confidentialité',
  navDescription: 'Les données que nous traitons, pourquoi, et vos droits.',
  kicker: 'Mentions légales',
  title: 'Politique de confidentialité',
  intro: "Cette politique explique quelles données personnelles HIMMIH TRIP traite, pourquoi, avec qui nous les partageons, combien de temps nous les conservons et comment exercer vos droits.",
  seo: {
    title: 'Politique de confidentialité | HIMMIH TRIP',
    description: "Les données personnelles que HIMMIH TRIP traite, pourquoi, avec qui elles sont partagées, combien de temps elles sont conservées et comment exercer vos droits.",
  },
  updated: PRIVACY_UPDATED,
  summary: {
    title: 'En bref',
    points: [
      "Nous traitons les données dont nous avons besoin pour créer votre compte, vous mettre en relation avec des spécialistes, des emplois, des logements et des communautés, et garder la plateforme sûre.",
      "Nous ne vendons pas vos données personnelles. Sur immitrip.com, nous n'utilisons pas de cookies publicitaires. Google Analytics ne fonctionne que si vous acceptez les cookies d'analyse.",
      "Les messages envoyés à Panfilo.ai sont traités par des fournisseurs d'IA. N'y écrivez pas ce que vous ne voulez pas partager.",
      "Vous pouvez accéder à vos données, les corriger, en demander une copie ou l'effacement, vous opposer à certains usages et retirer votre consentement. Nous répondons dans le délai légal, en règle générale un mois.",
      "Dans les Paramètres, vous pouvez désactiver la personnalisation fondée sur votre activité : en la désactivant, nous effaçons ce qui a été appris.",
      "Pour clore votre compte ou recevoir une copie de vos données, écrivez-nous : l'équipe traite la demande manuellement.",
    ],
  },
  sections: [
    {
      id: 'controller',
      heading: 'Qui est responsable de vos données',
      blocks: [
        { type: 'p', text: "HIMMIH TRIP est le responsable du traitement des données personnelles traitées sur le site et les applications d'immitrip.com et dans les produits liés à la marque, comme HIMMIH Business et HIMMIH Ads." },
        ...operatorBlocks('fr'),
        { type: 'p', text: "Les spécialistes, organisations et vendeurs que vous trouvez sur la plateforme sont indépendants. Ce que vous leur envoyez directement, ou convenez avec eux en dehors de HIMMIH TRIP, est traité par eux selon leurs propres politiques." },
      ],
    },
    {
      id: 'data',
      heading: 'Les données que nous traitons',
      blocks: [
        { type: 'p', text: "Nous traitons les données que vous nous donnez, celles qui découlent de l'usage du Service et celles qui viennent de votre appareil." },
        {
          type: 'table',
          caption: 'Catégories de données personnelles',
          head: ['Catégorie', 'Ce qu\'elle comprend', "D'où elles viennent"],
          rows: [
            ['Compte et profil', "Nom, nom d'utilisateur, e-mail, téléphone (facultatif), photo, pays, langue et biographie. Le mot de passe n'est jamais conservé en clair.", 'De vous'],
            ['Profil de migration', 'Pays d\'origine et de destination, profession, centres d\'intérêt, objectifs, tâches, budget et étapes du Tableau de relocalisation.', 'De vous'],
            ['Contenu et communications', "Publications, stories, vidéos, commentaires, messages directs, avis, appartenance à des communautés et groupes, demandes et réservations de consultations.", 'De vous et des personnes qui interagissent avec vous'],
            ['Documents', "Fichiers que vous téléversez dans votre parcours, par exemple pour les conserver ou demander une analyse par IA. Ils sont conservés dans un stockage privé.", 'De vous'],
            ['Vérification et sécurité', "Photo ou localisation de l'appareil lorsque notre équipe les demande, éléments soumis pour le badge de vérification, authentification à deux facteurs et journaux de sécurité.", 'De vous et de votre appareil'],
            ['Paiements', "Référence, montant et état des paiements effectués via HandyPay et Stripe (crédits d'IA, forfaits et dépôts HIMMIH Ads). Les données de carte sont saisies sur la page de paiement et ne transitent pas par nos serveurs. Les virements sont enregistrés par l'équipe.", 'De vous, de HandyPay et de Stripe'],
            ["Justificatif de virement bancaire", "Lorsque vous payez par virement bancaire, et seulement si vous l'autorisez : la localisation de l'appareil (à environ 10 m près), un selfie, la date et l'heure. La date, l'heure et la localisation sont aussi inscrites dans la référence du virement.", "De vous et de votre appareil"],
            ['Utilisation et recommandations', "Ce que vous consultez, enregistrez, suivez, recherchez ou écartez. Cela sert à ordonner les contenus, spécialistes et communautés.", 'De votre utilisation'],
            ["Progression dans le guide", "Les étapes du guide de première visite que vous avez terminées sur chaque page de HIMMIH TRIP, HIMMIH Business et HIMMIH Ads, pour ne plus vous le montrer. Elle est supprimée avec le compte.", "De votre utilisation"],
            ['Données techniques', "Adresse IP, type de navigateur et d'appareil, journaux d'erreurs et de sécurité.", 'De votre appareil'],
          ],
        },
        { type: 'p', text: "**Paiements par virement bancaire.** Lorsque vous payez par virement bancaire (un forfait, un pack de crédits, « Pagar » dans la conversation avec l'assistance, un dépôt HIMMIH Ads, ou un forfait ou des crédits Panfilo.ai dans HIMMIH Business), HIMMIH TRIP vous demande l'autorisation d'enregistrer la localisation de l'appareil, à environ 10 m près, et de prendre un selfie automatiquement, après un compte à rebours de 3 secondes affiché à l'écran. Chaque question n'est posée qu'une fois : ce que vous autorisez est mémorisé sur cet appareil, comme toutes les autorisations de l'appareil sur HIMMIH TRIP, et vous pouvez le retirer dans les réglages du navigateur ou du téléphone. Cela sert à vérifier le paiement et à prévenir la fraude. La date, l'heure et la localisation sont aussi inscrites dans la référence que vous indiquez sur le virement — et cette référence est aussi vue par les personnes de votre compte HIMMIH Ads ou de votre organisation qui gèrent la facturation, ainsi que par les banques par lesquelles passe le virement. Si vous refusez, ou si l'appareil n'a pas de caméra, la demande de paiement continue et est signalée à l'équipe. Le selfie et l'enregistrement de la localisation ne sont vus que par l'équipe autorisée de HIMMIH TRIP qui vérifie les paiements, et chaque consultation et suppression est enregistrée. Le selfie est supprimé automatiquement 90 jours après la clôture de la demande (confirmée, refusée ou annulée) et, en tout cas, 180 jours après avoir été pris, même si la demande est toujours ouverte — ou plus tôt si l'équipe le supprime. Un selfie et une localisation jamais utilisés pour une demande sont supprimés au bout de 24 heures. La localisation d'une demande reste avec l'enregistrement du paiement pendant la durée exigée par le droit fiscal et comptable." },
        { type: 'note', tone: 'info', title: 'Données sensibles', text: "Nous n'utilisons pas de catégories particulières de données, comme la santé, la religion ou l'orientation sexuelle, pour choisir les publicités. Si vous les publiez ou les envoyez dans des messages, c'est de votre initiative : réfléchissez avant de partager." },
      ],
    },
    {
      id: 'use',
      heading: 'À quoi servent les données, et sur quelle base',
      blocks: [
        { type: 'p', text: 'Chaque utilisation de vos données repose sur une base légale. En résumé :' },
        {
          type: 'table',
          caption: 'Finalités et bases légales',
          head: ['Finalité', 'Base légale'],
          rows: [
            ['Créer et gérer votre compte et fournir les fonctions demandées : profil, messages, réservation de consultations, Tableau de relocalisation.', 'Exécution du contrat (les Conditions d\'utilisation)'],
            ["Vous montrer des contenus, spécialistes, communautés, emplois et publicités pertinents, d'après ce que vous indiquez et, sauf si vous le désactivez, votre activité.", "Intérêt légitime à personnaliser le Service. Vous pouvez vous y opposer dans les Paramètres"],
            ['Sécurité, prévention de la fraude et des arnaques, modération, limites d\'utilisation et vérifications demandées par l\'équipe.', "Intérêt légitime à protéger la communauté et obligations légales"],
            ['Traiter les paiements et la facturation.', 'Exécution du contrat et obligations légales, fiscales et comptables'],
            ["Envoyer les e-mails du compte : confirmations, alertes de sécurité et modifications des Conditions.", 'Exécution du contrat et intérêt légitime'],
            ["Utiliser la localisation de l'appareil ou partager l'état de votre plan avec une organisation.", 'Consentement, que vous pouvez retirer à tout moment'],
            ["Vérifier les paiements par virement bancaire avec la localisation de l'appareil et un selfie.", "Consentement, que vous pouvez retirer à tout moment (refuser n'empêche pas la demande de paiement), et intérêt légitime à prévenir la fraude"],
            ["Améliorer le Service : statistiques agrégées et correction d'erreurs.", 'Intérêt légitime'],
            ['Respecter la loi et répondre aux demandes des autorités compétentes.', 'Obligation légale'],
          ],
        },
      ],
    },
    {
      id: 'ai',
      heading: 'Intelligence artificielle et Panfilo.ai',
      blocks: [
        { type: 'p', text: "Lorsque vous utilisez Panfilo.ai, l'évaluation d'immigration ou l'analyse de documents, nous envoyons votre message, le fichier (pour l'analyse de documents) et le contexte nécessaire de votre profil, comme les pays et l'étape de la démarche, à des fournisseurs d'IA qui renvoient la réponse. Nous utilisons Cloudflare (Workers AI et AI Gateway) et, en alternative, Google (Gemini) et OpenAI." },
        {
          type: 'ul',
          items: [
            "N'envoyez que ce que vous voulez partager. N'écrivez pas de mots de passe, de numéros de carte ni de pièces d'identité dans les messages.",
            "Les réponses sont générées automatiquement, peuvent contenir des erreurs et ne constituent pas un conseil juridique. Aucune décision ayant des effets juridiques sur vous n'est prise par l'IA seule.",
            "Les modifications que l'assistant propose à votre plan ne s'appliquent qu'après votre confirmation.",
            "La conversation est conservée sur votre appareil. Sur nos serveurs, nous enregistrons la consommation (fonction utilisée, unités et crédits) et les actions que l'assistant exécute dans votre compte après votre confirmation.",
            "**Panfilo.ai pour les entreprises (HIMMIH Business).** Vos conversations sont conservées sur nos serveurs, pour vous seul, afin que vous puissiez les reprendre ; vous les supprimez avec « Nouvelle conversation », et elles font partie de l'export et de l'effacement de vos données d'IA. Lorsqu'une organisation lui demande de chercher des talents, Panfilo.ai reçoit les éléments professionnels des profils visibles par les organisations (titre, compétences, langues et pays), jamais le nom, la photo ni les coordonnées, et il ne classe ni ne choisit les personnes.",
          ],
        },
        { type: 'p', text: "Chaque fournisseur d'IA traite les données selon ses propres conditions, que nous ne contrôlons pas." },
      ],
    },
    {
      id: 'sharing',
      heading: 'Avec qui nous partageons les données',
      blocks: [
        { type: 'p', text: 'Nous ne vendons pas vos données personnelles. Nous ne les partageons que dans ces situations :' },
        {
          type: 'ul',
          items: [
            "**Avec vous et avec qui vous choisissez.** Votre profil, vos publications et vos commentaires sont visibles selon les paramètres de visibilité choisis. Lorsque vous réservez une consultation, le spécialiste reçoit les données nécessaires pour la réaliser.",
            "**Organisations, avec votre consentement.** Si vous cédez à une organisation l'accès à votre tableau Relocação, elle voit ce tableau (aperçu du plan, tâches, documents, budget, jalons et évaluation). Rien n'est partagé tant que vous n'avez pas cédé l'accès, et vous pouvez y mettre fin quand vous voulez.",
            "**Organisations, seulement en chiffres.** Dans HIMMIH Business, Panfilo.ai peut indiquer à une organisation combien de membres affichent sur leur profil un pays de destination, le pays où ils se trouvent ou un intérêt de voyage, et combien de profils professionnels visibles par les organisations visent un pays : uniquement des totaux arrondis de groupes de 20 personnes ou plus, jamais une liste de personnes ni les données d'un membre.",
            "**Prestataires de services** qui traitent des données pour notre compte, listés ci-dessous. Nous choisissons des prestataires offrant des garanties adéquates, qui ne peuvent utiliser les données que pour nous fournir le service.",
            "**Autorités**, lorsque la loi l'exige ou pour protéger les droits, la sécurité et la communauté.",
            "**Réorganisation de l'entreprise**, comme une fusion ou une vente, avec préavis et en maintenant ces garanties.",
          ],
        },
        {
          type: 'table',
          caption: 'Principaux prestataires de services',
          head: ['Prestataire', 'Pour quoi', 'Données concernées'],
          rows: [
            ['Supabase', 'Base de données, authentification et stockage', 'Compte, profil, contenu, messages et fichiers'],
            ['Cloudflare', "Hébergement du site, diffusion de fichiers, sécurité et vérification anti-robot (Turnstile), sessions vidéo et IA (Workers AI, AI Gateway)", "Adresse IP, requêtes au site, fichiers, messages envoyés à l'IA, et audio et vidéo des sessions"],
            ['Google (Gemini) et OpenAI', "Fournisseurs d'IA alternatifs, via Cloudflare AI Gateway", "Messages et fichiers envoyés à l'IA"],
            ['HandyPay et Stripe', 'Paiements', 'Montant, état et référence du paiement ; les données de carte sont traitées par HandyPay et Stripe, selon leurs politiques'],
            ['Resend', "Envoi des e-mails du compte", "Adresse e-mail et contenu du message"],
            ['Google Fonts, YouTube, OpenStreetMap, MapTiler et FlagCDN', 'Polices, vidéos intégrées, cartes et drapeaux, demandés par votre navigateur', 'Adresse IP et données techniques de la requête'],
            ['Google Analytics', "Compter les visites et les pages vues, seulement après acceptation des cookies d'analyse", "Identifiant de cookie, pages vues, adresse IP et données techniques de la requête"],
          ],
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'Transferts internationaux',
      blocks: [
        { type: 'p', text: "Nos prestataires peuvent traiter des données en dehors du pays où vous vivez, y compris hors de l'Espace économique européen. Dans ce cas, nous recourons aux mécanismes reconnus par la loi applicable, comme les clauses contractuelles types de la Commission européenne, les décisions d'adéquation ou des garanties équivalentes. Les données de carte sont saisies sur la page de paiement de HandyPay et de Stripe et traitées par HandyPay et Stripe selon leurs propres politiques, au titre des garanties de ce point." },
      ],
    },
    {
      id: 'retention',
      heading: 'Combien de temps nous conservons les données',
      blocks: [
        { type: 'p', text: 'Nous ne conservons les données que le temps nécessaire aux finalités ci-dessus et au respect des obligations légales.' },
        {
          type: 'table',
          caption: 'Durées de conservation',
          head: ['Données', 'Combien de temps'],
          rows: [
            ['Compte, profil et contenu', "Tant que le compte existe. Après votre demande de clôture, nous effaçons ou anonymisons les données, sauf celles que nous devons conserver par la loi ou pour la sécurité."],
            ['Télémétrie de visionnage des vidéos courtes', '90 jours.'],
            ['Signaux de recommandation', "Événements bruts jusqu'à 120 jours et enregistrements d'affichages jusqu'à 45 jours. Ce qui a été appris est conservé tant que « Utiliser mon activité » est activé et effacé lorsque vous le désactivez."],
            ['Paiements et facturation', 'La durée exigée par le droit fiscal et comptable.'],
            ["Selfie d'un paiement par virement", "90 jours après la clôture de la demande (confirmée, refusée ou annulée), et jamais plus de 180 jours après avoir été pris, même si la demande est toujours ouverte ; ou plus tôt si l'équipe le supprime. Un selfie et une localisation jamais utilisés pour une demande : 24 heures."],
            ["Localisation et heure d'un paiement par virement", "Avec l'enregistrement du paiement, pendant la durée exigée par le droit fiscal et comptable."],
            ["Journaux de sécurité et d'abus", "Le temps nécessaire pour détecter et enquêter sur les abus et respecter les obligations légales."],
          ],
        },
        { type: 'p', text: "Les sauvegardes sont remplacées selon leur cycle normal : les données effacées peuvent donc mettre un certain temps à en disparaître. Ce que d'autres personnes ont déjà partagé, comme une citation ou une capture d'écran, échappe à notre contrôle." },
      ],
    },
    {
      id: 'rights',
      heading: 'Vos droits',
      blocks: [
        { type: 'p', text: "Selon la loi de protection des données qui vous est applicable, comme le RGPD dans l'Union européenne et au Royaume-Uni ou la LGPD au Brésil, vous avez le droit de :" },
        {
          type: 'ul',
          items: [
            '**Accès :** savoir quelles données nous traitons et en recevoir une copie.',
            '**Rectification :** corriger les données inexactes ou incomplètes.',
            "**Effacement :** demander la suppression de vos données, lorsque la loi le permet. Vous pouvez supprimer votre compte à tout moment dans Réglages › Compte › Supprimer le compte : le profil, les publications, les messages, les documents et les données personnelles sont effacés ou anonymisés immédiatement, sauf ce que la loi nous oblige à conserver.",
            "**Limitation et opposition :** demander la suspension d'un traitement ou vous y opposer, y compris à la personnalisation fondée sur l'intérêt légitime.",
            '**Portabilité :** recevoir les données que vous nous avez données dans un format structuré et couramment utilisé.',
            "**Retirer votre consentement** à tout moment, sans affecter ce qui a été fait avant.",
            "**Ne pas faire l'objet de décisions exclusivement automatisées** ayant des effets juridiques. Nous ne prenons pas de telles décisions.",
          ],
        },
        { type: 'p', text: "Vous pouvez corriger la plupart des données directement dans votre profil et dans les [Paramètres](/settings), où vous pouvez aussi désactiver les recommandations personnalisées. Pour les autres droits, comme la copie de vos données ou la clôture du compte, écrivez depuis l'e-mail du compte à [privacy@immigration7.com](mailto:privacy@immigration7.com). Nous pouvons vous demander de confirmer votre identité." },
        { type: 'p', text: "Nous répondons dans le délai légal, en règle générale un mois. Si vous estimez que nous traitons vos données de manière inappropriée, vous pouvez déposer une plainte auprès de l'autorité de protection des données de votre pays, sans préjudice de nous en parler d'abord." },
      ],
    },
    {
      id: 'security',
      heading: 'Comment nous protégeons les données',
      blocks: [
        {
          type: 'ul',
          items: [
            'Connexions chiffrées (HTTPS) sur tout le site.',
            "Authentification à deux facteurs facultative et vérification anti-robot à l'inscription et à la connexion.",
            "Contrôle d'accès dans la base de données elle-même : chaque personne n'accède qu'à ce qui lui appartient ou à ce qui est public.",
            "Documents et fichiers privés conservés dans un stockage privé, à l'accès restreint.",
            "Vérification côté serveur des fichiers envoyés et nettoyage du contenu malveillant dans les textes.",
          ],
        },
        { type: 'p', text: "Aucun système n'est infaillible. Si une violation de données personnelles vous expose à un risque, nous vous en informons et prévenons les autorités comme la loi l'exige. De votre côté, utilisez un mot de passe unique, activez l'authentification à deux facteurs et méfiez-vous des messages qui vous demandent des codes." },
      ],
    },
    {
      id: 'minors',
      heading: 'Mineurs',
      blocks: [
        { type: 'p', text: "Le Service s'adresse aux personnes de 18 ans ou plus. Nous ne collectons pas sciemment de données d'enfants et, si nous apprenons qu'un enfant a ouvert un compte sans autorisation, nous le supprimons. Lorsque la loi permet un âge inférieur avec l'autorisation du représentant légal, cette personne est responsable du compte. Pour les mineurs identifiés, nous n'affichons que des publicités contextuelles, sans personnalisation." },
      ],
    },
    {
      id: 'cookies',
      heading: 'Cookies et stockage local',
      blocks: [
        { type: 'p', text: "Sur immitrip.com, nous n'utilisons pas de cookies publicitaires. Nous conservons dans le navigateur ce qui est nécessaire pour maintenir votre session et retenir vos choix : votre langue, votre thème, vos réglages d'accessibilité et les étapes du guide que vous avez terminées. Les cookies d'analyse de Google Analytics ne se chargent que si vous acceptez, et vous pouvez retirer ce consentement dans Paramètres › Cookies. Les détails figurent dans la [Politique de cookies](/cookies)." },
      ],
    },
    {
      id: 'changes',
      heading: 'Modifications de cette politique',
      blocks: [
        { type: 'p', text: "Nous mettons cette politique à jour lorsque nous changeons notre façon de traiter les données ou lorsque la loi l'exige. La date de la dernière mise à jour figure en haut de la page. Lorsqu'une modification est importante, nous prévenons dans un délai raisonnable, dans l'application ou par e-mail." },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'privacy' },
        { type: 'p', text: "Pour une aide générale et des questions sur votre compte, écrivez à [support@immigration7.com](mailto:support@immigration7.com)." },
      ],
    },
  ],
};

const es: SitePage = {
  slug: 'privacy',
  layout: 'legal',
  lang: 'es',
  nav: 'Política de privacidad',
  navDescription: 'Qué datos tratamos, por qué y cuáles son sus derechos.',
  kicker: 'Legal',
  title: 'Política de privacidad',
  intro: 'Esta política explica qué datos personales trata HIMMIH TRIP, para qué, con quién los comparte, cuánto tiempo los conserva y cómo puede ejercer sus derechos.',
  seo: {
    title: 'Política de privacidad | HIMMIH TRIP',
    description: 'Qué datos personales trata HIMMIH TRIP, para qué, con quién los comparte, cuánto tiempo los conserva y cómo ejercer sus derechos.',
  },
  updated: PRIVACY_UPDATED,
  summary: {
    title: 'En resumen',
    points: [
      'Tratamos los datos que necesitamos para crear su cuenta, conectarle con especialistas, empleos, alojamiento y comunidades, y mantener la plataforma segura.',
      'No vendemos sus datos personales. En immitrip.com no usamos cookies de publicidad. Google Analytics solo funciona si acepta las cookies de análisis.',
      'Los mensajes que envía a Panfilo.ai los procesan proveedores de IA. No escriba ahí lo que no quiera compartir.',
      'Puede acceder a sus datos, corregirlos, pedir una copia o su supresión, oponerse a ciertos usos y retirar el consentimiento. Respondemos dentro del plazo legal, por regla general un mes.',
      'En Ajustes puede desactivar la personalización basada en su actividad: al desactivarla, borramos lo aprendido.',
      'Para cerrar la cuenta o recibir una copia de sus datos, escríbanos: el equipo tramita la solicitud manualmente.',
    ],
  },
  sections: [
    {
      id: 'controller',
      heading: 'Quién es el responsable de sus datos',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP es la responsable del tratamiento de los datos personales tratados en el sitio y en las aplicaciones de immitrip.com y en los productos vinculados a la marca, como HIMMIH Business y HIMMIH Ads.' },
        ...operatorBlocks('es'),
        { type: 'p', text: 'Los especialistas, organizaciones y vendedores que encuentra en la plataforma son independientes. Lo que les envíe directamente, o acuerde con ellos fuera de HIMMIH TRIP, lo tratan ellos según sus propias políticas.' },
      ],
    },
    {
      id: 'data',
      heading: 'Los datos que tratamos',
      blocks: [
        { type: 'p', text: 'Tratamos los datos que nos da, los que resultan del uso del Servicio y los que proceden de su dispositivo.' },
        {
          type: 'table',
          caption: 'Categorías de datos personales',
          head: ['Categoría', 'Qué incluye', 'De dónde vienen'],
          rows: [
            ['Cuenta y perfil', 'Nombre, nombre de usuario, correo electrónico, teléfono (opcional), fotografía, país, idioma y biografía. La contraseña nunca se guarda en claro.', 'De usted'],
            ['Perfil de migración', 'País de origen y de destino, profesión, intereses, objetivos, tareas, presupuesto e hitos del Panel de Reubicación.', 'De usted'],
            ['Contenido y comunicaciones', 'Publicaciones, historias, vídeos, comentarios, mensajes directos, valoraciones, pertenencia a comunidades y grupos, solicitudes y reservas de consultas.', 'De usted y de quien interactúa con usted'],
            ['Documentos', 'Archivos que sube a su recorrido, por ejemplo para guardarlos o pedir su análisis con IA. Se conservan en almacenamiento privado.', 'De usted'],
            ['Verificación y seguridad', 'Fotografía o ubicación del dispositivo cuando nuestro equipo las pide, elementos enviados para la insignia de verificación, autenticación en dos pasos y registros de seguridad.', 'De usted y de su dispositivo'],
            ['Pagos', 'Referencia, importe y estado de los pagos hechos mediante HandyPay y Stripe (créditos de IA, planes y depósitos en HIMMIH Ads). Los datos de la tarjeta se introducen en la página de pago y no pasan por nuestros servidores. Las transferencias bancarias las registra el equipo.', 'De usted, de HandyPay y de Stripe'],
            ["Justificante de transferencia bancaria", "Cuando paga por transferencia bancaria, y solo si lo autoriza: la ubicación del dispositivo (con unos 10 m de precisión), un selfi, la fecha y la hora. La fecha, la hora y la ubicación también quedan escritas en la referencia de la transferencia.", "De usted y de su dispositivo"],
            ['Uso y recomendaciones', 'Lo que ve, guarda, sigue, busca o descarta. Sirve para ordenar contenidos, especialistas y comunidades.', 'De su uso'],
            ["Progreso en la guía", "Los pasos de la guía de primera visita que ya completó en cada página de HIMMIH TRIP, HIMMIH Business y HIMMIH Ads, para no volver a mostrársela. Se borra con la cuenta.", "De su uso"],
            ['Datos técnicos', 'Dirección IP, tipo de navegador y de dispositivo, y registros de errores y de seguridad.', 'De su dispositivo'],
          ],
        },
        { type: 'p', text: "**Pagos por transferencia bancaria.** Cuando paga por transferencia bancaria (un plan, un paquete de créditos, «Pagar» en la conversación con soporte, un depósito en HIMMIH Ads, o un plan o créditos de Panfilo.ai en HIMMIH Business), HIMMIH TRIP le pide permiso para registrar la ubicación del dispositivo, con unos 10 m de precisión, y para hacer un selfi automáticamente, tras una cuenta atrás de 3 segundos que ve en la pantalla. Cada pregunta se hace una sola vez: lo que autorice queda recordado en este dispositivo, como todos los permisos del dispositivo en HIMMIH TRIP, y puede retirarlo en los ajustes del navegador o del teléfono. Sirve para verificar el pago y prevenir el fraude. La fecha, la hora y la ubicación también quedan escritas en la referencia que indica en la transferencia — y esa referencia también la ven las personas de su cuenta de HIMMIH Ads o de su organización que gestionan la facturación, y los bancos por los que pasa la transferencia. Si lo rechaza, o si el dispositivo no tiene cámara, la solicitud de pago sigue adelante y queda señalada para el equipo. El selfi y el registro de la ubicación solo los ve el equipo autorizado de HIMMIH TRIP que verifica pagos, y cada consulta y eliminación queda registrada. El selfi se borra automáticamente 90 días después de que se resuelva la solicitud (confirmada, rechazada o cancelada) y, en cualquier caso, 180 días después de hacerse, aunque la solicitud siga abierta — o antes si el equipo lo elimina. Un selfi y una ubicación que nunca lleguen a usarse en una solicitud se borran a las 24 horas. La ubicación de una solicitud se conserva con el registro del pago durante el período exigido por la legislación fiscal y contable." },
        { type: 'note', tone: 'info', title: 'Datos sensibles', text: 'No usamos categorías especiales de datos, como salud, religión u orientación sexual, para elegir anuncios. Si los publica o los envía en mensajes, es por iniciativa suya: piénselo antes de compartir.' },
      ],
    },
    {
      id: 'use',
      heading: 'Para qué usamos los datos y con qué fundamento',
      blocks: [
        { type: 'p', text: 'Cada uso de sus datos tiene una base legal. En síntesis:' },
        {
          type: 'table',
          caption: 'Finalidades y bases legales',
          head: ['Finalidad', 'Base legal'],
          rows: [
            ['Crear y gestionar su cuenta y prestar las funciones que pide: perfil, mensajes, reserva de consultas, Panel de Reubicación.', 'Ejecución del contrato (los Términos de servicio)'],
            ['Mostrarle contenidos, especialistas, comunidades, empleos y anuncios relevantes, según lo que indique y, si no lo desactiva, su actividad.', 'Interés legítimo en personalizar el Servicio. Puede oponerse en Ajustes'],
            ['Seguridad, prevención del fraude y de las estafas, moderación, límites de uso y verificaciones pedidas por el equipo.', 'Interés legítimo en proteger a la comunidad y obligaciones legales'],
            ['Procesar pagos y facturación.', 'Ejecución del contrato y obligaciones legales, fiscales y contables'],
            ['Enviar correos de la cuenta: confirmaciones, avisos de seguridad y cambios en los Términos.', 'Ejecución del contrato e interés legítimo'],
            ['Usar la ubicación del dispositivo o compartir el estado de su plan con una organización.', 'Consentimiento, que puede retirar en cualquier momento'],
            ["Verificar los pagos por transferencia bancaria con la ubicación del dispositivo y un selfi.", "Consentimiento, que puede retirar en cualquier momento (rechazarlo no impide la solicitud de pago), e interés legítimo en prevenir el fraude"],
            ['Mejorar el Servicio: estadísticas agregadas y corrección de errores.', 'Interés legítimo'],
            ['Cumplir la ley y responder a solicitudes de autoridades competentes.', 'Obligación legal'],
          ],
        },
      ],
    },
    {
      id: 'ai',
      heading: 'Inteligencia artificial y Panfilo.ai',
      blocks: [
        { type: 'p', text: 'Cuando usa Panfilo.ai, la evaluación de inmigración o el análisis de documentos, enviamos su mensaje, el archivo (en el análisis de documentos) y el contexto necesario de su perfil, como los países y la fase del proceso, a proveedores de IA, que devuelven la respuesta. Usamos Cloudflare (Workers AI y AI Gateway) y, como alternativa, Google (Gemini) y OpenAI.' },
        {
          type: 'ul',
          items: [
            'Envíe solo lo que quiera compartir. No escriba contraseñas, números de tarjeta ni documentos de identidad en los mensajes.',
            'Las respuestas se generan automáticamente, pueden contener errores y no son asesoramiento jurídico. Ninguna decisión con efectos legales sobre usted la toma solo la IA.',
            'Los cambios que el asistente propone a su plan solo se aplican después de que los confirme.',
            'La conversación se guarda en su dispositivo. En el servidor registramos el consumo (función usada, unidades y créditos) y las acciones que el asistente ejecuta en su cuenta después de que las confirme.',
            '**Panfilo.ai para empresas (HIMMIH Business).** Sus conversaciones se guardan en nuestros servidores, solo para usted, para que pueda retomarlas; las borra con «Nueva conversación» y forman parte de la exportación y el borrado de sus datos de IA. Cuando una organización le pide buscar talentos, Panfilo.ai recibe los datos profesionales de los perfiles visibles para las organizaciones (titular, competencias, idiomas y países), nunca el nombre, la foto ni los contactos, y no clasifica ni elige a las personas.',
          ],
        },
        { type: 'p', text: 'Cada proveedor de IA trata los datos según sus propios términos, que no controlamos.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Con quién compartimos los datos',
      blocks: [
        { type: 'p', text: 'No vendemos sus datos personales. Los compartimos solo en estas situaciones:' },
        {
          type: 'ul',
          items: [
            '**Con usted y con quien elija.** Su perfil, publicaciones y comentarios se ven según los ajustes de visibilidad que elija. Al reservar una consulta, el especialista recibe los datos necesarios para realizarla.',
            '**Organizaciones, con su consentimiento.** Si concede a una organización acceso a su panel de reubicación, esta ve ese panel (resumen del plan, tareas, documentos, presupuesto, hitos y evaluación). Nada se comparte hasta que conceda el acceso, y puede terminarlo cuando quiera.',
            '**Organizaciones, solo en cifras.** En HIMMIH Business, Panfilo.ai puede decir a una organización cuántos miembros muestran en su perfil un país de destino, el país donde están o un interés de viaje, y cuántos perfiles profesionales visibles para las organizaciones buscan un país: solo totales redondeados de grupos de 20 personas o más, nunca una lista de personas ni los datos de un miembro.',
            '**Proveedores de servicios** que tratan datos por cuenta nuestra, indicados abajo. Elegimos proveedores que ofrecen garantías adecuadas y que solo pueden usar los datos para prestarnos el servicio.',
            '**Autoridades**, cuando la ley lo exija o para proteger derechos, la seguridad y a la comunidad.',
            '**Reorganización de la empresa**, como una fusión o venta, con aviso previo y manteniendo estas garantías.',
          ],
        },
        {
          type: 'table',
          caption: 'Principales proveedores de servicios',
          head: ['Proveedor', 'Para qué', 'Datos implicados'],
          rows: [
            ['Supabase', 'Base de datos, autenticación y almacenamiento', 'Cuenta, perfil, contenido, mensajes y archivos'],
            ['Cloudflare', 'Alojamiento del sitio, entrega de archivos, seguridad y verificación antirrobot (Turnstile), sesiones de vídeo e IA (Workers AI, AI Gateway)', 'Dirección IP, solicitudes al sitio, archivos, mensajes enviados a la IA, y audio y vídeo de las sesiones'],
            ['Google (Gemini) y OpenAI', 'Proveedores de IA alternativos, a través de Cloudflare AI Gateway', 'Mensajes y archivos enviados a la IA'],
            ['HandyPay y Stripe', 'Pagos', 'Importe, estado y referencia del pago; los datos de la tarjeta los tratan HandyPay y Stripe, según sus políticas'],
            ['Resend', 'Envío de correos de la cuenta', 'Dirección de correo y contenido del mensaje'],
            ['Google Fonts, YouTube, OpenStreetMap, MapTiler y FlagCDN', 'Tipos de letra, vídeos incrustados, mapas y banderas, solicitados por su navegador', 'Dirección IP y datos técnicos de la solicitud'],
            ['Google Analytics', 'Contar visitas y páginas vistas, solo después de aceptar cookies de análisis', 'Identificador de cookie, páginas vistas, dirección IP y datos técnicos de la solicitud'],
          ],
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'Transferencias internacionales',
      blocks: [
        { type: 'p', text: 'Nuestros proveedores pueden tratar datos fuera del país donde vive, incluido fuera del Espacio Económico Europeo. Cuando ocurre, usamos los mecanismos reconocidos por la ley aplicable, como las cláusulas contractuales tipo de la Comisión Europea, las decisiones de adecuación u otras garantías equivalentes. Los datos de la tarjeta se introducen en la página de pago de HandyPay y de Stripe y los tratan HandyPay y Stripe según sus propias políticas, al amparo de las garantías de este punto.' },
      ],
    },
    {
      id: 'retention',
      heading: 'Cuánto tiempo conservamos los datos',
      blocks: [
        { type: 'p', text: 'Conservamos los datos solo el tiempo necesario para las finalidades anteriores y para cumplir obligaciones legales.' },
        {
          type: 'table',
          caption: 'Plazos de conservación',
          head: ['Datos', 'Cuánto tiempo'],
          rows: [
            ['Cuenta, perfil y contenido', 'Mientras exista la cuenta. Tras pedir el cierre, suprimimos o anonimizamos los datos, salvo los que debamos conservar por ley o por seguridad.'],
            ['Telemetría de visualización de vídeos cortos', '90 días.'],
            ['Señales de recomendación', 'Eventos en bruto hasta 120 días y registros de impresiones hasta 45 días. Lo aprendido se conserva mientras «Usar mi actividad» esté activado y se borra al desactivarlo.'],
            ['Pagos y facturación', 'El período exigido por la ley fiscal y contable.'],
            ["Selfi de un pago por transferencia", "90 días después de que se resuelva la solicitud (confirmada, rechazada o cancelada), y nunca más de 180 días después de hacerse, aunque la solicitud siga abierta; o antes si el equipo lo elimina. Un selfi y una ubicación que nunca se usen en una solicitud: 24 horas."],
            ["Ubicación y hora de un pago por transferencia", "Con el registro del pago, durante el período exigido por la ley fiscal y contable."],
            ['Registros de seguridad y de abuso', 'El tiempo necesario para detectar e investigar abusos y cumplir obligaciones legales.'],
          ],
        },
        { type: 'p', text: 'Las copias de seguridad se sustituyen en su ciclo normal, por lo que los datos suprimidos pueden tardar algún tiempo en desaparecer de ellas. Lo que otras personas ya hayan compartido, como una cita o una captura de pantalla, no está bajo nuestro control.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Sus derechos',
      blocks: [
        { type: 'p', text: 'Según la ley de protección de datos que le sea aplicable, como el RGPD en la Unión Europea y el Reino Unido o la LGPD en Brasil, tiene derecho a:' },
        {
          type: 'ul',
          items: [
            '**Acceso:** saber qué datos tratamos y recibir una copia.',
            '**Rectificación:** corregir datos inexactos o incompletos.',
            '**Supresión:** pedir que eliminemos sus datos, cuando la ley lo permita. Puede eliminar su cuenta en cualquier momento en Ajustes › Cuenta › Eliminar cuenta: el perfil, las publicaciones, los mensajes, los documentos y los registros personales se eliminan o anonimizan de inmediato, salvo lo que la ley nos obligue a conservar.',
            '**Limitación y oposición:** pedir que suspendamos un tratamiento u oponerse a él, incluida la personalización basada en interés legítimo.',
            '**Portabilidad:** recibir los datos que nos dio en un formato estructurado y de uso común.',
            '**Retirar el consentimiento** en cualquier momento, sin afectar a lo hecho antes.',
            '**No ser objeto de decisiones exclusivamente automatizadas** con efectos legales. No tomamos decisiones de ese tipo.',
          ],
        },
        { type: 'p', text: 'Puede corregir la mayoría de los datos directamente en su perfil y en [Ajustes](/settings), donde también puede desactivar las recomendaciones personalizadas. Para los demás derechos, como la copia de sus datos o el cierre de la cuenta, escriba desde el correo de la cuenta a [privacy@immigration7.com](mailto:privacy@immigration7.com). Podemos pedirle que confirme su identidad.' },
        { type: 'p', text: 'Respondemos dentro del plazo legal, por regla general un mes. Si considera que tratamos sus datos de forma indebida, puede presentar una reclamación ante la autoridad de protección de datos de su país, sin perjuicio de hablar antes con nosotros.' },
      ],
    },
    {
      id: 'security',
      heading: 'Cómo protegemos los datos',
      blocks: [
        {
          type: 'ul',
          items: [
            'Conexiones cifradas (HTTPS) en todo el sitio.',
            'Autenticación en dos pasos opcional y verificación antirrobot en el registro y el inicio de sesión.',
            'Control de acceso en la propia base de datos: cada persona solo accede a lo que le pertenece o a lo que es público.',
            'Documentos y archivos privados guardados en almacenamiento privado, con acceso restringido.',
            'Comprobación en el servidor de los archivos enviados y limpieza de contenido malicioso en los textos.',
          ],
        },
        { type: 'p', text: 'Ningún sistema es infalible. Si una violación de datos personales le pone en riesgo, se lo comunicaremos e informaremos a las autoridades conforme a la ley. Por su parte, use una contraseña única, active la autenticación en dos pasos y desconfíe de los mensajes que le pidan códigos.' },
      ],
    },
    {
      id: 'minors',
      heading: 'Menores',
      blocks: [
        { type: 'p', text: 'El Servicio está dirigido a personas de 18 años o más. No recogemos conscientemente datos de niños y, si sabemos que un niño abrió una cuenta sin autorización, la eliminamos. Donde la ley permita una edad inferior con la autorización del representante legal, esa persona es responsable de la cuenta. A los menores identificados solo les mostramos anuncios contextuales, sin personalización.' },
      ],
    },
    {
      id: 'cookies',
      heading: 'Cookies y almacenamiento local',
      blocks: [
        { type: 'p', text: 'En immitrip.com no usamos cookies de publicidad. Guardamos en el navegador lo necesario para mantener la sesión y recordar sus elecciones: el idioma, el tema, la accesibilidad y los pasos de la guía que ya completó. Las cookies de análisis de Google Analytics solo entran si acepta, y puede retirar el consentimiento en Ajustes › Cookies. Los detalles están en la [Política de cookies](/cookies).' },
      ],
    },
    {
      id: 'changes',
      heading: 'Cambios en esta política',
      blocks: [
        { type: 'p', text: 'Actualizamos esta política cuando cambiamos la forma de tratar los datos o cuando la ley lo exige. La fecha de la última actualización figura al principio de la página. Cuando el cambio sea relevante, avisamos con antelación razonable, en la aplicación o por correo.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [
        { type: 'contact', topic: 'privacy' },
        { type: 'p', text: 'Para ayuda general y preguntas sobre su cuenta, escriba a [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const sw: SitePage = {
  slug: 'privacy',
  layout: 'legal',
  lang: 'sw',
  nav: 'Sera ya Faragha',
  navDescription: 'Data tunazoshughulikia, kwa nini, na haki zako ni zipi.',
  kicker: 'Kisheria',
  title: 'Sera ya Faragha',
  intro: 'Sera hii inaeleza data binafsi ambazo HIMMIH TRIP inashughulikia, kwa nini, tunashiriki na nani, tunazihifadhi kwa muda gani na jinsi unavyoweza kutumia haki zako.',
  seo: {
    title: 'Sera ya Faragha | HIMMIH TRIP',
    description: 'Data binafsi ambazo HIMMIH TRIP inashughulikia, kwa nini, zinashirikiwa na nani, zinahifadhiwa kwa muda gani na jinsi ya kutumia haki zako.',
  },
  updated: PRIVACY_UPDATED,
  summary: {
    title: 'Kwa ufupi',
    points: [
      'Tunashughulikia data tunazohitaji ili kufungua akaunti yako, kukuunganisha na wataalamu, nafasi za kazi, makazi na jumuiya, na kuweka jukwaa salama.',
      'Hatuuzi data yako binafsi. Kwenye immitrip.com hatutumii vidakuzi vya matangazo. Google Analytics hufanya kazi tu ukikubali vidakuzi vya takwimu.',
      'Ujumbe unaoutuma kwa Panfilo.ai unachakatwa na watoa huduma wa AI. Usiandike humo chochote ambacho hutaki kishirikiwe.',
      'Unaweza kufikia na kusahihisha data yako, kuomba nakala au kufutwa kwake, kupinga baadhi ya matumizi na kuondoa ridhaa. Tunajibu ndani ya muda wa kisheria, kwa kawaida mwezi mmoja.',
      'Katika Mipangilio unaweza kuzima ubinafsishaji unaotokana na shughuli zako; ukifanya hivyo, kilichojifunzwa kinafutwa.',
      'Ili kufunga akaunti yako au kupata nakala ya data yako, tuandikie: timu inashughulikia ombi kwa mkono.',
    ],
  },
  sections: [
    {
      id: 'controller',
      heading: 'Nani anawajibika kwa data yako',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP ndiye mdhibiti wa data binafsi zinazoshughulikiwa kwenye tovuti na programu za immitrip.com na katika bidhaa zinazohusiana na chapa, kama HIMMIH Business na HIMMIH Ads.' },
        ...operatorBlocks('sw'),
        { type: 'p', text: 'Wataalamu, mashirika na wauzaji unaowapata kwenye jukwaa ni huru. Kile unachowatumia moja kwa moja, au mnachokubaliana nje ya HIMMIH TRIP, kinashughulikiwa nao chini ya sera zao wenyewe.' },
      ],
    },
    {
      id: 'data',
      heading: 'Data tunazoshughulikia',
      blocks: [
        { type: 'p', text: 'Tunashughulikia data unazotupa, data zinazotokana na kutumia Huduma na data zinazotoka kwenye kifaa chako.' },
        {
          type: 'table',
          caption: 'Makundi ya data binafsi',
          head: ['Kundi', 'Kinachojumuishwa', 'Zinapotoka'],
          rows: [
            ['Akaunti na wasifu', 'Jina, jina la mtumiaji, barua pepe, simu (si lazima), picha, nchi, lugha na maelezo mafupi. Nenosiri lako halihifadhiwi kamwe kwa maandishi wazi.', 'Wewe'],
            ['Wasifu wa uhamiaji', 'Nchi ya asili na ya kwenda, kazi, mambo yanayokuvutia, malengo, kazi za kufanya, bajeti na hatua muhimu katika Dashibodi ya Uhamishaji.', 'Wewe'],
            ['Maudhui na mawasiliano', 'Machapisho, hadithi, video, maoni, ujumbe wa moja kwa moja, tathmini, uanachama wa jumuiya na vikundi, maombi ya mashauriano na nafasi.', 'Wewe na watu wanaowasiliana nawe'],
            ['Nyaraka', 'Faili unazopakia kwenye safari yako, kwa mfano ili kuzihifadhi au kuomba uchambuzi wa AI. Zinahifadhiwa katika hifadhi ya faragha.', 'Wewe'],
            ['Uthibitishaji na usalama', 'Picha au mahali pa kifaa timu yetu inapoviomba, nyenzo zinazowasilishwa kwa beji ya uthibitishaji, uthibitishaji wa hatua mbili na kumbukumbu za usalama.', 'Wewe na kifaa chako'],
            ['Malipo', 'Kumbukumbu, kiasi na hali ya malipo yaliyofanywa kupitia HandyPay na Stripe (krediti za AI, mipango na amana za HIMMIH Ads). Maelezo ya kadi yanawekwa kwenye ukurasa wa malipo na hayapiti kwenye seva zetu. Uhamisho wa benki unarekodiwa na timu.', 'Wewe, HandyPay na Stripe'],
            ["Ushahidi wa uhamisho wa benki", "Unapolipa kwa uhamisho wa benki, na tu ukiruhusu: mahali pa kifaa chako (takriban mita 10), selfie, tarehe na saa. Tarehe, saa na mahali pia huandikwa kwenye kumbukumbu ya uhamisho.", "Wewe na kifaa chako"],
            ['Matumizi na mapendekezo', 'Unachotazama, kuhifadhi, kufuata, kutafuta au kuondoa. Kinatumika kupanga maudhui, wataalamu na jumuiya.', 'Matumizi yako ya Huduma'],
            ["Maendeleo kwenye mwongozo", "Hatua za mwongozo wa ziara ya kwanza ulizokamilisha kwenye kila ukurasa wa HIMMIH TRIP, HIMMIH Business na HIMMIH Ads, ili usionyeshwe tena. Hufutwa pamoja na akaunti.", "Matumizi yako ya Huduma"],
            ['Data za kiufundi', 'Anwani ya IP, aina ya kivinjari na kifaa, na kumbukumbu za makosa na za usalama.', 'Kifaa chako'],
          ],
        },
        { type: 'p', text: "**Malipo kwa uhamisho wa benki.** Unapolipa kwa uhamisho wa benki (mpango, kifurushi cha krediti, \"Pagar\" katika mazungumzo ya usaidizi, amana ya HIMMIH Ads, au mpango au krediti za Panfilo.ai za HIMMIH Business), HIMMIH TRIP inaomba ruhusa yako kurekodi mahali pa kifaa chako, kwa usahihi wa takriban mita 10, na kupiga selfie yenyewe, baada ya kuhesabu sekunde 3 unazoziona kwenye skrini. Kila swali huulizwa mara moja tu: unachoruhusu hukumbukwa kwenye kifaa hiki, kama ruhusa zote za kifaa kwenye HIMMIH TRIP, na unaweza kukiondoa katika mipangilio ya kivinjari au ya simu. Hii ni kuthibitisha malipo na kuzuia ulaghai. Tarehe, saa na mahali pia huandikwa kwenye kumbukumbu unayoweka kwenye uhamisho — na kumbukumbu hiyo pia huonwa na watu wa akaunti yako ya HIMMIH Ads au wa shirika lako wanaosimamia malipo yake, na benki ambazo uhamisho unapitia. Ukikataa, au kifaa chako hakina kamera, ombi la malipo linaendelea na linawekewa alama kwa ajili ya timu yetu. Selfie na rekodi ya mahali huonwa tu na wafanyakazi walioidhinishwa wa HIMMIH TRIP wanaothibitisha malipo, na kila utazamaji na ufutaji hurekodiwa. Selfie hufutwa yenyewe siku 90 baada ya ombi kushughulikiwa (kuthibitishwa, kukataliwa au kughairiwa) na, kwa vyovyote vile, siku 180 baada ya kupigwa, hata kama ombi bado liko wazi — au mapema zaidi ikiwa timu yetu itaifuta. Selfie na mahali ambavyo havikutumika kwa ombi lolote hufutwa baada ya saa 24. Mahali pa ombi hubaki pamoja na kumbukumbu ya malipo kwa kipindi kinachotakiwa na sheria za kodi na uhasibu." },
        { type: 'note', tone: 'info', title: 'Data nyeti', text: 'Hatutumii makundi maalum ya data, kama afya, dini au mwelekeo wa kimapenzi, kuchagua matangazo. Ukiyachapisha au kuyatuma katika ujumbe, huo ni uchaguzi wako mwenyewe: fikiri kabla ya kushiriki.' },
      ],
    },
    {
      id: 'use',
      heading: 'Tunatumia data kwa ajili ya nini, na kwa msingi gani',
      blocks: [
        { type: 'p', text: 'Kila matumizi ya data yako yana msingi wa kisheria. Kwa ufupi:' },
        {
          type: 'table',
          caption: 'Madhumuni na misingi ya kisheria',
          head: ['Madhumuni', 'Msingi wa kisheria'],
          rows: [
            ['Kufungua na kuendesha akaunti yako na kutoa vipengele unavyoviomba: wasifu, ujumbe, nafasi za mashauriano, Dashibodi ya Uhamishaji.', 'Utekelezaji wa mkataba (Masharti ya Huduma)'],
            ['Kukuonyesha maudhui, wataalamu, jumuiya, nafasi za kazi na matangazo yanayokuhusu, kulingana na unachotuambia na, usipozima, shughuli zako.', 'Maslahi halali ya kubinafsisha Huduma. Unaweza kupinga katika Mipangilio'],
            ['Usalama, kuzuia udanganyifu na utapeli, udhibiti wa maudhui, vikomo vya matumizi na ukaguzi unaoombwa na timu.', 'Maslahi halali ya kulinda jumuiya, na wajibu wa kisheria'],
            ['Kushughulikia malipo na ankara.', 'Utekelezaji wa mkataba na wajibu wa kisheria, wa kodi na wa uhasibu'],
            ['Kutuma barua pepe za akaunti: uthibitisho, tahadhari za usalama na mabadiliko ya Masharti.', 'Utekelezaji wa mkataba na maslahi halali'],
            ['Kutumia mahali pa kifaa chako au kushiriki hali ya mpango wako na shirika.', 'Ridhaa, ambayo unaweza kuiondoa wakati wowote'],
            ["Kuthibitisha malipo kwa uhamisho wa benki kwa mahali pa kifaa chako na selfie.", "Ridhaa, ambayo unaweza kuiondoa wakati wowote (kukataa hakusimamishi ombi la malipo), na maslahi halali ya kuzuia ulaghai"],
            ['Kuboresha Huduma: takwimu za jumla na kurekebisha hitilafu.', 'Maslahi halali'],
            ['Kutii sheria na kujibu maombi ya mamlaka husika.', 'Wajibu wa kisheria'],
          ],
        },
      ],
    },
    {
      id: 'ai',
      heading: 'Akili bandia na Panfilo.ai',
      blocks: [
        { type: 'p', text: 'Unapotumia Panfilo.ai, tathmini ya uhamiaji au uchambuzi wa nyaraka, tunatuma ujumbe wako, faili (kwa uchambuzi wa nyaraka) na muktadha unaohitajika kutoka kwenye wasifu wako, kama nchi na hatua ya mchakato, kwa watoa huduma wa AI, wanaorudisha jibu. Tunatumia Cloudflare (Workers AI na AI Gateway) na, kama mbadala, Google (Gemini) na OpenAI.' },
        {
          type: 'ul',
          items: [
            'Tuma tu kile unachotaka kushiriki. Usiandike manenosiri, namba za kadi wala nyaraka za utambulisho katika ujumbe.',
            'Majibu yanatolewa kiotomatiki, yanaweza kuwa na makosa na si ushauri wa kisheria. Hakuna uamuzi wenye athari za kisheria kwako unaofanywa na AI peke yake.',
            'Mabadiliko ambayo msaidizi anayapendekeza kwenye mpango wako yanatekelezwa tu baada ya wewe kuyathibitisha.',
            'Mazungumzo yanahifadhiwa kwenye kifaa chako. Kwenye seva zetu tunarekodi matumizi (kipengele kilichotumika, vipimo na krediti) na vitendo ambavyo msaidizi anavifanya kwenye akaunti yako baada ya wewe kuvithibitisha.',
            '**Panfilo.ai kwa biashara (HIMMIH Business).** Mazungumzo yako yanahifadhiwa kwenye seva zetu, kwa ajili yako pekee, ili uweze kuyarudia; unayafuta kwa “Mazungumzo mapya”, na ni sehemu ya uhamishaji na ufutaji wa data zako za AI. Shirika linapoiomba itafute vipaji, Panfilo.ai inapokea ukweli wa kitaaluma wa wasifu unaoonekana kwa mashirika (kichwa, ujuzi, lugha na nchi), kamwe si jina, picha wala maelezo ya mawasiliano, na haipangi wala haichagui watu.',
          ],
        },
        { type: 'p', text: 'Kila mtoa huduma wa AI anashughulikia data chini ya masharti yake mwenyewe, ambayo hatuyadhibiti.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Tunashiriki data na nani',
      blocks: [
        { type: 'p', text: 'Hatuuzi data yako binafsi. Tunaishiriki tu katika hali hizi:' },
        {
          type: 'ul',
          items: [
            '**Na wewe na yeyote unayemchagua.** Wasifu, machapisho na maoni yako yanaonekana kulingana na mipangilio ya mwonekano unayoichagua. Unapoweka nafasi ya mashauriano, mtaalamu anapokea data zinazohitajika ili kuyafanya.',
            '**Mashirika, kwa ridhaa yako.** Ukitolea shirika ufikiaji wa paneli yako ya Relocation, linaona paneli hiyo (muhtasari wa mpango, kazi, nyaraka, bajeti, hatua kuu na tathmini). Hakuna kinachoshirikiwa hadi utoe ufikiaji, na unaweza kusitisha wakati wowote.',
            '**Mashirika, kwa idadi pekee.** Katika HIMMIH Business, Panfilo.ai inaweza kuliambia shirika ni wanachama wangapi wanaonyesha kwenye wasifu wao nchi ya kwenda, nchi waliyopo au nia ya kusafiri, na ni Wasifu wa Kitaaluma wangapi unaoonekana kwa mashirika unaotafuta nchi fulani: jumla zilizokadiriwa tu za makundi ya watu 20 au zaidi, kamwe si orodha ya watu wala maelezo ya mwanachama yeyote.',
            '**Watoa huduma** wanaoshughulikia data kwa niaba yetu, walioorodheshwa hapa chini. Tunachagua watoa huduma wanaotoa kinga za kutosha na wanaoweza kutumia data tu kutupa huduma.',
            '**Mamlaka**, pale sheria inapotaka au ili kulinda haki, usalama na jumuiya.',
            '**Mabadiliko ya muundo wa kampuni**, kama kuunganishwa au kuuzwa, kwa taarifa ya awali na kudumisha kinga hizi.',
          ],
        },
        {
          type: 'table',
          caption: 'Watoa huduma wakuu',
          head: ['Mtoa huduma', 'Kwa ajili ya nini', 'Data zinazohusika'],
          rows: [
            ['Supabase', 'Hifadhidata, uthibitishaji wa kuingia na hifadhi', 'Akaunti, wasifu, maudhui, ujumbe na faili'],
            ['Cloudflare', 'Kuhifadhi tovuti, kusambaza faili, usalama na uthibitishaji dhidi ya roboti (Turnstile), vipindi vya video na AI (Workers AI, AI Gateway)', 'Anwani ya IP, maombi kwa tovuti, faili, ujumbe unaotumwa kwa AI, na sauti na video za vipindi'],
            ['Google (Gemini) na OpenAI', 'Watoa huduma mbadala wa AI, kupitia Cloudflare AI Gateway', 'Ujumbe na faili zinazotumwa kwa AI'],
            ['HandyPay na Stripe', 'Malipo', 'Kiasi, hali na kumbukumbu ya malipo; maelezo ya kadi yanashughulikiwa na HandyPay na Stripe chini ya sera zao'],
            ['Resend', 'Kutuma barua pepe za akaunti', 'Anwani ya barua pepe na maudhui ya ujumbe'],
            ['Google Fonts, YouTube, OpenStreetMap, MapTiler na FlagCDN', 'Fonti, video zilizopachikwa, ramani na bendera, zinazoombwa na kivinjari chako', 'Anwani ya IP na data za kiufundi za ombi'],
            ['Google Analytics', 'Kuhesabu ziara na kurasa zilizoonekana, tu baada ya kukubali vidakuzi vya takwimu', 'Kitambulisho cha kidakuzi, kurasa zilizoonekana, anwani ya IP na data za kiufundi za ombi'],
          ],
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'Uhamishaji wa kimataifa',
      blocks: [
        { type: 'p', text: 'Watoa huduma wetu wanaweza kushughulikia data nje ya nchi unayoishi, ikiwemo nje ya Eneo la Kiuchumi la Ulaya. Hilo linapotokea, tunatumia mbinu zinazotambuliwa na sheria inayotumika, kama vifungu vya kawaida vya mikataba vya Tume ya Ulaya, maamuzi ya utoshelevu au kinga zinazolingana. Maelezo ya kadi yanawekwa kwenye ukurasa wa malipo wa HandyPay na Stripe na yanashughulikiwa nao chini ya sera zao, kwa kinga za sehemu hii.' },
      ],
    },
    {
      id: 'retention',
      heading: 'Tunahifadhi data kwa muda gani',
      blocks: [
        { type: 'p', text: 'Tunahifadhi data kwa muda unaohitajika tu kwa madhumuni yaliyotajwa hapo juu na kutimiza wajibu wa kisheria.' },
        {
          type: 'table',
          caption: 'Vipindi vya kuhifadhi',
          head: ['Data', 'Kwa muda gani'],
          rows: [
            ['Akaunti, wasifu na maudhui', 'Wakati akaunti ipo. Baada ya kuomba ifungwe, tunafuta data au kuzifanya zisijulikane, isipokuwa zile ambazo lazima tuzihifadhi kwa sheria au kwa usalama.'],
            ['Telemetria ya kutazama video fupi', 'Siku 90.'],
            ['Ishara za mapendekezo', 'Matukio ghafi hadi siku 120 na rekodi za kuonyeshwa hadi siku 45. Kilichojifunzwa kinahifadhiwa wakati “Tumia shughuli zangu” imewashwa na kinafutwa unapoizima.'],
            ['Malipo na ankara', 'Kipindi kinachotakiwa na sheria za kodi na uhasibu.'],
            ["Selfie ya malipo kwa uhamisho wa benki", "Siku 90 baada ya ombi kushughulikiwa (kuthibitishwa, kukataliwa au kughairiwa), na kamwe si zaidi ya siku 180 baada ya kupigwa, hata kama ombi bado liko wazi; au mapema zaidi ikiwa timu yetu itaifuta. Selfie na mahali ambavyo havikutumika kwa ombi lolote: saa 24."],
            ["Mahali na saa ya malipo kwa uhamisho wa benki", "Pamoja na kumbukumbu ya malipo, kwa kipindi kinachotakiwa na sheria za kodi na uhasibu."],
            ['Kumbukumbu za usalama na matumizi mabaya', 'Kwa muda unaohitajika kugundua na kuchunguza matumizi mabaya na kutimiza wajibu wa kisheria.'],
          ],
        },
        { type: 'p', text: 'Nakala za akiba hubadilishwa katika mzunguko wao wa kawaida, kwa hiyo data zilizofutwa zinaweza kuchukua muda kutoweka humo. Kile ambacho watu wengine tayari wamekishiriki, kama nukuu au picha ya skrini, hakiko chini ya udhibiti wetu.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Haki zako',
      blocks: [
        { type: 'p', text: 'Kulingana na sheria ya ulinzi wa data inayokuhusu, kama GDPR katika Umoja wa Ulaya na Uingereza au LGPD nchini Brazili, una haki ya:' },
        {
          type: 'ul',
          items: [
            '**Kufikia:** kujua ni data gani tunazishughulikia na kupokea nakala.',
            '**Kusahihisha:** kusahihisha data zisizo sahihi au zisizokamilika.',
            '**Kufuta:** kutuomba tufute data zako, pale sheria inaporuhusu. Unaweza kufuta akaunti yako wakati wowote katika Mipangilio › Akaunti › Futa akaunti: wasifu, machapisho, ujumbe, nyaraka na rekodi binafsi zinafutwa au kufanywa zisizojulikana mara moja, isipokuwa kile ambacho sheria inatutaka tuhifadhi.',
            '**Kuwekea mipaka na kupinga:** kutuomba tusitishe matumizi fulani au kuyapinga, ikiwemo ubinafsishaji unaotokana na maslahi halali.',
            '**Kuhamisha:** kupokea data ulizotupa katika muundo uliopangwa na unaotumika kwa kawaida.',
            '**Kuondoa ridhaa** wakati wowote, bila kuathiri kilichofanywa kabla.',
            '**Kutofanyiwa maamuzi ya kiotomatiki pekee** yenye athari za kisheria. Hatufanyi maamuzi ya aina hiyo.',
          ],
        },
        { type: 'p', text: 'Unaweza kusahihisha data nyingi moja kwa moja kwenye wasifu wako na katika [Mipangilio](/settings), ambapo unaweza pia kuzima mapendekezo yaliyobinafsishwa. Kwa haki nyingine, kama nakala ya data zako au kufunga akaunti yako, andika kutoka kwenye barua pepe ya akaunti yako kwa [privacy@immigration7.com](mailto:privacy@immigration7.com). Tunaweza kukuomba uthibitishe utambulisho wako.' },
        { type: 'p', text: 'Tunajibu ndani ya muda wa kisheria, kwa kawaida mwezi mmoja. Ikiwa unaamini kwamba tunashughulikia data zako isivyofaa, unaweza kuwasilisha malalamiko kwa mamlaka ya ulinzi wa data ya nchi yako, bila kuathiri kuzungumza nasi kwanza.' },
      ],
    },
    {
      id: 'security',
      heading: 'Jinsi tunavyolinda data',
      blocks: [
        {
          type: 'ul',
          items: [
            'Miunganisho iliyosimbwa (HTTPS) kwenye tovuti nzima.',
            'Uthibitishaji wa hatua mbili wa hiari na uthibitishaji dhidi ya roboti wakati wa kujisajili na kuingia.',
            'Udhibiti wa ufikiaji ndani ya hifadhidata yenyewe: kila mtu anaweza kufikia tu kile kilicho chake au kilicho cha umma.',
            'Nyaraka na faili za faragha zinahifadhiwa katika hifadhi ya faragha, kwa ufikiaji uliowekewa mipaka.',
            'Ukaguzi upande wa seva wa faili zinazopakiwa na kusafisha maudhui hasidi katika maandishi.',
          ],
        },
        { type: 'p', text: 'Hakuna mfumo usioweza kukosea. Uvujaji wa data binafsi ukikuweka hatarini, tutakujulisha na kuziarifu mamlaka kama sheria inavyotaka. Kwa upande wako, tumia nenosiri la kipekee, washa uthibitishaji wa hatua mbili na kuwa mwangalifu na ujumbe unaokuomba misimbo.' },
      ],
    },
    {
      id: 'minors',
      heading: 'Watoto',
      blocks: [
        { type: 'p', text: 'Huduma ni kwa watu wenye umri wa miaka 18 au zaidi. Hatukusanyi kwa makusudi data za watoto na, tukigundua kwamba mtoto amefungua akaunti bila idhini, tunaifuta. Pale sheria inaporuhusu umri mdogo zaidi kwa idhini ya mlezi wa kisheria, mtu huyo anawajibika kwa akaunti. Kwa watoto waliotambuliwa tunaonyesha matangazo ya kimuktadha pekee, bila ubinafsishaji.' },
      ],
    },
    {
      id: 'cookies',
      heading: 'Vidakuzi na hifadhi ya ndani',
      blocks: [
        { type: 'p', text: 'Kwenye immitrip.com hatutumii vidakuzi vya matangazo. Tunahifadhi kwenye kivinjari kile kinachohitajika ili ubaki umeingia na tukumbuke machaguo yako: lugha, mandhari, mipangilio ya ufikivu na hatua za mwongozo ulizokamilisha. Vidakuzi vya takwimu vya Google Analytics huingia tu ukikubali, na unaweza kuondoa ridhaa katika Mipangilio › Vidakuzi. Maelezo yako katika [Sera ya Vidakuzi](/cookies).' },
      ],
    },
    {
      id: 'changes',
      heading: 'Mabadiliko ya sera hii',
      blocks: [
        { type: 'p', text: 'Tunasasisha sera hii tunapobadilisha jinsi tunavyoshughulikia data au sheria inapotaka hivyo. Tarehe ya sasisho la mwisho iko juu ya ukurasa. Mabadiliko yanapokuwa makubwa, tunatoa taarifa ya kutosha ndani ya programu au kwa barua pepe.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Mawasiliano',
      blocks: [
        { type: 'contact', topic: 'privacy' },
        { type: 'p', text: 'Kwa msaada wa jumla na maswali kuhusu akaunti yako, andika kwa [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

export const PRIVACY: Record<Lang, SitePage> = { pt, en, fr, es, sw };
