import { TERMS_UPDATED } from './dates';
import { governingLawText, operatorBlocks } from './operator';
import type { Lang, SitePage } from './types';

const pt: SitePage = {
  slug: 'terms',
  layout: 'legal',
  lang: 'pt',
  nav: 'Termos de Serviço',
  navDescription: 'As regras para usar a HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Termos de Serviço',
  intro: 'Estes Termos explicam as regras para usar a HIMMIH TRIP, a plataforma onde migrantes, especialistas, organizações e comunidades se encontram. Ao criar uma conta ou usar o serviço, aceita-os.',
  seo: {
    title: 'Termos de Serviço | HIMMIH TRIP',
    description: 'Os Termos de Serviço da HIMMIH TRIP: como usar a plataforma de imigração, regras da comunidade, serviços de terceiros, pagamentos, IA e limites de responsabilidade.',
  },
  updated: TERMS_UPDATED,
  summary: {
    title: 'Em resumo',
    points: [
      'A HIMMIH TRIP liga pessoas a especialistas, empregos, alojamento, educação e comunidades. É uma plataforma de ligação: não presta aconselhamento jurídico nem garante vistos, empregos ou resultados.',
      'A conta é sua: dados verdadeiros, credenciais protegidas e atividade sob a sua responsabilidade. É preciso ter pelo menos 18 anos.',
      'Respeite as pessoas. Fraude, burlas, assédio, discriminação e conteúdo ilegal não têm lugar aqui e levam à remoção de conteúdo ou da conta.',
      'Os especialistas, organizações e vendedores são independentes. O preço e o pagamento das consultas combinam-se diretamente com o especialista: a HIMMIH TRIP não processa esse pagamento.',
      'O Panfilo.ai e as avaliações são informação geral produzida com IA. Confirme sempre nas fontes oficiais antes de decidir.',
      'Pode deixar de usar a HIMMIH TRIP quando quiser e pedir o encerramento da conta ao suporte.',
    ],
  },
  sections: [
    {
      id: 'service',
      heading: 'Quem somos e o que oferecemos',
      blocks: [
        { type: 'p', text: 'A HIMMIH TRIP («HIMMIH TRIP», «nós») é uma plataforma digital, fundada por David Cumbo, que ajuda pessoas a planear e a viver a mudança para outro país. Operamos o site e as aplicações em immitrip.com e os produtos ligados à marca HIMMIH TRIP.' },
        ...operatorBlocks('pt'),
        { type: 'p', text: 'Em conjunto, estes serviços (o «Serviço») incluem:' },
        {
          type: 'ul',
          items: [
            '**Comunidade:** perfis, publicações, histórias, vídeos curtos, comunidades e grupos por país, mensagens diretas e eventos.',
            '**Especialistas e serviços:** um diretório de especialistas independentes (como advogados, consultores e tradutores), os seus serviços e a marcação de consultas, incluindo sessões por vídeo na própria HIMMIH TRIP.',
            '**Oportunidades:** empregos publicados por organizações no HIMMIH Talent, alojamento, educação e bolsas de estudo, e a loja HIMMIH BUY.',
            '**Planeamento com IA:** o assistente Panfilo.ai, o Painel de Relocação, a avaliação de imigração e o percurso do processo, passo a passo.',
            '**HIMMIH Business e HIMMIH Ads:** ferramentas para organizações e anunciantes.',
          ],
        },
        { type: 'p', text: 'Nem todas as funcionalidades estão disponíveis em todos os países, contas ou momentos. Podemos lançar, alterar ou retirar funcionalidades.' },
      ],
    },
    {
      id: 'acceptance',
      heading: 'Aceitar estes Termos',
      blocks: [
        { type: 'p', text: 'Ao criar uma conta, ou ao aceder ou usar o Serviço, confirma que leu e aceita estes Termos, a [Política de Privacidade](/privacy) e a [Política de Cookies](/cookies). Se não concordar, não use o Serviço.' },
        { type: 'p', text: 'Se usar a HIMMIH TRIP em nome de uma organização, declara que tem poderes para a vincular a estes Termos.' },
        { type: 'p', text: 'Podemos atualizar estes Termos, por exemplo para refletir novas funcionalidades ou exigências legais. Quando a alteração for relevante, avisamos com antecedência razoável, por exemplo na aplicação ou por e-mail. Se continuar a usar o Serviço depois de a alteração entrar em vigor, aceita os novos Termos; se não concordar, deve deixar de o usar.' },
      ],
    },
    {
      id: 'account',
      heading: 'A sua conta',
      blocks: [
        { type: 'p', text: 'Para usar a maior parte das funcionalidades precisa de uma conta.' },
        {
          type: 'ul',
          items: [
            '**Idade.** Deve ter pelo menos 18 anos ou, se a lei do seu país permitir uma idade inferior, ter a autorização do seu representante legal.',
            '**Informação verdadeira.** Forneça dados exatos e mantenha-os atualizados. Não se faça passar por outra pessoa nem por uma organização.',
            '**Segurança.** Mantenha a palavra-passe confidencial e ative a autenticação de dois fatores nas [Definições](/settings). É responsável pela atividade da sua conta; avise-nos de imediato se suspeitar de acesso não autorizado.',
            '**Verificações.** Para proteger a comunidade, a nossa equipa pode pedir-lhe uma nova fotografia de perfil ou a confirmação da sua localização. Enquanto um pedido estiver pendente, algumas ações de publicação podem ficar bloqueadas até o cumprir.',
          ],
        },
      ],
    },
    {
      id: 'community-rules',
      heading: 'Regras da comunidade',
      blocks: [
        { type: 'p', text: 'A HIMMIH TRIP existe para ajudar pessoas em momentos importantes e, muitas vezes, vulneráveis. Por isso, não pode usar o Serviço para:' },
        {
          type: 'ul',
          items: [
            'praticar fraude, burla ou engano, incluindo pedir dinheiro por vistos, empregos ou alojamento que não existem, ou fazer-se passar por uma autoridade, um advogado ou uma organização;',
            'assediar, ameaçar, humilhar ou discriminar alguém por origem, nacionalidade, etnia, religião, género, orientação sexual, deficiência ou estatuto migratório;',
            'publicar conteúdo ilegal, violento, sexualmente explícito, difamatório ou que viole direitos de terceiros, incluindo direitos de autor;',
            'partilhar dados pessoais de outras pessoas, como documentos de identificação ou contactos, sem autorização;',
            'enviar spam, publicidade não autorizada ou mensagens em massa;',
            'recolher dados do Serviço de forma automática, contornar limites de segurança ou de utilização, ou tentar aceder a contas, sistemas ou dados que não são seus;',
            'introduzir código malicioso ou prejudicar o funcionamento do Serviço.',
          ],
        },
        { type: 'note', tone: 'warning', title: 'Cuidado com burlas', text: 'A HIMMIH TRIP nunca lhe pede a palavra-passe nem códigos de verificação, e nenhum especialista ou organização precisa deles. Desconfie de pedidos de pagamento urgentes ou diferentes do que combinou. Se algo parecer suspeito, não pague, denuncie o conteúdo ou o perfil e fale connosco.' },
        { type: 'p', text: 'Pode denunciar conteúdos e bloquear contas através das opções disponíveis na aplicação.' },
      ],
    },
    {
      id: 'your-content',
      heading: 'O seu conteúdo',
      blocks: [
        { type: 'p', text: 'Continua a ser titular do conteúdo que publica (textos, fotografias, vídeos, mensagens, perfil). Para podermos prestar o Serviço, concede-nos uma licença não exclusiva, gratuita e mundial para alojar, armazenar, reproduzir, adaptar tecnicamente (por exemplo, comprimir imagens e vídeos) e mostrar esse conteúdo no Serviço, de acordo com as definições de visibilidade que escolher.' },
        { type: 'p', text: 'Esta licença termina quando eliminar o conteúdo ou a conta, salvo quando o conteúdo já tiver sido partilhado por outras pessoas ou tivermos de o conservar por motivos legais ou de segurança.' },
        { type: 'p', text: 'É responsável pelo que publica. Garante que tem os direitos necessários e que o conteúdo cumpre a lei e estes Termos.' },
        { type: 'p', text: 'Podemos analisar conteúdos, manualmente e com ferramentas automáticas, para detetar abusos, e remover ou restringir conteúdo ou contas que violem estes Termos ou a lei. Sempre que for possível e seguro, informamos a pessoa afetada.' },
        { type: 'p', text: 'Se considera que um conteúdo viola os seus direitos de autor ou outros direitos, envie-nos os detalhes para [legal@immigration7.com](mailto:legal@immigration7.com) e analisaremos o pedido.' },
      ],
    },
    {
      id: 'third-parties',
      heading: 'Especialistas, organizações e outros terceiros',
      blocks: [
        { type: 'p', text: 'Na HIMMIH TRIP encontra especialistas, organizações, anunciantes e outros membros que são independentes da HIMMIH TRIP. Cada um é responsável pelos seus serviços, informações, anúncios e ofertas.' },
        {
          type: 'ul',
          items: [
            '**A HIMMIH TRIP não é parte** no contrato entre si e um especialista, empregador, vendedor ou anunciante de alojamento, e não responde pelo que eles fazem ou deixam de fazer, na medida permitida pela lei.',
            '**Consultas.** Ao marcar uma consulta, o preço e a forma de pagamento são combinados diretamente com o especialista. A HIMMIH TRIP não processa o pagamento das consultas. Nas sessões por vídeo, a HIMMIH TRIP fornece a sala de chamada.',
            '**Selo de verificação.** O selo indica que a nossa equipa analisou os elementos que a página ou a organização submeteu (por exemplo, identificação legal, número de registo profissional, website e localização, conforme as regras em vigor). Não é uma garantia de qualidade nem de resultados, nem de que o profissional está habilitado a exercer em cada país: confirme sempre as credenciais.',
            '**Empregos, alojamento e produtos** são publicados por organizações e membros. Verifique a informação antes de se candidatar, assinar ou pagar.',
            '**Modo Panfilo.ai.** O Modo Panfilo.ai está disponível apenas para especialistas com página verificada e vem ligado por defeito. Com ele, o Panfilo.ai poderá pedir ao especialista, em nome de um membro, o preço e a duração de uma consulta para casos que precisam de uma pessoa. O especialista pode desligá-lo, limitar os pedidos por semana ou pausá-lo a qualquer momento no seu painel profissional. Os pedidos começam assim que a funcionalidade estiver disponível, e os especialistas serão informados.',
          ],
        },
      ],
    },
    {
      id: 'information-ai',
      heading: 'Informação, Panfilo.ai e ferramentas de planeamento',
      blocks: [
        { type: 'note', tone: 'info', title: 'Não é aconselhamento profissional', text: 'A HIMMIH TRIP não presta aconselhamento jurídico, fiscal ou de imigração. O conteúdo informativo, as avaliações e as respostas do Panfilo.ai são **informação geral** e podem conter erros ou estar desatualizados.' },
        { type: 'p', text: 'As regras de imigração mudam e dependem do seu caso. Use sempre as fontes oficiais indicadas (como os portais das autoridades de cada país) e, se precisar de aconselhamento, fale com um profissional habilitado. Não garantimos resultados, prazos, custos nem decisões de nenhuma autoridade.' },
        { type: 'p', text: 'O Panfilo.ai e outras funções de IA geram respostas automaticamente. Ao usá-los, as suas mensagens e o contexto necessário são tratados por fornecedores de IA, como descrito na [Política de Privacidade](/privacy). Não partilhe informação que não queira que seja tratada dessa forma. As alterações que o assistente propõe ao seu plano só se aplicam depois de as confirmar. Algumas funções de IA têm limites de utilização ou consomem créditos.' },
      ],
    },
    {
      id: 'jobs-housing-shop',
      heading: 'Empregos, alojamento, educação e loja',
      blocks: [
        {
          type: 'ul',
          items: [
            '**HIMMIH Talent.** Só mostra vagas publicadas por organizações presentes na plataforma. A candidatura é um contacto entre si e a organização; a HIMMIH TRIP não garante resposta, contratação nem condições de trabalho.',
            '**Alojamento.** Os anúncios são de proprietários e agentes. Não pague sinais ou rendas sem confirmar a identidade de quem anuncia e sem verificar o imóvel.',
            '**HIMMIH BUY.** Os produtos são vendidos por organizações identificadas no anúncio. O preço, a entrega e as condições de cada encomenda são os apresentados no momento da compra.',
            '**Educação e bolsas.** O diretório e as bolsas são informativos. Os requisitos, custos e prazos das instituições podem mudar: confirme no site oficial de cada instituição.',
          ],
        },
      ],
    },
    {
      id: 'payments',
      heading: 'Pagamentos, créditos de IA e subscrições',
      blocks: [
        { type: 'p', text: 'Algumas funcionalidades podem ser pagas, como créditos ou planos de IA. Antes de confirmar, mostramos o preço, a moeda e o que está incluído: esse é o valor dessa operação, e o comprovativo do cartão é o que a página de pagamento envia. Pode pagar por cartão ou por transferência bancária. O cartão é processado pela HandyPay, que utiliza a Stripe; a HIMMIH TRIP não recebe nem guarda os dados completos do seu cartão. As transferências bancárias são confirmadas manualmente pela equipa.' },
        { type: 'p', text: 'Os créditos e os planos aplicam-se à sua conta, não são transmissíveis e não são convertíveis em dinheiro, salvo quando a lei exigir de outra forma. Podemos alterar preços e limites para o futuro, informando-o antes de a alteração o afetar.' },
        { type: 'p', text: 'Os direitos que tem como consumidor, incluindo qualquer direito de livre resolução ou de reembolso que a lei do seu país preveja, mantêm-se e prevalecem sobre estas condições. Para cancelar uma renovação, pedir um reembolso ou se detetar uma cobrança que não reconhece, contacte o suporte. Tratamos o pedido com o prestador de pagamentos. Se não ficar resolvido, pode recorrer à autoridade de consumo do seu país.' },
        { type: 'p', text: 'As consultas com especialistas não são pagas através da HIMMIH TRIP (ver «Especialistas, organizações e outros terceiros»).' },
      ],
    },
    {
      id: 'business-ads',
      heading: 'HIMMIH Business e HIMMIH Ads',
      blocks: [
        { type: 'p', text: 'Se criar uma organização no HIMMIH Business, declara ter autoridade para o fazer e que os dados da organização são verdadeiros. Podemos pedir documentos para a verificar e recusar, suspender ou retirar a verificação. Os dados fiscais que fornecer são guardados em separado, com acesso restrito.' },
        { type: 'p', text: 'Se anunciar no HIMMIH Ads, os anúncios têm de cumprir as políticas de publicidade, que incluem regras reforçadas para setores sensíveis (como imigração, educação, seguros, serviços financeiros e alojamento). Revemos os anúncios e podemos recusá-los ou retirá-los. Não segmentamos por categorias sensíveis e quem sabemos ter menos de 18 anos só vê anúncios contextuais.' },
        { type: 'p', text: 'Os depósitos do HIMMIH Ads são pagos por cartão através da HandyPay, que utiliza a Stripe, nas condições mostradas antes do pagamento. A HIMMIH TRIP não recebe nem guarda os dados completos do cartão.' },
      ],
    },
    {
      id: 'intellectual-property',
      heading: 'Propriedade intelectual da HIMMIH TRIP',
      blocks: [
        { type: 'p', text: 'O nome HIMMIH TRIP, o logótipo, o software, o design e o conteúdo que produzimos pertencem à HIMMIH TRIP ou aos seus licenciantes. Concedemos-lhe uma licença limitada, revogável e não exclusiva para usar o Serviço de acordo com estes Termos. Não pode copiar, vender, modificar, fazer engenharia inversa nem extrair em massa o Serviço ou o seu conteúdo.' },
      ],
    },
    {
      id: 'availability-liability',
      heading: 'Disponibilidade e limitação de responsabilidade',
      blocks: [
        { type: 'p', text: 'Esforçamo-nos por manter o Serviço seguro e disponível, mas ele é prestado «tal como está», sem garantia de funcionamento ininterrupto ou isento de erros. Podemos suspender o Serviço para manutenção ou por razões de segurança.' },
        { type: 'p', text: 'Na medida máxima permitida pela lei aplicável, a HIMMIH TRIP não responde por perdas indiretas, lucros cessantes, perda de oportunidades ou de dados, nem por atos e omissões de terceiros (especialistas, organizações, vendedores, anunciantes ou outros membros). Nada nestes Termos exclui ou limita responsabilidade que a lei não permita excluir ou limitar, nem os direitos imperativos que tem como consumidor.' },
      ],
    },
    {
      id: 'suspension',
      heading: 'Suspensão e encerramento',
      blocks: [
        { type: 'p', text: 'Pode deixar de usar a HIMMIH TRIP a qualquer momento. Para pedir a desativação da conta, contacte o suporte através das [Definições](/settings) ou do endereço indicado no fim destes Termos.' },
        { type: 'p', text: 'Podemos suspender ou encerrar a sua conta, ou remover conteúdo, se violar estes Termos ou a lei, se representar um risco para outras pessoas ou para o Serviço, ou se a lei o exigir. Quando possível, avisamos antes e explicamos o motivo. As secções que, pela sua natureza, devam continuar a aplicar-se (como propriedade intelectual, limitação de responsabilidade e lei aplicável) mantêm-se depois do encerramento.' },
      ],
    },
    {
      id: 'governing-law',
      heading: 'Lei aplicável e resolução de litígios',
      blocks: [
        { type: 'p', text: governingLawText('pt') },
        { type: 'p', text: 'Antes de recorrer a tribunais ou a outros meios, peça-nos que tentemos resolver a questão por contacto direto. Se for consumidor, pode também recorrer às entidades de resolução de litígios de consumo disponíveis no seu país.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contactos',
      blocks: [
        { type: 'contact', topic: 'legal' },
        { type: 'p', text: 'Para apoio geral e questões sobre a sua conta, escreva para [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const en: SitePage = {
  slug: 'terms',
  layout: 'legal',
  lang: 'en',
  nav: 'Terms of Service',
  navDescription: 'The rules for using HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Terms of Service',
  intro: 'These Terms explain the rules for using HIMMIH TRIP, the platform where migrants, specialists, organizations and communities meet. By creating an account or using the service, you accept them.',
  seo: {
    title: 'Terms of Service | HIMMIH TRIP',
    description: "HIMMIH TRIP's Terms of Service: how to use the immigration platform, community rules, third-party services, payments, AI and limits of liability.",
  },
  updated: TERMS_UPDATED,
  summary: {
    title: 'At a glance',
    points: [
      'HIMMIH TRIP connects people with specialists, jobs, housing, education and communities. It is a connecting platform: it does not give legal advice or guarantee visas, jobs or outcomes.',
      'The account is yours: truthful details, protected credentials and responsibility for its activity. You must be at least 18.',
      'Respect people. Fraud, scams, harassment, discrimination and illegal content have no place here and lead to removal of content or of the account.',
      'Specialists, organizations and sellers are independent. The price and payment for consultations are agreed directly with the specialist: HIMMIH TRIP does not process that payment.',
      'Panfilo.ai and the assessments are general information produced with AI. Always confirm with official sources before deciding.',
      'You can stop using HIMMIH TRIP whenever you want and ask support to close your account.',
    ],
  },
  sections: [
    {
      id: 'service',
      heading: 'Who we are and what we offer',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP ("HIMMIH TRIP", "we") is a digital platform, founded by David Cumbo, that helps people plan and live a move to another country. We operate the website and apps at immitrip.com and the products linked to the HIMMIH TRIP brand.' },
        ...operatorBlocks('en'),
        { type: 'p', text: 'Together, these services (the "Service") include:' },
        {
          type: 'ul',
          items: [
            '**Community:** profiles, posts, stories, short videos, communities and groups by country, direct messages and events.',
            '**Specialists and services:** a directory of independent specialists (such as lawyers, consultants and translators), their services and consultation booking, including video sessions on HIMMIH TRIP itself.',
            '**Opportunities:** jobs posted by organizations on HIMMIH Talent, housing, education and scholarships, and the HIMMIH BUY shop.',
            '**AI planning:** the Panfilo.ai assistant, the Relocation dashboard, the immigration assessment and the step-by-step process guide.',
            '**HIMMIH Business and HIMMIH Ads:** tools for organizations and advertisers.',
          ],
        },
        { type: 'p', text: 'Not every feature is available in every country, account or moment. We may launch, change or withdraw features.' },
      ],
    },
    {
      id: 'acceptance',
      heading: 'Accepting these Terms',
      blocks: [
        { type: 'p', text: 'By creating an account, or by accessing or using the Service, you confirm that you have read and accept these Terms, the [Privacy Policy](/privacy) and the [Cookie Policy](/cookies). If you do not agree, do not use the Service.' },
        { type: 'p', text: 'If you use HIMMIH TRIP on behalf of an organization, you state that you have the authority to bind it to these Terms.' },
        { type: 'p', text: 'We may update these Terms, for example to reflect new features or legal requirements. When a change is significant, we give reasonable advance notice, for example in the app or by e-mail. If you keep using the Service after a change takes effect, you accept the new Terms; if you do not agree, you must stop using it.' },
      ],
    },
    {
      id: 'account',
      heading: 'Your account',
      blocks: [
        { type: 'p', text: 'You need an account to use most features.' },
        {
          type: 'ul',
          items: [
            '**Age.** You must be at least 18 or, where the law of your country allows a lower age, have the permission of your legal representative.',
            '**Truthful information.** Provide accurate details and keep them up to date. Do not pretend to be another person or an organization.',
            '**Security.** Keep your password confidential and turn on two-factor authentication in [Settings](/settings). You are responsible for your account\'s activity; tell us right away if you suspect unauthorized access.',
            '**Checks.** To protect the community, our team may ask you for a new profile photo or to confirm your location. While a request is pending, some publishing actions may be blocked until you complete it.',
          ],
        },
      ],
    },
    {
      id: 'community-rules',
      heading: 'Community rules',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP exists to help people at important and often vulnerable moments. So you may not use the Service to:' },
        {
          type: 'ul',
          items: [
            'commit fraud, run scams or deceive, including asking for money for visas, jobs or housing that do not exist, or pretending to be an authority, a lawyer or an organization;',
            'harass, threaten, humiliate or discriminate against anyone because of origin, nationality, ethnicity, religion, gender, sexual orientation, disability or immigration status;',
            'post content that is illegal, violent, sexually explicit, defamatory or that infringes the rights of others, including copyright;',
            "share other people's personal data, such as identity documents or contact details, without permission;",
            'send spam, unauthorized advertising or bulk messages;',
            'collect data from the Service automatically, get around security or usage limits, or try to access accounts, systems or data that are not yours;',
            'introduce malicious code or harm the operation of the Service.',
          ],
        },
        { type: 'note', tone: 'warning', title: 'Beware of scams', text: 'HIMMIH TRIP never asks you for your password or verification codes, and no specialist or organization needs them. Be wary of urgent payment requests or ones that differ from what you agreed. If something looks suspicious, do not pay, report the content or profile and contact us.' },
        { type: 'p', text: 'You can report content and block accounts using the options available in the app.' },
      ],
    },
    {
      id: 'your-content',
      heading: 'Your content',
      blocks: [
        { type: 'p', text: 'You remain the owner of the content you post (text, photos, videos, messages, profile). So that we can provide the Service, you grant us a non-exclusive, royalty-free, worldwide license to host, store, reproduce, technically adapt (for example, compress images and videos) and display that content in the Service, according to the visibility settings you choose.' },
        { type: 'p', text: 'This license ends when you delete the content or the account, except where the content has already been shared by other people or we must keep it for legal or security reasons.' },
        { type: 'p', text: 'You are responsible for what you post. You guarantee that you have the necessary rights and that the content complies with the law and these Terms.' },
        { type: 'p', text: 'We may review content, manually and with automated tools, to detect abuse, and remove or restrict content or accounts that breach these Terms or the law. Whenever it is possible and safe, we inform the person affected.' },
        { type: 'p', text: 'If you believe content infringes your copyright or other rights, send us the details at [legal@immigration7.com](mailto:legal@immigration7.com) and we will review the request.' },
      ],
    },
    {
      id: 'third-parties',
      heading: 'Specialists, organizations and other third parties',
      blocks: [
        { type: 'p', text: 'On HIMMIH TRIP you find specialists, organizations, advertisers and other members who are independent of HIMMIH TRIP. Each is responsible for their own services, information, ads and offers.' },
        {
          type: 'ul',
          items: [
            '**HIMMIH TRIP is not a party** to the contract between you and a specialist, employer, seller or housing advertiser, and is not responsible for what they do or fail to do, to the extent the law allows.',
            '**Consultations.** When you book a consultation, the price and the way of paying are agreed directly with the specialist. HIMMIH TRIP does not process payment for consultations. For video sessions, HIMMIH TRIP provides the call room.',
            '**Verification badge.** The badge means our team reviewed the details the page or organization submitted (for example, legal identification, professional registration number, website and location, under the rules in force). It is not a guarantee of quality or of results, nor that the professional is licensed to practice in each country: always confirm credentials.',
            '**Jobs, housing and products** are posted by organizations and members. Check the information before you apply, sign or pay.',
            '**Modo Panfilo.ai.** Modo Panfilo.ai is available only to specialists with a verified page and comes on by default. With it, Panfilo.ai will be able to ask the specialist, on a member\'s behalf, the price and length of a consultation for cases that need a person. The specialist can switch it off, limit the requests per week or pause it at any time in their professional dashboard. Requests begin as soon as the feature is available, and specialists will be informed.',
          ],
        },
      ],
    },
    {
      id: 'information-ai',
      heading: 'Information, Panfilo.ai and planning tools',
      blocks: [
        { type: 'note', tone: 'info', title: 'Not professional advice', text: 'HIMMIH TRIP does not provide legal, tax or immigration advice. The informational content, the assessments and the answers from Panfilo.ai are **general information** and may contain errors or be out of date.' },
        { type: 'p', text: 'Immigration rules change and depend on your case. Always use the official sources indicated (such as each country\'s authority portals) and, if you need advice, speak to a qualified professional. We do not guarantee outcomes, deadlines, costs or the decisions of any authority.' },
        { type: 'p', text: 'Panfilo.ai and other AI features generate answers automatically. When you use them, your messages and the necessary context are processed by AI providers, as described in the [Privacy Policy](/privacy). Do not share information you do not want processed that way. Changes the assistant proposes to your plan apply only after you confirm them. Some AI features have usage limits or consume credits.' },
      ],
    },
    {
      id: 'jobs-housing-shop',
      heading: 'Jobs, housing, education and the shop',
      blocks: [
        {
          type: 'ul',
          items: [
            '**HIMMIH Talent.** It only shows jobs posted by organizations on the platform. Applying is a contact between you and the organization; HIMMIH TRIP does not guarantee a reply, hiring or working conditions.',
            '**Housing.** Listings come from owners and agents. Do not pay deposits or rent without confirming who is advertising and checking the property.',
            '**HIMMIH BUY.** Products are sold by the organizations named in the listing. The price, delivery and conditions of each order are those shown at the time of purchase.',
            '**Education and scholarships.** The directory and the scholarships are informational. Institutions\' requirements, costs and deadlines can change: confirm on each institution\'s official website.',
          ],
        },
      ],
    },
    {
      id: 'payments',
      heading: 'Payments, AI credits and subscriptions',
      blocks: [
        { type: 'p', text: 'Some features may be paid, such as AI credits or plans. Before you confirm, we show the price, the currency and what is included: that is the amount of the operation, and the card receipt is the one the payment page sends. You can pay by card or by bank transfer. The card is processed by HandyPay, which uses Stripe; HIMMIH TRIP does not receive or store your full card details. Bank transfers are confirmed manually by the team.' },
        { type: 'p', text: 'Credits and plans apply to your account, are not transferable and cannot be converted into money, unless the law requires otherwise. We may change prices and limits for the future, telling you before the change affects you.' },
        { type: 'p', text: 'The rights you have as a consumer, including any right of withdrawal or refund that the law of your country provides, remain and prevail over these terms. To cancel a renewal, ask for a refund, or if you see a charge you do not recognize, contact support. We handle the request with the payment provider. If it is not resolved, you can turn to the consumer authority in your country.' },
        { type: 'p', text: 'Consultations with specialists are not paid through HIMMIH TRIP (see "Specialists, organizations and other third parties").' },
      ],
    },
    {
      id: 'business-ads',
      heading: 'HIMMIH Business and HIMMIH Ads',
      blocks: [
        { type: 'p', text: 'If you create an organization on HIMMIH Business, you state that you have the authority to do so and that the organization\'s details are true. We may ask for documents to verify it, and refuse, suspend or withdraw verification. Tax details you provide are stored separately, with restricted access.' },
        { type: 'p', text: 'If you advertise on HIMMIH Ads, your ads must comply with the advertising policies, which include stricter rules for sensitive sectors (such as immigration, education, insurance, financial services and housing). We review ads and may refuse or remove them. We do not target by sensitive categories, and people we know to be under 18 see only contextual ads.' },
        { type: 'p', text: 'HIMMIH Ads deposits are paid by card through HandyPay, which uses Stripe, on the terms shown before payment. HIMMIH TRIP does not receive or store the full card details.' },
      ],
    },
    {
      id: 'intellectual-property',
      heading: 'HIMMIH TRIP\'s intellectual property',
      blocks: [
        { type: 'p', text: 'The HIMMIH TRIP name, the logo, the software, the design and the content we produce belong to HIMMIH TRIP or its licensors. We grant you a limited, revocable, non-exclusive license to use the Service in accordance with these Terms. You may not copy, sell, modify, reverse engineer or bulk-extract the Service or its content.' },
      ],
    },
    {
      id: 'availability-liability',
      heading: 'Availability and limitation of liability',
      blocks: [
        { type: 'p', text: 'We work to keep the Service secure and available, but it is provided "as is", with no guarantee that it will run uninterrupted or error-free. We may suspend the Service for maintenance or for security reasons.' },
        { type: 'p', text: 'To the maximum extent permitted by applicable law, HIMMIH TRIP is not liable for indirect losses, lost profits, lost opportunities or data, or for the acts and omissions of third parties (specialists, organizations, sellers, advertisers or other members). Nothing in these Terms excludes or limits liability that the law does not allow to be excluded or limited, or the mandatory rights you have as a consumer.' },
      ],
    },
    {
      id: 'suspension',
      heading: 'Suspension and termination',
      blocks: [
        { type: 'p', text: 'You can stop using HIMMIH TRIP at any time. To ask for your account to be deactivated, contact support through [Settings](/settings) or the address given at the end of these Terms.' },
        { type: 'p', text: 'We may suspend or close your account, or remove content, if you breach these Terms or the law, if you pose a risk to other people or to the Service, or if the law requires it. Where possible, we warn you first and explain the reason. The sections that by their nature should continue to apply (such as intellectual property, limitation of liability and governing law) survive termination.' },
      ],
    },
    {
      id: 'governing-law',
      heading: 'Governing law and disputes',
      blocks: [
        { type: 'p', text: governingLawText('en') },
        { type: 'p', text: 'Before going to court or other means, please ask us to try to resolve the matter by direct contact. If you are a consumer, you may also turn to the consumer dispute-resolution bodies available in your country.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'legal' },
        { type: 'p', text: 'For general help and questions about your account, write to [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const fr: SitePage = {
  slug: 'terms',
  layout: 'legal',
  lang: 'fr',
  nav: "Conditions d'utilisation",
  navDescription: 'Les règles pour utiliser HIMMIH TRIP.',
  kicker: 'Mentions légales',
  title: "Conditions d'utilisation",
  intro: "Ces Conditions expliquent les règles d'utilisation de HIMMIH TRIP, la plateforme où se rencontrent migrants, spécialistes, organisations et communautés. En créant un compte ou en utilisant le service, vous les acceptez.",
  seo: {
    title: "Conditions d'utilisation | HIMMIH TRIP",
    description: "Les Conditions d'utilisation de HIMMIH TRIP : usage de la plateforme d'immigration, règles de la communauté, services tiers, paiements, IA et limites de responsabilité.",
  },
  updated: TERMS_UPDATED,
  summary: {
    title: 'En bref',
    points: [
      "HIMMIH TRIP met en relation des personnes avec des spécialistes, des emplois, des logements, des formations et des communautés. C'est une plateforme de mise en relation : elle ne donne pas de conseil juridique et ne garantit ni visa, ni emploi, ni résultat.",
      "Le compte est le vôtre : des informations exactes, des identifiants protégés et la responsabilité de son activité. Il faut avoir au moins 18 ans.",
      "Respectez les personnes. Fraude, arnaques, harcèlement, discrimination et contenus illégaux n'ont pas leur place ici et entraînent la suppression du contenu ou du compte.",
      "Les spécialistes, organisations et vendeurs sont indépendants. Le prix et le paiement des consultations se conviennent directement avec le spécialiste : HIMMIH TRIP ne traite pas ce paiement.",
      "Panfilo.ai et les évaluations sont des informations générales produites avec l'IA. Vérifiez toujours auprès des sources officielles avant de décider.",
      'Vous pouvez cesser d\'utiliser HIMMIH TRIP quand vous le souhaitez et demander la clôture de votre compte au support.',
    ],
  },
  sections: [
    {
      id: 'service',
      heading: 'Qui nous sommes et ce que nous proposons',
      blocks: [
        { type: 'p', text: "HIMMIH TRIP (« HIMMIH TRIP », « nous ») est une plateforme numérique, fondée par David Cumbo, qui aide les personnes à préparer et à vivre un départ vers un autre pays. Nous exploitons le site et les applications sur immitrip.com ainsi que les produits liés à la marque HIMMIH TRIP." },
        ...operatorBlocks('fr'),
        { type: 'p', text: 'Ensemble, ces services (le « Service ») comprennent :' },
        {
          type: 'ul',
          items: [
            '**Communauté :** profils, publications, stories, vidéos courtes, communautés et groupes par pays, messages directs et événements.',
            '**Spécialistes et services :** un annuaire de spécialistes indépendants (avocats, consultants, traducteurs, etc.), leurs services et la réservation de consultations, y compris des séances en visio sur HIMMIH TRIP.',
            "**Opportunités :** des emplois publiés par des organisations sur HIMMIH Talent, des logements, des formations et des bourses d'études, et la boutique HIMMIH BUY.",
            "**Planification avec l'IA :** l'assistant Panfilo.ai, le tableau de bord de relocalisation, l'évaluation d'immigration et le parcours de la démarche, étape par étape.",
            '**HIMMIH Business et HIMMIH Ads :** des outils pour les organisations et les annonceurs.',
          ],
        },
        { type: 'p', text: "Toutes les fonctionnalités ne sont pas disponibles dans tous les pays, pour tous les comptes ni à tout moment. Nous pouvons lancer, modifier ou retirer des fonctionnalités." },
      ],
    },
    {
      id: 'acceptance',
      heading: 'Accepter ces Conditions',
      blocks: [
        { type: 'p', text: "En créant un compte, ou en accédant au Service ou en l'utilisant, vous confirmez avoir lu et accepté ces Conditions, la [Politique de confidentialité](/privacy) et la [Politique de cookies](/cookies). Si vous n'êtes pas d'accord, n'utilisez pas le Service." },
        { type: 'p', text: "Si vous utilisez HIMMIH TRIP au nom d'une organisation, vous déclarez avoir le pouvoir de l'engager au titre de ces Conditions." },
        { type: 'p', text: "Nous pouvons mettre à jour ces Conditions, par exemple pour tenir compte de nouvelles fonctionnalités ou d'exigences légales. Lorsque la modification est importante, nous vous prévenons dans un délai raisonnable, par exemple dans l'application ou par e-mail. Si vous continuez à utiliser le Service après l'entrée en vigueur de la modification, vous acceptez les nouvelles Conditions ; sinon, vous devez cesser de l'utiliser." },
      ],
    },
    {
      id: 'account',
      heading: 'Votre compte',
      blocks: [
        { type: 'p', text: 'Un compte est nécessaire pour utiliser la plupart des fonctionnalités.' },
        {
          type: 'ul',
          items: [
            "**Âge.** Vous devez avoir au moins 18 ans ou, si la loi de votre pays autorise un âge inférieur, disposer de l'autorisation de votre représentant légal.",
            "**Informations exactes.** Fournissez des données exactes et tenez-les à jour. Ne vous faites pas passer pour une autre personne ni pour une organisation.",
            "**Sécurité.** Gardez votre mot de passe confidentiel et activez l'authentification à deux facteurs dans les [Paramètres](/settings). Vous êtes responsable de l'activité de votre compte ; prévenez-nous immédiatement si vous soupçonnez un accès non autorisé.",
            "**Vérifications.** Pour protéger la communauté, notre équipe peut vous demander une nouvelle photo de profil ou la confirmation de votre position. Tant qu'une demande est en attente, certaines actions de publication peuvent être bloquées jusqu'à ce que vous y répondiez.",
          ],
        },
      ],
    },
    {
      id: 'community-rules',
      heading: 'Règles de la communauté',
      blocks: [
        { type: 'p', text: "HIMMIH TRIP existe pour aider des personnes à des moments importants et souvent vulnérables. Vous ne pouvez donc pas utiliser le Service pour :" },
        {
          type: 'ul',
          items: [
            "commettre une fraude, une arnaque ou tromper, y compris demander de l'argent pour des visas, des emplois ou des logements qui n'existent pas, ou vous faire passer pour une autorité, un avocat ou une organisation ;",
            "harceler, menacer, humilier ou discriminer quelqu'un en raison de son origine, de sa nationalité, de son ethnie, de sa religion, de son genre, de son orientation sexuelle, de son handicap ou de son statut migratoire ;",
            "publier un contenu illégal, violent, sexuellement explicite, diffamatoire ou portant atteinte aux droits de tiers, y compris le droit d'auteur ;",
            "partager sans autorisation des données personnelles d'autres personnes, comme des pièces d'identité ou des coordonnées ;",
            "envoyer du spam, de la publicité non autorisée ou des messages en masse ;",
            "collecter automatiquement des données du Service, contourner les limites de sécurité ou d'utilisation, ou tenter d'accéder à des comptes, systèmes ou données qui ne sont pas les vôtres ;",
            "introduire du code malveillant ou nuire au fonctionnement du Service.",
          ],
        },
        { type: 'note', tone: 'warning', title: 'Méfiez-vous des arnaques', text: "HIMMIH TRIP ne vous demande jamais votre mot de passe ni de codes de vérification, et aucun spécialiste ni aucune organisation n'en a besoin. Méfiez-vous des demandes de paiement urgentes ou différentes de ce que vous avez convenu. Si quelque chose vous paraît suspect, ne payez pas, signalez le contenu ou le profil et contactez-nous." },
        { type: 'p', text: "Vous pouvez signaler des contenus et bloquer des comptes grâce aux options disponibles dans l'application." },
      ],
    },
    {
      id: 'your-content',
      heading: 'Votre contenu',
      blocks: [
        { type: 'p', text: "Vous restez titulaire du contenu que vous publiez (textes, photos, vidéos, messages, profil). Pour que nous puissions fournir le Service, vous nous accordez une licence non exclusive, gratuite et mondiale pour héberger, stocker, reproduire, adapter techniquement (par exemple compresser des images et des vidéos) et afficher ce contenu dans le Service, selon les paramètres de visibilité que vous choisissez." },
        { type: 'p', text: "Cette licence prend fin lorsque vous supprimez le contenu ou le compte, sauf si le contenu a déjà été partagé par d'autres personnes ou si nous devons le conserver pour des raisons légales ou de sécurité." },
        { type: 'p', text: "Vous êtes responsable de ce que vous publiez. Vous garantissez disposer des droits nécessaires et que le contenu respecte la loi et ces Conditions." },
        { type: 'p', text: "Nous pouvons examiner les contenus, manuellement et avec des outils automatiques, pour détecter les abus, et supprimer ou restreindre les contenus ou comptes qui enfreignent ces Conditions ou la loi. Lorsque c'est possible et sans danger, nous informons la personne concernée." },
        { type: 'p', text: "Si vous estimez qu'un contenu porte atteinte à votre droit d'auteur ou à d'autres droits, envoyez-nous les détails à [legal@immigration7.com](mailto:legal@immigration7.com) et nous examinerons la demande." },
      ],
    },
    {
      id: 'third-parties',
      heading: 'Spécialistes, organisations et autres tiers',
      blocks: [
        { type: 'p', text: "Sur HIMMIH TRIP, vous trouvez des spécialistes, des organisations, des annonceurs et d'autres membres qui sont indépendants de HIMMIH TRIP. Chacun est responsable de ses services, informations, annonces et offres." },
        {
          type: 'ul',
          items: [
            "**HIMMIH TRIP n'est pas partie** au contrat entre vous et un spécialiste, un employeur, un vendeur ou un annonceur de logement, et n'est pas responsable de ce qu'ils font ou ne font pas, dans la mesure permise par la loi.",
            "**Consultations.** Lorsque vous réservez une consultation, le prix et le mode de paiement se conviennent directement avec le spécialiste. HIMMIH TRIP ne traite pas le paiement des consultations. Pour les séances en visio, HIMMIH TRIP fournit la salle d'appel.",
            "**Badge de vérification.** Le badge signifie que notre équipe a examiné les éléments soumis par la page ou l'organisation (par exemple identité légale, numéro d'inscription professionnelle, site web et localisation, selon les règles en vigueur). Ce n'est ni une garantie de qualité ou de résultats, ni la preuve que le professionnel est habilité à exercer dans chaque pays : vérifiez toujours les qualifications.",
            "**Emplois, logements et produits** sont publiés par des organisations et des membres. Vérifiez les informations avant de postuler, de signer ou de payer.",
            "**Modo Panfilo.ai.** Le Modo Panfilo.ai est disponible uniquement pour les spécialistes dont la page est vérifiée et il est activé par défaut. Avec lui, Panfilo.ai pourra demander au spécialiste, au nom d'un membre, le prix et la durée d'une consultation pour des cas qui demandent une personne. Le spécialiste peut le désactiver, limiter les demandes par semaine ou le mettre en pause à tout moment dans son espace professionnel. Les demandes commencent dès que la fonctionnalité est disponible, et les spécialistes en seront informés.",
          ],
        },
      ],
    },
    {
      id: 'information-ai',
      heading: "Information, Panfilo.ai et outils de planification",
      blocks: [
        { type: 'note', tone: 'info', title: "Pas un conseil professionnel", text: "HIMMIH TRIP ne fournit pas de conseil juridique, fiscal ou en matière d'immigration. Les contenus informatifs, les évaluations et les réponses de Panfilo.ai sont des **informations générales** et peuvent contenir des erreurs ou être périmés." },
        { type: 'p', text: "Les règles d'immigration changent et dépendent de votre situation. Utilisez toujours les sources officielles indiquées (comme les portails des autorités de chaque pays) et, si vous avez besoin de conseils, adressez-vous à un professionnel habilité. Nous ne garantissons ni résultats, ni délais, ni coûts, ni décisions d'une autorité." },
        { type: 'p', text: "Panfilo.ai et les autres fonctions d'IA génèrent des réponses automatiquement. En les utilisant, vos messages et le contexte nécessaire sont traités par des fournisseurs d'IA, comme décrit dans la [Politique de confidentialité](/privacy). Ne partagez pas d'informations que vous ne souhaitez pas voir traitées ainsi. Les modifications que l'assistant propose à votre plan ne s'appliquent qu'après votre confirmation. Certaines fonctions d'IA ont des limites d'utilisation ou consomment des crédits." },
      ],
    },
    {
      id: 'jobs-housing-shop',
      heading: 'Emplois, logements, formation et boutique',
      blocks: [
        {
          type: 'ul',
          items: [
            "**HIMMIH Talent.** Il n'affiche que des offres publiées par des organisations présentes sur la plateforme. Postuler est un contact entre vous et l'organisation ; HIMMIH TRIP ne garantit ni réponse, ni embauche, ni conditions de travail.",
            "**Logement.** Les annonces émanent de propriétaires et d'agents. Ne versez ni acompte ni loyer sans avoir confirmé l'identité de l'annonceur et vérifié le bien.",
            "**HIMMIH BUY.** Les produits sont vendus par les organisations indiquées dans l'annonce. Le prix, la livraison et les conditions de chaque commande sont ceux affichés au moment de l'achat.",
            "**Formation et bourses.** L'annuaire et les bourses sont donnés à titre informatif. Les conditions, coûts et délais des établissements peuvent changer : vérifiez sur le site officiel de chaque établissement.",
          ],
        },
      ],
    },
    {
      id: 'payments',
      heading: "Paiements, crédits d'IA et abonnements",
      blocks: [
        { type: 'p', text: "Certaines fonctionnalités peuvent être payantes, comme les crédits ou les forfaits d'IA. Avant de confirmer, nous affichons le prix, la devise et ce qui est inclus. C'est le montant de l'opération, et le reçu de la carte est celui qu'envoie la page de paiement. Vous pouvez payer par carte ou par virement. La carte est traitée par HandyPay, qui s'appuie sur Stripe ; HIMMIH TRIP ne reçoit ni ne conserve les données complètes de votre carte. Les virements sont confirmés manuellement par l'équipe." },
        { type: 'p', text: "Les crédits et les forfaits s'appliquent à votre compte, ne sont pas transmissibles et ne peuvent pas être convertis en argent, sauf si la loi en dispose autrement. Nous pouvons modifier les prix et les limites pour l'avenir, en vous prévenant avant que la modification ne vous concerne." },
        { type: 'p', text: "Les droits dont vous disposez en tant que consommateur, y compris tout droit de rétractation ou de remboursement prévu par la loi de votre pays, sont maintenus et prévalent sur ces conditions. Pour annuler un renouvellement, demander un remboursement, ou si vous constatez un prélèvement que vous ne reconnaissez pas, contactez le support. Nous traitons la demande avec le prestataire de paiement. Si elle n'est pas résolue, vous pouvez vous adresser à l'autorité de consommation de votre pays." },
        { type: 'p', text: "Les consultations avec des spécialistes ne sont pas payées via HIMMIH TRIP (voir « Spécialistes, organisations et autres tiers »)." },
      ],
    },
    {
      id: 'business-ads',
      heading: 'HIMMIH Business et HIMMIH Ads',
      blocks: [
        { type: 'p', text: "Si vous créez une organisation sur HIMMIH Business, vous déclarez avoir le pouvoir de le faire et que les informations de l'organisation sont exactes. Nous pouvons demander des documents pour la vérifier, et refuser, suspendre ou retirer la vérification. Les données fiscales que vous fournissez sont conservées séparément, avec un accès restreint." },
        { type: 'p', text: "Si vous faites de la publicité sur HIMMIH Ads, vos annonces doivent respecter les politiques publicitaires, qui comprennent des règles renforcées pour les secteurs sensibles (comme l'immigration, la formation, l'assurance, les services financiers et le logement). Nous examinons les annonces et pouvons les refuser ou les retirer. Nous ne ciblons pas selon des catégories sensibles et les personnes que nous savons mineures ne voient que des annonces contextuelles." },
        { type: 'p', text: "Les dépôts HIMMIH Ads sont payés par carte via HandyPay, qui s'appuie sur Stripe, aux conditions affichées avant le paiement. HIMMIH TRIP ne reçoit ni ne conserve les données complètes de la carte." },
      ],
    },
    {
      id: 'intellectual-property',
      heading: 'Propriété intellectuelle de HIMMIH TRIP',
      blocks: [
        { type: 'p', text: "Le nom HIMMIH TRIP, le logo, le logiciel, le design et le contenu que nous produisons appartiennent à HIMMIH TRIP ou à ses concédants. Nous vous accordons une licence limitée, révocable et non exclusive pour utiliser le Service conformément à ces Conditions. Vous ne pouvez pas copier, vendre, modifier, décompiler ni extraire en masse le Service ou son contenu." },
      ],
    },
    {
      id: 'availability-liability',
      heading: 'Disponibilité et limitation de responsabilité',
      blocks: [
        { type: 'p', text: "Nous nous efforçons de maintenir le Service sûr et disponible, mais il est fourni « en l'état », sans garantie de fonctionnement ininterrompu ou sans erreur. Nous pouvons suspendre le Service pour maintenance ou pour des raisons de sécurité." },
        { type: 'p', text: "Dans la mesure maximale permise par la loi applicable, HIMMIH TRIP n'est pas responsable des pertes indirectes, des manques à gagner, de la perte d'opportunités ou de données, ni des actes et omissions de tiers (spécialistes, organisations, vendeurs, annonceurs ou autres membres). Rien dans ces Conditions n'exclut ni ne limite une responsabilité que la loi ne permet pas d'exclure ou de limiter, ni les droits impératifs dont vous disposez en tant que consommateur." },
      ],
    },
    {
      id: 'suspension',
      heading: 'Suspension et résiliation',
      blocks: [
        { type: 'p', text: "Vous pouvez cesser d'utiliser HIMMIH TRIP à tout moment. Pour demander la désactivation de votre compte, contactez le support via les [Paramètres](/settings) ou l'adresse indiquée à la fin de ces Conditions." },
        { type: 'p', text: "Nous pouvons suspendre ou fermer votre compte, ou supprimer du contenu, si vous enfreignez ces Conditions ou la loi, si vous présentez un risque pour d'autres personnes ou pour le Service, ou si la loi l'exige. Lorsque c'est possible, nous vous prévenons avant et nous expliquons le motif. Les sections qui, par nature, doivent continuer à s'appliquer (comme la propriété intellectuelle, la limitation de responsabilité et le droit applicable) survivent à la résiliation." },
      ],
    },
    {
      id: 'governing-law',
      heading: 'Droit applicable et règlement des litiges',
      blocks: [
        { type: 'p', text: governingLawText('fr') },
        { type: 'p', text: "Avant de saisir un tribunal ou d'autres voies, demandez-nous de tenter de régler la question par un contact direct. Si vous êtes consommateur, vous pouvez aussi recourir aux organismes de règlement des litiges de consommation disponibles dans votre pays." },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { type: 'contact', topic: 'legal' },
        { type: 'p', text: "Pour une aide générale et des questions sur votre compte, écrivez à [support@immigration7.com](mailto:support@immigration7.com)." },
      ],
    },
  ],
};

const es: SitePage = {
  slug: 'terms',
  layout: 'legal',
  lang: 'es',
  nav: 'Términos de servicio',
  navDescription: 'Las reglas para usar HIMMIH TRIP.',
  kicker: 'Legal',
  title: 'Términos de servicio',
  intro: 'Estos Términos explican las reglas para usar HIMMIH TRIP, la plataforma donde se encuentran migrantes, especialistas, organizaciones y comunidades. Al crear una cuenta o usar el servicio, usted los acepta.',
  seo: {
    title: 'Términos de servicio | HIMMIH TRIP',
    description: 'Los Términos de servicio de HIMMIH TRIP: cómo usar la plataforma de inmigración, reglas de la comunidad, servicios de terceros, pagos, IA y límites de responsabilidad.',
  },
  updated: TERMS_UPDATED,
  summary: {
    title: 'En resumen',
    points: [
      'HIMMIH TRIP conecta a las personas con especialistas, empleos, alojamiento, educación y comunidades. Es una plataforma de conexión: no presta asesoramiento jurídico ni garantiza visados, empleos ni resultados.',
      'La cuenta es suya: datos veraces, credenciales protegidas y responsabilidad por su actividad. Hay que tener al menos 18 años.',
      'Respete a las personas. El fraude, las estafas, el acoso, la discriminación y el contenido ilegal no tienen cabida aquí y conllevan la retirada del contenido o de la cuenta.',
      'Los especialistas, las organizaciones y los vendedores son independientes. El precio y el pago de las consultas se acuerdan directamente con el especialista: HIMMIH TRIP no procesa ese pago.',
      'Panfilo.ai y las evaluaciones son información general producida con IA. Confirme siempre en las fuentes oficiales antes de decidir.',
      'Puede dejar de usar HIMMIH TRIP cuando quiera y pedir al soporte el cierre de su cuenta.',
    ],
  },
  sections: [
    {
      id: 'service',
      heading: 'Quiénes somos y qué ofrecemos',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP («HIMMIH TRIP», «nosotros») es una plataforma digital, fundada por David Cumbo, que ayuda a las personas a planificar y vivir el traslado a otro país. Operamos el sitio web y las aplicaciones en immitrip.com y los productos vinculados a la marca HIMMIH TRIP.' },
        ...operatorBlocks('es'),
        { type: 'p', text: 'En conjunto, estos servicios (el «Servicio») incluyen:' },
        {
          type: 'ul',
          items: [
            '**Comunidad:** perfiles, publicaciones, historias, vídeos cortos, comunidades y grupos por país, mensajes directos y eventos.',
            '**Especialistas y servicios:** un directorio de especialistas independientes (como abogados, consultores y traductores), sus servicios y la reserva de consultas, incluidas sesiones por vídeo en la propia HIMMIH TRIP.',
            '**Oportunidades:** empleos publicados por organizaciones en HIMMIH Talent, alojamiento, educación y becas, y la tienda HIMMIH BUY.',
            '**Planificación con IA:** el asistente Panfilo.ai, el Panel de Reubicación, la evaluación de inmigración y la guía del proceso, paso a paso.',
            '**HIMMIH Business y HIMMIH Ads:** herramientas para organizaciones y anunciantes.',
          ],
        },
        { type: 'p', text: 'No todas las funciones están disponibles en todos los países, cuentas o momentos. Podemos lanzar, cambiar o retirar funciones.' },
      ],
    },
    {
      id: 'acceptance',
      heading: 'Aceptar estos Términos',
      blocks: [
        { type: 'p', text: 'Al crear una cuenta, o al acceder al Servicio o usarlo, confirma que ha leído y acepta estos Términos, la [Política de privacidad](/privacy) y la [Política de cookies](/cookies). Si no está de acuerdo, no use el Servicio.' },
        { type: 'p', text: 'Si usa HIMMIH TRIP en nombre de una organización, declara tener poderes para vincularla a estos Términos.' },
        { type: 'p', text: 'Podemos actualizar estos Términos, por ejemplo para reflejar nuevas funciones o exigencias legales. Cuando el cambio sea relevante, avisamos con antelación razonable, por ejemplo en la aplicación o por correo electrónico. Si sigue usando el Servicio después de que el cambio entre en vigor, acepta los nuevos Términos; si no está de acuerdo, debe dejar de usarlo.' },
      ],
    },
    {
      id: 'account',
      heading: 'Su cuenta',
      blocks: [
        { type: 'p', text: 'Necesita una cuenta para usar la mayor parte de las funciones.' },
        {
          type: 'ul',
          items: [
            '**Edad.** Debe tener al menos 18 años o, si la ley de su país permite una edad inferior, contar con la autorización de su representante legal.',
            '**Información veraz.** Facilite datos exactos y manténgalos actualizados. No se haga pasar por otra persona ni por una organización.',
            '**Seguridad.** Mantenga su contraseña confidencial y active la autenticación de dos factores en [Ajustes](/settings). Es responsable de la actividad de su cuenta; avísenos de inmediato si sospecha de un acceso no autorizado.',
            '**Verificaciones.** Para proteger a la comunidad, nuestro equipo puede pedirle una nueva foto de perfil o la confirmación de su ubicación. Mientras una solicitud esté pendiente, algunas acciones de publicación pueden quedar bloqueadas hasta que la cumpla.',
          ],
        },
      ],
    },
    {
      id: 'community-rules',
      heading: 'Reglas de la comunidad',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP existe para ayudar a las personas en momentos importantes y, a menudo, vulnerables. Por eso no puede usar el Servicio para:' },
        {
          type: 'ul',
          items: [
            'cometer fraude, estafar o engañar, incluido pedir dinero por visados, empleos o alojamiento que no existen, o hacerse pasar por una autoridad, un abogado o una organización;',
            'acosar, amenazar, humillar o discriminar a alguien por su origen, nacionalidad, etnia, religión, género, orientación sexual, discapacidad o situación migratoria;',
            'publicar contenido ilegal, violento, sexualmente explícito, difamatorio o que infrinja derechos de terceros, incluidos los derechos de autor;',
            'compartir sin autorización datos personales de otras personas, como documentos de identidad o contactos;',
            'enviar spam, publicidad no autorizada o mensajes masivos;',
            'recopilar datos del Servicio de forma automática, eludir límites de seguridad o de uso, o intentar acceder a cuentas, sistemas o datos que no son suyos;',
            'introducir código malicioso o perjudicar el funcionamiento del Servicio.',
          ],
        },
        { type: 'note', tone: 'warning', title: 'Cuidado con las estafas', text: 'HIMMIH TRIP nunca le pide su contraseña ni códigos de verificación, y ningún especialista ni organización los necesita. Desconfíe de peticiones de pago urgentes o distintas de lo que acordó. Si algo le parece sospechoso, no pague, denuncie el contenido o el perfil y contáctenos.' },
        { type: 'p', text: 'Puede denunciar contenidos y bloquear cuentas mediante las opciones disponibles en la aplicación.' },
      ],
    },
    {
      id: 'your-content',
      heading: 'Su contenido',
      blocks: [
        { type: 'p', text: 'Sigue siendo titular del contenido que publica (textos, fotografías, vídeos, mensajes, perfil). Para que podamos prestar el Servicio, nos concede una licencia no exclusiva, gratuita y mundial para alojar, almacenar, reproducir, adaptar técnicamente (por ejemplo, comprimir imágenes y vídeos) y mostrar ese contenido en el Servicio, de acuerdo con los ajustes de visibilidad que elija.' },
        { type: 'p', text: 'Esta licencia termina cuando elimine el contenido o la cuenta, salvo que el contenido ya haya sido compartido por otras personas o tengamos que conservarlo por motivos legales o de seguridad.' },
        { type: 'p', text: 'Usted es responsable de lo que publica. Garantiza que tiene los derechos necesarios y que el contenido cumple la ley y estos Términos.' },
        { type: 'p', text: 'Podemos revisar contenidos, manualmente y con herramientas automáticas, para detectar abusos, y retirar o restringir contenido o cuentas que incumplan estos Términos o la ley. Siempre que sea posible y seguro, informamos a la persona afectada.' },
        { type: 'p', text: 'Si considera que un contenido infringe sus derechos de autor u otros derechos, envíenos los detalles a [legal@immigration7.com](mailto:legal@immigration7.com) y estudiaremos la solicitud.' },
      ],
    },
    {
      id: 'third-parties',
      heading: 'Especialistas, organizaciones y otros terceros',
      blocks: [
        { type: 'p', text: 'En HIMMIH TRIP encuentra especialistas, organizaciones, anunciantes y otros miembros que son independientes de HIMMIH TRIP. Cada uno es responsable de sus servicios, información, anuncios y ofertas.' },
        {
          type: 'ul',
          items: [
            '**HIMMIH TRIP no es parte** del contrato entre usted y un especialista, empleador, vendedor o anunciante de alojamiento, y no responde de lo que hagan o dejen de hacer, en la medida que permita la ley.',
            '**Consultas.** Al reservar una consulta, el precio y la forma de pago se acuerdan directamente con el especialista. HIMMIH TRIP no procesa el pago de las consultas. En las sesiones por vídeo, HIMMIH TRIP proporciona la sala de la llamada.',
            '**Sello de verificación.** El sello indica que nuestro equipo revisó los datos que la página o la organización presentó (por ejemplo, identificación legal, número de colegiación o registro profesional, sitio web y ubicación, según las reglas vigentes). No es una garantía de calidad ni de resultados, ni de que el profesional esté habilitado para ejercer en cada país: confirme siempre las credenciales.',
            '**Empleos, alojamiento y productos** los publican organizaciones y miembros. Compruebe la información antes de postularse, firmar o pagar.',
            '**Modo Panfilo.ai.** El Modo Panfilo.ai está disponible solo para especialistas con página verificada y viene activado por defecto. Con él, Panfilo.ai podrá pedir al especialista, en nombre de un miembro, el precio y la duración de una consulta para casos que necesitan a una persona. El especialista puede desactivarlo, limitar las solicitudes por semana o pausarlo en cualquier momento en su panel profesional. Las solicitudes empiezan en cuanto la funcionalidad esté disponible, y se informará a los especialistas.',
          ],
        },
      ],
    },
    {
      id: 'information-ai',
      heading: 'Información, Panfilo.ai y herramientas de planificación',
      blocks: [
        { type: 'note', tone: 'info', title: 'No es asesoramiento profesional', text: 'HIMMIH TRIP no presta asesoramiento jurídico, fiscal ni de inmigración. El contenido informativo, las evaluaciones y las respuestas de Panfilo.ai son **información general** y pueden contener errores o estar desactualizados.' },
        { type: 'p', text: 'Las normas de inmigración cambian y dependen de su caso. Use siempre las fuentes oficiales indicadas (como los portales de las autoridades de cada país) y, si necesita asesoramiento, hable con un profesional habilitado. No garantizamos resultados, plazos, costes ni decisiones de ninguna autoridad.' },
        { type: 'p', text: 'Panfilo.ai y otras funciones de IA generan respuestas automáticamente. Al usarlas, sus mensajes y el contexto necesario son tratados por proveedores de IA, como se describe en la [Política de privacidad](/privacy). No comparta información que no desee que se trate de ese modo. Los cambios que el asistente proponga a su plan solo se aplican después de que los confirme. Algunas funciones de IA tienen límites de uso o consumen créditos.' },
      ],
    },
    {
      id: 'jobs-housing-shop',
      heading: 'Empleos, alojamiento, educación y tienda',
      blocks: [
        {
          type: 'ul',
          items: [
            '**HIMMIH Talent.** Solo muestra ofertas publicadas por organizaciones presentes en la plataforma. Postularse es un contacto entre usted y la organización; HIMMIH TRIP no garantiza respuesta, contratación ni condiciones laborales.',
            '**Alojamiento.** Los anuncios son de propietarios y agentes. No pague señales ni alquileres sin confirmar la identidad de quien anuncia y sin comprobar el inmueble.',
            '**HIMMIH BUY.** Los productos los venden las organizaciones identificadas en el anuncio. El precio, la entrega y las condiciones de cada pedido son los mostrados en el momento de la compra.',
            '**Educación y becas.** El directorio y las becas son informativos. Los requisitos, costes y plazos de las instituciones pueden cambiar: confírmelos en el sitio web oficial de cada institución.',
          ],
        },
      ],
    },
    {
      id: 'payments',
      heading: 'Pagos, créditos de IA y suscripciones',
      blocks: [
        { type: 'p', text: 'Algunas funciones pueden ser de pago, como los créditos o planes de IA. Antes de confirmar, mostramos el precio, la moneda y lo que incluye. Ese es el importe de la operación, y el comprobante de la tarjeta es el que envía la página de pago. Puede pagar con tarjeta o por transferencia bancaria. La tarjeta la procesa HandyPay, que utiliza Stripe; HIMMIH TRIP no recibe ni guarda los datos completos de su tarjeta. Las transferencias bancarias las confirma el equipo manualmente.' },
        { type: 'p', text: 'Los créditos y los planes se aplican a su cuenta, no son transferibles y no son convertibles en dinero, salvo que la ley exija otra cosa. Podemos cambiar precios y límites para el futuro, informándole antes de que el cambio le afecte.' },
        { type: 'p', text: 'Se mantienen los derechos que tiene como consumidor, incluido cualquier derecho de desistimiento o de reembolso que prevea la ley de su país, y prevalecen sobre estas condiciones. Para cancelar una renovación, pedir un reembolso o si detecta un cargo que no reconoce, contacte con el soporte. Tratamos la solicitud con el prestador de pagos. Si no queda resuelta, puede acudir a la autoridad de consumo de su país.' },
        { type: 'p', text: 'Las consultas con especialistas no se pagan a través de HIMMIH TRIP (véase «Especialistas, organizaciones y otros terceros»).' },
      ],
    },
    {
      id: 'business-ads',
      heading: 'HIMMIH Business y HIMMIH Ads',
      blocks: [
        { type: 'p', text: 'Si crea una organización en HIMMIH Business, declara tener autoridad para hacerlo y que los datos de la organización son veraces. Podemos pedir documentos para verificarla y rechazar, suspender o retirar la verificación. Los datos fiscales que facilite se guardan por separado, con acceso restringido.' },
        { type: 'p', text: 'Si anuncia en HIMMIH Ads, sus anuncios deben cumplir las políticas de publicidad, que incluyen reglas reforzadas para sectores sensibles (como inmigración, educación, seguros, servicios financieros y alojamiento). Revisamos los anuncios y podemos rechazarlos o retirarlos. No segmentamos por categorías sensibles y quienes sabemos que son menores de 18 años solo ven anuncios contextuales.' },
        { type: 'p', text: 'Los depósitos de HIMMIH Ads se pagan con tarjeta a través de HandyPay, que utiliza Stripe, en las condiciones mostradas antes del pago. HIMMIH TRIP no recibe ni guarda los datos completos de la tarjeta.' },
      ],
    },
    {
      id: 'intellectual-property',
      heading: 'Propiedad intelectual de HIMMIH TRIP',
      blocks: [
        { type: 'p', text: 'El nombre HIMMIH TRIP, el logotipo, el software, el diseño y el contenido que producimos pertenecen a HIMMIH TRIP o a sus licenciantes. Le concedemos una licencia limitada, revocable y no exclusiva para usar el Servicio de acuerdo con estos Términos. No puede copiar, vender, modificar, realizar ingeniería inversa ni extraer de forma masiva el Servicio o su contenido.' },
      ],
    },
    {
      id: 'availability-liability',
      heading: 'Disponibilidad y limitación de responsabilidad',
      blocks: [
        { type: 'p', text: 'Nos esforzamos por mantener el Servicio seguro y disponible, pero se presta «tal cual», sin garantía de funcionamiento ininterrumpido o libre de errores. Podemos suspender el Servicio por mantenimiento o por razones de seguridad.' },
        { type: 'p', text: 'En la máxima medida que permita la ley aplicable, HIMMIH TRIP no responde de pérdidas indirectas, lucro cesante, pérdida de oportunidades o de datos, ni de los actos y omisiones de terceros (especialistas, organizaciones, vendedores, anunciantes u otros miembros). Nada en estos Términos excluye o limita una responsabilidad que la ley no permita excluir o limitar, ni los derechos imperativos que tiene como consumidor.' },
      ],
    },
    {
      id: 'suspension',
      heading: 'Suspensión y cierre',
      blocks: [
        { type: 'p', text: 'Puede dejar de usar HIMMIH TRIP en cualquier momento. Para pedir la desactivación de su cuenta, contacte con el soporte a través de [Ajustes](/settings) o de la dirección indicada al final de estos Términos.' },
        { type: 'p', text: 'Podemos suspender o cerrar su cuenta, o retirar contenido, si incumple estos Términos o la ley, si supone un riesgo para otras personas o para el Servicio, o si la ley lo exige. Cuando sea posible, avisamos antes y explicamos el motivo. Las secciones que, por su naturaleza, deban seguir aplicándose (como propiedad intelectual, limitación de responsabilidad y ley aplicable) se mantienen tras el cierre.' },
      ],
    },
    {
      id: 'governing-law',
      heading: 'Ley aplicable y resolución de conflictos',
      blocks: [
        { type: 'p', text: governingLawText('es') },
        { type: 'p', text: 'Antes de acudir a los tribunales o a otras vías, pídanos que intentemos resolver la cuestión mediante contacto directo. Si es consumidor, también puede acudir a los organismos de resolución de conflictos de consumo disponibles en su país.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contacto',
      blocks: [
        { type: 'contact', topic: 'legal' },
        { type: 'p', text: 'Para ayuda general y preguntas sobre su cuenta, escriba a [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

const sw: SitePage = {
  slug: 'terms',
  layout: 'legal',
  lang: 'sw',
  nav: 'Masharti ya Huduma',
  navDescription: 'Kanuni za kutumia HIMMIH TRIP.',
  kicker: 'Kisheria',
  title: 'Masharti ya Huduma',
  intro: 'Masharti haya yanaeleza kanuni za kutumia HIMMIH TRIP, jukwaa ambapo wahamiaji, wataalamu, mashirika na jumuiya hukutana. Kwa kufungua akaunti au kutumia huduma, unayakubali.',
  seo: {
    title: 'Masharti ya Huduma | HIMMIH TRIP',
    description: 'Masharti ya Huduma ya HIMMIH TRIP: jinsi ya kutumia jukwaa la uhamiaji, kanuni za jumuiya, huduma za wahusika wengine, malipo, AI na mipaka ya dhima.',
  },
  updated: TERMS_UPDATED,
  summary: {
    title: 'Kwa muhtasari',
    points: [
      'HIMMIH TRIP inawaunganisha watu na wataalamu, nafasi za kazi, makazi, elimu na jumuiya. Ni jukwaa la kuunganisha: haitoi ushauri wa kisheria wala haihakikishi viza, kazi au matokeo.',
      'Akaunti ni yako: maelezo ya kweli, vitambulisho vya kuingia vilivyolindwa na uwajibikaji kwa shughuli zake. Lazima uwe na umri wa angalau miaka 18.',
      'Waheshimu watu. Udanganyifu, utapeli, unyanyasaji, ubaguzi na maudhui haramu hayana nafasi hapa na husababisha kuondolewa kwa maudhui au akaunti.',
      'Wataalamu, mashirika na wauzaji ni huru. Bei na malipo ya mashauriano yanakubaliwa moja kwa moja na mtaalamu: HIMMIH TRIP haishughulikii malipo hayo.',
      'Panfilo.ai na tathmini ni taarifa za jumla zinazotolewa kwa AI. Daima thibitisha kwa vyanzo rasmi kabla ya kuamua.',
      'Unaweza kuacha kutumia HIMMIH TRIP wakati wowote upendapo na kuomba huduma kwa wateja kufunga akaunti yako.',
    ],
  },
  sections: [
    {
      id: 'service',
      heading: 'Sisi ni nani na tunachotoa',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP ("HIMMIH TRIP", "sisi") ni jukwaa la kidijitali, lililoanzishwa na David Cumbo, linalowasaidia watu kupanga na kuishi uhamisho kwenda nchi nyingine. Tunaendesha tovuti na programu za immitrip.com na bidhaa zinazohusiana na chapa ya HIMMIH TRIP.' },
        ...operatorBlocks('sw'),
        { type: 'p', text: 'Kwa pamoja, huduma hizi ("Huduma") zinajumuisha:' },
        {
          type: 'ul',
          items: [
            '**Jumuiya:** wasifu, machapisho, hadithi, video fupi, jumuiya na vikundi kwa nchi, ujumbe wa moja kwa moja na matukio.',
            '**Wataalamu na huduma:** saraka ya wataalamu huru (kama mawakili, washauri na wafasiri), huduma zao na kuweka nafasi ya mashauriano, ikiwemo vipindi vya video kwenye HIMMIH TRIP yenyewe.',
            '**Fursa:** nafasi za kazi zilizochapishwa na mashirika kwenye HIMMIH Talent, makazi, elimu na ufadhili wa masomo, na duka la HIMMIH BUY.',
            '**Upangaji kwa AI:** msaidizi Panfilo.ai, dashibodi ya Uhamishaji, tathmini ya uhamiaji na mwongozo wa mchakato hatua kwa hatua.',
            '**HIMMIH Business na HIMMIH Ads:** zana kwa mashirika na watangazaji.',
          ],
        },
        { type: 'p', text: 'Si kila kipengele kinapatikana katika kila nchi, akaunti au wakati. Tunaweza kuzindua, kubadilisha au kuondoa vipengele.' },
      ],
    },
    {
      id: 'acceptance',
      heading: 'Kukubali Masharti haya',
      blocks: [
        { type: 'p', text: 'Kwa kufungua akaunti, au kwa kufikia au kutumia Huduma, unathibitisha kwamba umesoma na kukubali Masharti haya, [Sera ya Faragha](/privacy) na [Sera ya Vidakuzi](/cookies). Ikiwa hukubaliani, usitumie Huduma.' },
        { type: 'p', text: 'Ukitumia HIMMIH TRIP kwa niaba ya shirika, unathibitisha kwamba una mamlaka ya kulifunga shirika hilo kwa Masharti haya.' },
        { type: 'p', text: 'Tunaweza kusasisha Masharti haya, kwa mfano ili kuakisi vipengele vipya au mahitaji ya kisheria. Mabadiliko yanapokuwa makubwa, tunatoa taarifa ya mapema ya kutosha, kwa mfano ndani ya programu au kwa barua pepe. Ukiendelea kutumia Huduma baada ya mabadiliko kuanza kutumika, unakubali Masharti mapya; ikiwa hukubaliani, lazima uache kuitumia.' },
      ],
    },
    {
      id: 'account',
      heading: 'Akaunti yako',
      blocks: [
        { type: 'p', text: 'Unahitaji akaunti ili kutumia vipengele vingi.' },
        {
          type: 'ul',
          items: [
            '**Umri.** Lazima uwe na umri wa angalau miaka 18 au, pale ambapo sheria ya nchi yako inaruhusu umri mdogo zaidi, uwe na ruhusa ya mwakilishi wako wa kisheria.',
            '**Taarifa za kweli.** Toa maelezo sahihi na uyaweke ya kisasa. Usijifanye kuwa mtu mwingine au shirika.',
            '**Usalama.** Weka nenosiri lako kuwa siri na uwashe uthibitishaji wa hatua mbili katika [Mipangilio](/settings). Unawajibika kwa shughuli za akaunti yako; tuambie mara moja ukishuku ufikiaji usioidhinishwa.',
            '**Ukaguzi.** Ili kulinda jumuiya, timu yetu inaweza kukuomba picha mpya ya wasifu au kuthibitisha mahali ulipo. Ombi likiwa linasubiri, baadhi ya vitendo vya kuchapisha vinaweza kuzuiwa hadi ulikamilishe.',
          ],
        },
      ],
    },
    {
      id: 'community-rules',
      heading: 'Kanuni za jumuiya',
      blocks: [
        { type: 'p', text: 'HIMMIH TRIP ipo kuwasaidia watu katika nyakati muhimu na mara nyingi nyeti. Kwa hiyo huwezi kutumia Huduma ili:' },
        {
          type: 'ul',
          items: [
            'kufanya udanganyifu, kuendesha utapeli au kudanganya, ikiwemo kuomba pesa kwa ajili ya viza, kazi au makazi yasiyokuwepo, au kujifanya kuwa mamlaka, wakili au shirika;',
            'kumnyanyasa, kumtishia, kumdhalilisha au kumbagua mtu yeyote kwa sababu ya asili, uraia, kabila, dini, jinsia, mwelekeo wa kimapenzi, ulemavu au hali ya uhamiaji;',
            'kuchapisha maudhui haramu, ya vurugu, ya ngono ya wazi, ya kukashifu au yanayokiuka haki za wengine, ikiwemo hakimiliki;',
            'kushiriki data binafsi ya watu wengine, kama nyaraka za utambulisho au maelezo ya mawasiliano, bila ruhusa;',
            'kutuma barua taka, matangazo yasiyoidhinishwa au ujumbe kwa wingi;',
            'kukusanya data kutoka kwenye Huduma kwa njia ya kiotomatiki, kukwepa usalama au vikomo vya matumizi, au kujaribu kufikia akaunti, mifumo au data isiyo yako;',
            'kuingiza msimbo hasidi au kudhuru utendaji wa Huduma.',
          ],
        },
        { type: 'note', tone: 'warning', title: 'Jihadhari na utapeli', text: 'HIMMIH TRIP haikuombi kamwe nenosiri lako wala misimbo ya uthibitishaji, na hakuna mtaalamu wala shirika linalovihitaji. Kuwa mwangalifu na maombi ya malipo ya haraka au yanayotofautiana na mliyokubaliana. Kitu kikionekana cha kutiliwa shaka, usilipe, ripoti maudhui au wasifu na wasiliana nasi.' },
        { type: 'p', text: 'Unaweza kuripoti maudhui na kuzuia akaunti kwa kutumia chaguo zinazopatikana ndani ya programu.' },
      ],
    },
    {
      id: 'your-content',
      heading: 'Maudhui yako',
      blocks: [
        { type: 'p', text: 'Unabaki kuwa mmiliki wa maudhui unayoyachapisha (maandishi, picha, video, ujumbe, wasifu). Ili tuweze kutoa Huduma, unatupa leseni isiyo ya kipekee, isiyo na mrabaha na ya duniani kote ya kuhifadhi kwenye seva, kuhifadhi, kunakili, kurekebisha kiufundi (kwa mfano, kubana picha na video) na kuonyesha maudhui hayo katika Huduma, kulingana na mipangilio ya mwonekano unayoichagua.' },
        { type: 'p', text: 'Leseni hii inaisha unapofuta maudhui au akaunti, isipokuwa pale ambapo maudhui tayari yameshirikiwa na watu wengine au lazima tuyahifadhi kwa sababu za kisheria au za usalama.' },
        { type: 'p', text: 'Unawajibika kwa unachokichapisha. Unahakikisha kwamba una haki zinazohitajika na kwamba maudhui yanatii sheria na Masharti haya.' },
        { type: 'p', text: 'Tunaweza kukagua maudhui, kwa mkono na kwa zana za kiotomatiki, ili kugundua matumizi mabaya, na kuondoa au kuwekea vikwazo maudhui au akaunti zinazokiuka Masharti haya au sheria. Kila inapowezekana na kuwa salama, tunamjulisha mtu anayehusika.' },
        { type: 'p', text: 'Ikiwa unaamini kwamba maudhui yanakiuka hakimiliki yako au haki nyingine, tutumie maelezo kwa [legal@immigration7.com](mailto:legal@immigration7.com) nasi tutakagua ombi.' },
      ],
    },
    {
      id: 'third-parties',
      heading: 'Wataalamu, mashirika na wahusika wengine',
      blocks: [
        { type: 'p', text: 'Kwenye HIMMIH TRIP unawapata wataalamu, mashirika, watangazaji na wanachama wengine walio huru kutoka kwa HIMMIH TRIP. Kila mmoja anawajibika kwa huduma, taarifa, matangazo na ofa zake.' },
        {
          type: 'ul',
          items: [
            '**HIMMIH TRIP si mhusika** wa mkataba kati yako na mtaalamu, mwajiri, muuzaji au mtangazaji wa makazi, na haiwajibiki kwa wanachokifanya au wasichokifanya, kwa kiwango ambacho sheria inaruhusu.',
            '**Mashauriano.** Unapoweka nafasi ya mashauriano, bei na njia ya kulipa vinakubaliwa moja kwa moja na mtaalamu. HIMMIH TRIP haishughulikii malipo ya mashauriano. Kwa vipindi vya video, HIMMIH TRIP inatoa chumba cha simu.',
            '**Beji ya uthibitishaji.** Beji inamaanisha kwamba timu yetu ilikagua maelezo ambayo ukurasa au shirika liliwasilisha (kwa mfano, kitambulisho cha kisheria, namba ya usajili wa kitaaluma, tovuti na mahali, chini ya kanuni zinazotumika). Si dhamana ya ubora wala ya matokeo, wala kwamba mtaalamu ana leseni ya kufanya kazi katika kila nchi: daima thibitisha sifa.',
            '**Nafasi za kazi, makazi na bidhaa** zinachapishwa na mashirika na wanachama. Kagua taarifa kabla ya kuomba, kusaini au kulipa.',
            '**Modo Panfilo.ai.** Modo Panfilo.ai inapatikana tu kwa wataalamu wenye ukurasa uliothibitishwa na inawashwa kwa chaguo-msingi. Kwayo, Panfilo.ai itaweza kumuuliza mtaalamu, kwa niaba ya mwanachama, bei na muda wa mashauriano kwa kesi zinazohitaji mtu. Mtaalamu anaweza kuizima, kuwekea kikomo maombi kwa wiki au kuisitisha wakati wowote katika dashibodi yake ya kitaaluma. Maombi yanaanza mara tu kipengele kitakapopatikana, na wataalamu watajulishwa.',
          ],
        },
      ],
    },
    {
      id: 'information-ai',
      heading: 'Taarifa, Panfilo.ai na zana za kupanga',
      blocks: [
        { type: 'note', tone: 'info', title: 'Si ushauri wa kitaaluma', text: 'HIMMIH TRIP haitoi ushauri wa kisheria, wa kodi wala wa uhamiaji. Maudhui ya taarifa, tathmini na majibu ya Panfilo.ai ni **taarifa za jumla** na yanaweza kuwa na makosa au kupitwa na wakati.' },
        { type: 'p', text: 'Kanuni za uhamiaji hubadilika na hutegemea kesi yako. Daima tumia vyanzo rasmi vilivyoonyeshwa (kama tovuti za mamlaka za kila nchi) na, ukihitaji ushauri, zungumza na mtaalamu mwenye sifa. Hatuhakikishi matokeo, tarehe za mwisho, gharama wala maamuzi ya mamlaka yoyote.' },
        { type: 'p', text: 'Panfilo.ai na vipengele vingine vya AI vinatoa majibu kiotomatiki. Unapovitumia, ujumbe wako na muktadha unaohitajika vinachakatwa na watoa huduma wa AI, kama ilivyoelezwa katika [Sera ya Faragha](/privacy). Usishiriki taarifa ambazo hutaki zichakatwe kwa njia hiyo. Mabadiliko ambayo msaidizi anayapendekeza kwenye mpango wako yanatekelezwa tu baada ya wewe kuyathibitisha. Baadhi ya vipengele vya AI vina vikomo vya matumizi au vinatumia krediti.' },
      ],
    },
    {
      id: 'jobs-housing-shop',
      heading: 'Nafasi za kazi, makazi, elimu na duka',
      blocks: [
        {
          type: 'ul',
          items: [
            '**HIMMIH Talent.** Inaonyesha tu nafasi za kazi zilizochapishwa na mashirika kwenye jukwaa. Kuomba ni mawasiliano kati yako na shirika; HIMMIH TRIP haihakikishi jibu, kuajiriwa wala masharti ya kazi.',
            '**Makazi.** Matangazo yanatoka kwa wamiliki na mawakala. Usilipe amana wala kodi ya nyumba bila kuthibitisha nani anatangaza na kukagua nyumba.',
            '**HIMMIH BUY.** Bidhaa zinauzwa na mashirika yaliyotajwa kwenye tangazo. Bei, usafirishaji na masharti ya kila agizo ni yale yaliyoonyeshwa wakati wa kununua.',
            '**Elimu na ufadhili wa masomo.** Saraka na ufadhili ni kwa ajili ya taarifa. Mahitaji, gharama na tarehe za mwisho za taasisi zinaweza kubadilika: thibitisha kwenye tovuti rasmi ya kila taasisi.',
          ],
        },
      ],
    },
    {
      id: 'payments',
      heading: 'Malipo, krediti za AI na usajili wa kulipia',
      blocks: [
        { type: 'p', text: 'Baadhi ya vipengele vinaweza kuwa vya kulipia, kama krediti za AI au mipango. Kabla hujathibitisha, tunaonyesha bei, sarafu na kinachojumuishwa. Hicho ndicho kiasi cha muamala, na risiti ya kadi ni ile ukurasa wa malipo hutuma. Unaweza kulipa kwa kadi au kwa uhamisho wa benki. Kadi inashughulikiwa na HandyPay, inayotumia Stripe; HIMMIH TRIP haipokei wala haihifadhi maelezo kamili ya kadi yako. Uhamisho wa benki unathibitishwa na timu kwa mkono.' },
        { type: 'p', text: 'Krediti na mipango vinatumika kwa akaunti yako, haviwezi kuhamishwa na haviwezi kubadilishwa kuwa pesa, isipokuwa pale sheria inapotaka vinginevyo. Tunaweza kubadilisha bei na vikomo kwa siku zijazo, tukikujulisha kabla mabadiliko hayajakuathiri.' },
        { type: 'p', text: 'Haki ulizonazo kama mlaji, ikiwemo haki yoyote ya kujitoa au ya kurejeshewa pesa ambayo sheria ya nchi yako inatoa, zinabaki na zinashinda masharti haya. Ili kughairi upyaishaji, kuomba kurejeshewa pesa, au ukiona malipo usiyoyatambua, wasiliana na huduma kwa wateja. Tunashughulikia ombi hilo na mtoa huduma wa malipo. Lisipotatuliwa, unaweza kwenda kwa mamlaka ya mlaji katika nchi yako.' },
        { type: 'p', text: 'Mashauriano na wataalamu hayalipwi kupitia HIMMIH TRIP (tazama "Wataalamu, mashirika na wahusika wengine").' },
      ],
    },
    {
      id: 'business-ads',
      heading: 'HIMMIH Business na HIMMIH Ads',
      blocks: [
        { type: 'p', text: 'Ukiunda shirika kwenye HIMMIH Business, unathibitisha kwamba una mamlaka ya kufanya hivyo na kwamba maelezo ya shirika ni ya kweli. Tunaweza kuomba nyaraka ili kulithibitisha, na kukataa, kusimamisha au kuondoa uthibitishaji. Maelezo ya kodi unayotoa yanahifadhiwa kando, kwa ufikiaji uliowekewa mipaka.' },
        { type: 'p', text: 'Ukitangaza kwenye HIMMIH Ads, matangazo yako lazima yatii sera za matangazo, zinazojumuisha kanuni kali zaidi kwa sekta nyeti (kama uhamiaji, elimu, bima, huduma za kifedha na makazi). Tunakagua matangazo na tunaweza kuyakataa au kuyaondoa. Hatulengi kwa makundi nyeti, na watu tunaowajua kuwa chini ya miaka 18 wanaona matangazo ya kimuktadha pekee.' },
        { type: 'p', text: 'Amana za HIMMIH Ads zinalipwa kwa kadi kupitia HandyPay, inayotumia Stripe, kwa masharti yanayoonyeshwa kabla ya malipo. HIMMIH TRIP haipokei wala haihifadhi maelezo kamili ya kadi.' },
      ],
    },
    {
      id: 'intellectual-property',
      heading: 'Haki miliki za HIMMIH TRIP',
      blocks: [
        { type: 'p', text: 'Jina la HIMMIH TRIP, nembo, programu, muundo na maudhui tunayoyatengeneza ni mali ya HIMMIH TRIP au watoa leseni wake. Tunakupa leseni yenye mipaka, inayoweza kubatilishwa na isiyo ya kipekee ya kutumia Huduma kwa mujibu wa Masharti haya. Huwezi kunakili, kuuza, kurekebisha, kuchambua kinyume au kutoa kwa wingi Huduma au maudhui yake.' },
      ],
    },
    {
      id: 'availability-liability',
      heading: 'Upatikanaji na mipaka ya dhima',
      blocks: [
        { type: 'p', text: 'Tunafanya kazi kuweka Huduma ikiwa salama na inapatikana, lakini inatolewa "kama ilivyo", bila dhamana kwamba itafanya kazi bila kukatizwa au bila makosa. Tunaweza kusimamisha Huduma kwa ajili ya matengenezo au kwa sababu za usalama.' },
        { type: 'p', text: 'Kwa kiwango cha juu kabisa kinachoruhusiwa na sheria inayotumika, HIMMIH TRIP haiwajibiki kwa hasara zisizo za moja kwa moja, faida zilizopotea, fursa au data zilizopotea, wala kwa vitendo na kutotenda kwa wahusika wengine (wataalamu, mashirika, wauzaji, watangazaji au wanachama wengine). Hakuna chochote katika Masharti haya kinachoondoa au kuweka mipaka kwa dhima ambayo sheria hairuhusu iondolewe au iwekewe mipaka, wala haki za lazima ulizonazo kama mlaji.' },
      ],
    },
    {
      id: 'suspension',
      heading: 'Kusimamishwa na kusitishwa',
      blocks: [
        { type: 'p', text: 'Unaweza kuacha kutumia HIMMIH TRIP wakati wowote. Ili kuomba akaunti yako izimwe, wasiliana na huduma kwa wateja kupitia [Mipangilio](/settings) au anwani iliyotolewa mwishoni mwa Masharti haya.' },
        { type: 'p', text: 'Tunaweza kusimamisha au kufunga akaunti yako, au kuondoa maudhui, ukikiuka Masharti haya au sheria, ukiwa hatari kwa watu wengine au kwa Huduma, au sheria ikitaka hivyo. Pale inapowezekana, tunakuonya kwanza na kueleza sababu. Sehemu ambazo kwa asili yake zinapaswa kuendelea kutumika (kama haki miliki, mipaka ya dhima na sheria inayoongoza) zinabaki baada ya kusitishwa.' },
      ],
    },
    {
      id: 'governing-law',
      heading: 'Sheria inayoongoza na migogoro',
      blocks: [
        { type: 'p', text: governingLawText('sw') },
        { type: 'p', text: 'Kabla ya kwenda mahakamani au kwa njia nyingine, tafadhali tuombe tujaribu kutatua suala hilo kwa mawasiliano ya moja kwa moja. Ikiwa wewe ni mlaji, unaweza pia kwenda kwa vyombo vya kutatua migogoro ya walaji vinavyopatikana katika nchi yako.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Mawasiliano',
      blocks: [
        { type: 'contact', topic: 'legal' },
        { type: 'p', text: 'Kwa msaada wa jumla na maswali kuhusu akaunti yako, andika kwa [support@immigration7.com](mailto:support@immigration7.com).' },
      ],
    },
  ],
};

export const TERMS: Record<Lang, SitePage> = { pt, en, fr, es, sw };
