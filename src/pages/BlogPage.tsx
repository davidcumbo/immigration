import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { 
  BookOpen, 
  User, 
  Calendar, 
  Clock, 
  ArrowLeft, 
  ChevronRight, 
  Share2, 
  Bookmark, 
  Check, 
  TrendingUp, 
  FileText,
  Search,
  CheckCircle2,
  Sparkles,
  Newspaper,
  Rss,
  AlertTriangle
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

// High-quality default blog posts for SEO and professional styling
export const DEFAULT_BLOG_POSTS = [
  {
    id: 'guide-visto-d7-portugal',
    title: 'Guia Definitivo do Visto D7 para Portugal em 2026',
    slug: 'guia-definitivo-visto-d7-portugal-2026',
    summary: 'Como comprovar rendimentos passivos, organizar os requisitos de alojamento e obter a residência portuguesa passo a passo com total segurança jurídica.',
    cover_image: 'https://images.unsplash.com/photo-1580872851458-406a4bc6aa64?q=80&w=1200',
    category: 'Vistos',
    author_name: 'Equipe IMMIGRATION7',
    read_time: 7,
    created_at: '2026-06-20T10:00:00Z',
    content: `
# Guia Definitivo do Visto D7 para Portugal em 2026

Portugal continua a ser um dos destinos mais desejados por imigrantes de todo o mundo, graças à sua segurança, clima, infraestrutura de saúde e acolhimento cultural. Dentre os diversos caminhos legais para residir no país, o **Visto D7** destaca-se como uma das opções mais atraentes para aposentados, pensionistas e pessoas que vivem de rendimentos passivos.

Neste artigo, detalhamos tudo o que você precisa saber para preparar sua candidatura com segurança, evitando os erros mais comuns que levam ao indeferimento.

---

## O que é o Visto D7?

O Visto D7 é um visto de residência destinado a cidadãos estrangeiros (não pertencentes à UE/EEE/Suíça) que pretendam residir em Portugal e disponham de rendimentos próprios e estáveis, provenientes de pensões, aposentadorias, propriedade intelectual, investimentos financeiros ou bens imobiliários.

Ao contrário do visto de Nômade Digital (D8), o D7 foca essencialmente em **rendimentos passivos**, embora a legislação tenha se tornado flexível sobre a origem mista de fundos sob certas condições específicas.

---

## Requisitos de Rendimentos para 2026

O valor mínimo exigido baseia-se no Salário Mínimo Nacional (SMN) português. Para o ano de 2026, com o reajuste salarial oficial, os valores de referência mensais para a subsistência são:

1. **Requerente Principal:** 100% do SMN português (aproximadamente €870 mensais).
2. **Segundo Adulto (Cônjuge/Pais):** 50% do SMN (aproximadamente €435 mensais).
3. **Crianças/Dependentes Menores:** 30% do SMN (aproximadamente €261 mensais).

> **Dica de Ouro:** Apresentar apenas o mínimo estrito pode fragilizar seu processo. Conselhos jurídicos recomendam demonstrar uma margem de segurança de pelo menos 20% acima dos valores mínimos exigidos e manter esses fundos depositados em uma conta bancária em Portugal.

---

## Passo a Passo para a Candidatura

### 1. Obtenção do NIF (Número de Identificação Fiscal)
O NIF é o CPF português, indispensável para qualquer transação financeira no país. Pode ser obtido remotamente através de um representante fiscal em Portugal.

### 2. Abertura de Conta Bancária Portuguesa
É altamente recomendado abrir uma conta bancária em Portugal e transferir o equivalente a pelo menos 12 meses de rendimentos para demonstrar seu compromisso de fixar residência.

### 3. Comprovativo de Alojamento
Você precisará demonstrar onde irá residir em Portugal. As opções válidas incluem:
- Contrato de arrendamento registrado nas Finanças (mínimo de 12 meses).
- Escritura de compra de imóvel residencial.
- Termo de responsabilidade assinado por um cidadão português ou residente legal, acompanhado do comprovativo de propriedade do imóvel.

### 4. Agendamento e Submissão no Consulado
Com toda a documentação reunida, o processo deve ser iniciado no consulado português de sua jurisdição atual no país de origem. O prazo médio de análise varia de 60 a 90 dias.

---

## Vantagens de Residir em Portugal

- **Livre Circulação no Espaço Schengen:** Viaje sem necessidade de vistos adicionais por até 26 países europeus.
- **Reagrupamento Familiar:** Traga seus dependentes diretos através do mesmo estatuto legal.
- **Acesso aos Serviços Públicos:** Beneficie-se do Sistema de Saúde de excelência e do renomado sistema educacional de Portugal.
- **Cidadania Europeia:** Após 5 anos de residência legal e demonstração de conhecimento básico da língua portuguesa, você poderá solicitar a nacionalidade portuguesa.

A IMMIGRATION7 oferece assessoria completa com especialistas credenciados para garantir que seu dossiê cumpra todas as exigências legais vigentes. Conecte-se com um especialista no nosso menu de recursos para dar o primeiro passo rumo à sua nova vida europeia!
    `
  },
  {
    id: 'canada-trabalho-alta-demanda',
    title: 'Mercado de Trabalho no Canadá: Áreas em Alta',
    slug: 'mercado-de-trabalho-canada-areas-alta-demanda-2026',
    summary: 'Quais são as províncias e as ocupações profissionais com maior demanda de talentos internacionais e como se posicionar competitivamente para conseguir um patrocínio.',
    cover_image: 'https://images.unsplash.com/photo-1517090504586-fde19ea6066f?q=80&w=1200',
    category: 'Trabalho',
    author_name: 'Equipe IMMIGRATION7',
    read_time: 5,
    created_at: '2026-06-18T14:30:00Z',
    content: `
# Mercado de Trabalho no Canadá: Áreas em Alta

O Canadá continua a ser um dos países mais receptivos a talentos globais. Com sua população envelhecendo e a economia em constante expansão tecnológica e industrial, o governo canadense mantém metas imigratórias agressivas por meio de programas focados em capital humano qualificado.

Se você planeja imigrar para o Canadá em 2026, focar nas indústrias que enfrentam escassez severa de mão de obra é a melhor estratégia para acelerar sua jornada.

---

## Setores Prioritários em 2026

### 1. Saúde e Cuidados de Longo Prazo
O setor de saúde é a prioridade absoluta em quase todas as províncias canadenses. Profissionais de enfermagem, médicos gerais, fisioterapeutas e assistentes de cuidados continuados são disputados ativamente.
- **Províncias mais ativas:** Ontário, Colúmbia Britânica, Nova Escócia.

### 2. Tecnologia e Desenvolvimento de Software
A transformação digital acelerada mantém a demanda aquecida para engenheiros de software, arquitetos de nuvem, cientistas de dados e especialistas em segurança cibernética.
- **Destaque:** O programa *Global Talent Stream* oferece processamento acelerado de vistos de trabalho em até duas semanas para cargos de alta tecnologia.

### 3. Engenharias e Construção Civil
O plano de infraestrutura habitacional do Canadá exige milhares de gerentes de projeto, engenheiros civis, eletricistas e carpinteiros industriais para dar vazão aos projetos habitacionais urbanos.

---

## Como Funciona o Express Entry por Categorias?

O principal sistema de imigração do Canadá agora utiliza **Sorteios Baseados em Categorias (Category-Based Selection)**. Em vez de convocar apenas as maiores pontuações gerais do ranking, o governo direciona convites para candidatos com experiência de trabalho recente em setores-chave:

- Proficiência em Língua Francesa (prioridade máxima federal).
- Profissões da Área da Saúde.
- Profissões STEM (Ciência, Tecnologia, Engenharia e Matemática).
- Profissões da Construção e Ofícios Tradicionais.
- Transporte e Agronegócio.

---

## Dicas para Construir um Perfil Competitivo

1. **Valide suas credenciais educacionais (ECA):** Utilize agências regulamentadas como o WES para comprovar a equivalência do seu diploma acadêmico com o padrão canadense.
2. **Maximize sua proficiência linguística:** Faça exames oficiais de proficiência (IELTS ou CELPIP para inglês; TEF ou TCF para francês). O bônus de pontos para perfis bilíngues pode ser o divisor de águas na sua aprovação.
3. **Adapte seu currículo ao padrão canadense:** Elimine fotos, informações pessoais excessivas e foque em conquistas quantificáveis descritas em ordem cronológica inversa.

Pesquise especialistas credenciados pela IMMIGRATION7 na nossa plataforma de Especialistas para receber uma análise individual do seu perfil e planejar seu processo canadense com precisão.
    `
  },
  {
    id: 'saude-franca-imigrantes',
    title: 'Como funciona o Sistema de Saúde na França para Imigrantes',
    slug: 'como-funciona-sistema-saude-franca-imigrantes',
    summary: 'Entenda o funcionamento do "Sécurité Sociale", o número de "Sécu" e a importância do seguro de saúde complementar (mutuelle) para você e sua família.',
    cover_image: 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=1200',
    category: 'Vida Fora',
    author_name: 'Equipe IMMIGRATION7',
    read_time: 6,
    created_at: '2026-06-15T09:15:00Z',
    content: `
# Como funciona o Sistema de Saúde na França para Imigrantes

O sistema de saúde francês é reconhecido mundialmente pela sua universalidade, qualidade e acessibilidade. Para quem está de mudança para a França, compreender como se registrar e navegar pelo sistema de saúde (conhecido popularmente como *Sécu*) é um dos passos fundamentais para garantir tranquilidade e bem-estar no novo país.

---

## O Conceito de Proteção Universal (PUMa)

Na França, o acesso à saúde é um direito garantido por lei através da **PUMA (Protection Universelle Maladie)**. Sob este sistema, qualquer pessoa que resida na França de forma estável e regular (há mais de 3 meses consecutivas no ano) tem o direito de ter suas despesas de saúde cobertas pelo Estado.

Isso significa que, mesmo que você não esteja trabalhando imediatamente, se possuir residência legal e contínua, poderá usufruir do sistema público de saúde.

---

## O Papel do Número da Segurança Social e a "Carte Vitale"

Após a aprovação do seu cadastro de saúde, você receberá um Número de Segurança Social definitivo e a cobiçada **Carte Vitale** (um cartão verde e amarelo com chip).

- **O que ela faz?** O cartão é apresentado em farmácias, consultas médicas e hospitais. Ele elimina a necessidade de preencher formulários de reembolso físicos (*feuilles de soins*), transmitindo as despesas diretamente à seguradora estatal (*Assurance Maladie*).
- **Como obter?** Submeta seu dossiê na *CPAM (Caisse Primaire d'Assurance Maladie)* com comprovativos de identidade, visto ou título de residência válido, certidão de nascimento traduzida e comprovativo de domicílio estável.

---

## Cobertura Pública vs. Cobertura Privada (Mutuelle)

O sistema público cobre uma parte significativa das despesas médicas, mas não a totalidade. Em termos gerais, a segurança social reembolsa:
- Cerca de 70% do valor de consultas médicas básicas.
- Entre 15% e 100% dos medicamentos prescritos.
- Até 80% das despesas de hospitalização pública.

Para cobrir a parcela restante (conhecida como *ticket modérateur*), a maioria das pessoas contrata uma **Mutuelle** (seguro complementar privado). Se você trabalhar sob o regime CLT na França, seu empregador é obrigado por lei a fornecer e custear pelo menos 50% de uma mutuelle corporativa de qualidade.

---

## Consultando um Médico: O "Médecin Traitant"

Para garantir o reembolso máximo das despesas, você deve escolher e registrar formalmente um médico de família, conhecido como **Médecin Traitant**. Ele será o seu ponto de contato principal para consultas preventivas e o responsável por encaminhá-lo a especialistas médicos quando necessário.

Conectar-se com a comunidade local na nossa aba de Comunidade pode ajudá-lo a encontrar indicações de profissionais de saúde que dominam sua língua de origem para maior conforto no atendimento inicial.
    `
  },
  {
    id: 'golden-visa-espanha-novidades',
    title: 'Golden Visa Espanha: Mudanças Recentes e Nômades Digitais',
    slug: 'golden-visa-espanha-mudancas-novidades-2026',
    summary: 'A reestruturação dos vistos de residência espanhóis, o foco no visto para Nômades Digitais e as melhores opções alternativas para quem deseja viver no país.',
    cover_image: 'https://images.unsplash.com/photo-1539650116574-8efeb43e2750?q=80&w=1200',
    category: 'Cidadania',
    author_name: 'Equipe IMMIGRATION7',
    read_time: 6,
    created_at: '2026-06-12T16:00:00Z',
    content: `
# Golden Visa Espanha: Mudanças Recentes e Nômades Digitais

A Espanha atrai anualmente milhares de investidores e profissionais independentes seduzidos pela riqueza cultural, gastronomia de classe mundial e qualidade de vida mediterrânea. Recentemente, as políticas de vistos de residência espanhóis passaram por profundas reformulações, impulsionando novos caminhos de entrada focados em talento profissional e inovação em detrimento da especulação imobiliária clássica.

Neste artigo, explicamos as alterações mais relevantes e o funcionamento do dinâmico **Visto para Nômades Digitais**.

---

## O Fim do Golden Visa Imobiliário Tradicional

Com o objetivo de combater a inflação dos preços de moradias nas grandes capitais como Madrid, Barcelona e Valência, o governo espanhol aprovou a eliminação progressiva da modalidade de investimento imobiliário residencial de €500.000 como passaporte para a residência permanente.

Embora outras vias de investimento corporativo de grande porte continuem abertas, o foco do país mudou de forma definitiva para atrair capital humano produtivo e trabalhadores altamente qualificados.

---

## A Ascensão do Visto para Nômades Digitais

Integrado na inovadora *Lei de Startups*, o Visto para Nômades Digitais tornou-se a opção número um para profissionais que trabalham remotamente.

### Principais Requisitos em 2026:
1. **Trabalho Remoto Comprovado:** Demonstrar vínculo empregatício com empresa fora da Espanha há pelo menos 3 meses, ou faturamento como freelancer com múltiplos clientes internacionais.
2. **Qualificação Profissional:** Possuir diploma universitário reconhecido na área de atuação ou pelo menos 3 anos de experiência prática comprovada.
3. **Limite de Renda Mínima:** Comprovar rendimentos equivalentes a pelo menos 200% do Salário Mínimo Interprofissional (SMI) espanhol (aproximadamente €2.640 mensais para o requerente individual).

---

## Regime Fiscal Especial (Lei Beckham)

Uma das maiores vantagens financeiras do Visto de Nômade Digital é a elegibilidade para requerer o regime tributário especial conhecido historicamente como *Lei Beckham*.

Sob esse regime, novos residentes fiscais que exerçam atividades qualificadas pagam uma alíquota fixa de imposto de renda de apenas **24% sobre rendimentos do trabalho até €600.000**, em vez das taxas progressivas padrão que podem chegar a quase 50% em algumas comunidades autônomas da Espanha.

---

## Caminho para a Nacionalidade

A Espanha é um dos países mais rápidos para a obtenção da nacionalidade europeia para cidadãos de países ibero-americanos (incluindo o Brasil), exigindo **apenas 2 anos de residência legal e contínua** para que estes possam protocolar a solicitação de cidadania definitiva.

Se você está planejando sua transição internacional para a Espanha, conte com os especialistas em mobilidade da IMMIGRATION7 para analisar seu modelo tributário e documentação. Agende uma consultoria profissional hoje mesmo através do nosso diretório!
`
  }
];

// High-quality default news posts for the live news section
export const DEFAULT_NEWS_POSTS = [
  {
    id: 'news-etias-europa-2026',
    title: 'União Europeia confirma início oficial do ETIAS para Novembro de 2026',
    slug: 'etias-europa-novembro-2026',
    summary: 'A partir de novembro de 2026, cidadãos de países isentos de visto (como o Brasil) precisarão obter uma autorização prévia de viagem online para entrar no Espaço Schengen.',
    cover_image: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?q=80&w=1200',
    category: 'Viagens',
    author_name: 'Redação IMMIGRATION7',
    read_time: 4,
    created_at: '2026-06-28T09:00:00Z',
    urgency: 'alta',
    content: '# ETIAS confirmado para Novembro de 2026\n\nO Conselho da União Europeia e a Comissão Europeia confirmaram o cronograma final de implementação do ETIAS (Sistema Europeu de Informação e Autorização de Viagem).\n\n## O que muda?\n\nA partir de novembro de 2026, todos os cidadãos brasileiros e de outros países que atualmente viajam sem visto precisarão dessa autorização digital antes de embarcar. O processo será feito pela internet e a taxa será de 7 euros.'
  },
  {
    id: 'news-aima-reagrupamento-portugal',
    title: 'AIMA prioriza mutirão de Reagrupamento Familiar em Portugal',
    slug: 'aima-prioriza-reagrupamento-familiar-portugal',
    summary: 'Nova resolução da Agência para a Integração, Migrações e Asilo (AIMA) cria fluxo urgente para agendamentos de cônjuges e filhos menores de residentes legais.',
    cover_image: 'https://images.unsplash.com/photo-1580872851458-406a4bc6aa64?q=80&w=1200',
    category: 'Imigração',
    author_name: 'Redação IMMIGRATION7',
    read_time: 3,
    created_at: '2026-06-27T14:30:00Z',
    urgency: 'alta',
    content: '# Mutirão de Reagrupamento Familiar em Portugal\n\nA Agência para a Integração, Migrações e Asilo (AIMA) anunciou um plano especial para acelerar processos de reagrupamento familiar pendentes.\n\n## Quem tem prioridade?\n\nFamílias com filhos menores de idade em idade escolar obrigatória e cônjuges de residentes legais que esperam há mais de 12 meses serão atendidos de forma preferencial nos novos postos de atendimento.'
  },
  {
    id: 'news-passagens-aereas-viagem-queda',
    title: 'Companhias aéreas Low-Cost anunciam novas rotas transatlânticas para 2026',
    slug: 'low-cost-rotas-transatlanticas-2026',
    summary: 'Novas operadoras recebem aprovação regulatória para oferecer voos de baixo custo ligando a América Latina à Europa com tarifas até 40% reduzidas.',
    cover_image: 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?q=80&w=1200',
    category: 'Viagens',
    author_name: 'Redação IMMIGRATION7',
    read_time: 4,
    created_at: '2026-06-26T17:10:00Z',
    urgency: 'media',
    content: '# Novas Rotas Low-Cost Transatlânticas\n\nDuas grandes companhias aéreas de baixo custo receberam autorização para operar voos internacionais ligando a América do Sul a hubs na Europa por tarifas promocionais.\n\n## Principais destinos\n\nOs novos voos conectarão São Paulo e Rio de Janeiro a Lisboa, Porto e Madrid, com descontos significativos no valor básico da tarifa aérea.'
  },
  {
    id: 'news-canada-francofonos-2026',
    title: 'Canadá amplia incentivos e pontuação para imigrantes francófonos',
    slug: 'canada-amplia-incentivos-francofonos-2026',
    summary: 'O Ministério da Imigração do Canadá (IRCC) aumentou significativamente a meta de imigração fora de Quebec para candidatos com proficiência em francês.',
    cover_image: 'https://images.unsplash.com/photo-1517090504586-fde19ea6066f?q=80&w=1200',
    category: 'Imigração',
    author_name: 'Redação IMMIGRATION7',
    read_time: 5,
    created_at: '2026-06-25T11:20:00Z',
    urgency: 'normal',
    content: '# Canadá Incentiva Candidatos Francófonos\n\nO Ministério de Imigração do Canadá (IRCC) anunciou novas metas históricas para a recepção de imigrantes que possuem proficiência no idioma francês.\n\n## Vantagens do Francês\n\nCandidatos francófonos ganham pontos extras no sistema Express Entry, tornando o processo de conquista do visto permanente muito mais ágil fora da província de Quebec.'
  }
];

// Curated live updated News Ticker helper
function NewsTicker() {
  const [currentTickerIndex, setCurrentTickerIndex] = React.useState(0);
  const tickers = [
    "Aviso: Consulado de Portugal no Brasil abre novas vagas de agendamento para Visto de Estudo na próxima segunda-feira.",
    "AIMA em Portugal otimiza renovação automática de títulos de residência vencidos via novo portal digital.",
    "Alerta: Novas taxas consulares e requisitos de visto de turismo do Reino Unido entram em vigor nos próximos dias.",
    "Canadá acelera processos de Residência Permanente em sorteio do Express Entry para imigrantes bilíngues."
  ];

  React.useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTickerIndex((prev) => (prev + 1) % tickers.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div id="news-ticker-bar" className="bg-[#1a1a1b] border border-[#1d9bf0]/20 rounded-sm p-4 mb-8 flex items-center gap-3 text-xs shadow-xl">
      <span className="flex items-center gap-1.5 uppercase font-black tracking-widest text-[9px] bg-[#1d9bf0] text-black px-2.5 py-1.5 rounded-sm flex-shrink-0">
        <Rss size={12} className="animate-pulse text-white" /> PLANTÃO 24H
      </span>
      <span className="text-slate-300 font-semibold transition-all duration-500 animate-in fade-in slide-in-from-right-2">
        {tickers[currentTickerIndex]}
      </span>
    </div>
  );
}

export function BlogPage() {
  const { t } = useLanguage();
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [savedPosts, setSavedPosts] = useState<string[]>([]);
  const [copySuccess, setCopySuccess] = useState<boolean>(false);

  // Fetch blog posts from Supabase database, combining or fallback to DEFAULT_BLOG_POSTS
  const { data: dbPosts, isLoading } = useQuery({
    queryKey: ['blog-posts'],
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from('blog_posts')
          .select('*')
          .eq('is_published', true)
          .order('created_at', { ascending: false });
        
        if (error) {
          // Gracefully fail and log, React query fallback will catch
          console.warn('Database table blog_posts not found or query error, using high-quality defaults.', error);
          return [];
        }
        return data || [];
      } catch (err) {
        console.warn('Fallback triggered due to database exception:', err);
        return [];
      }
    }
  });

  const [activeSection, setActiveSection] = useState<'artigos' | 'noticias'>('artigos');
  const [newsCategory, setNewsCategory] = useState<string>('Todos');

  // Combine default high quality posts and database loaded posts
  const allPosts = React.useMemo(() => {
    const fetched = dbPosts || [];
    // Filter out defaults if same slug is imported in database to avoid duplicate key issues
    const uniqueDefaults = DEFAULT_BLOG_POSTS.filter(
      defPost => !fetched.some(dbPost => dbPost.slug === defPost.slug)
    );
    const uniqueNewsDefaults = DEFAULT_NEWS_POSTS.filter(
      defNews => !fetched.some(dbPost => dbPost.slug === defNews.slug)
    );
    return [...fetched, ...uniqueDefaults, ...uniqueNewsDefaults];
  }, [dbPosts]);

  const allArticles = React.useMemo(() => {
    return allPosts.filter(post => !(post.id.startsWith('news-') || post.category === 'Notícias'));
  }, [allPosts]);

  const allNews = React.useMemo(() => {
    return allPosts.filter(post => post.id.startsWith('news-') || post.category === 'Notícias');
  }, [allPosts]);

  const categories = ['Todos', 'Vistos', 'Cidadania', 'Trabalho', 'Estudo', 'Vida Fora'];
  const newsCategories = ['Todos', 'Imigração', 'Viagens'];

  const filteredPosts = allArticles.filter(post => {
    const matchesCategory = selectedCategory === 'Todos' || post.category === selectedCategory;
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          post.summary?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          post.content?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const filteredNews = allNews.filter(post => {
    const matchesCategory = newsCategory === 'Todos' || post.category === newsCategory;
    const matchesSearch = post.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          post.summary?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          post.content?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const featuredPost = filteredPosts.length > 0 ? filteredPosts[0] : null;
  const remainingPosts = filteredPosts.length > 1 ? filteredPosts.slice(1) : filteredPosts;

  const featuredNews = filteredNews.length > 0 ? filteredNews[0] : null;
  const remainingNews = filteredNews.length > 1 ? filteredNews.slice(1) : filteredNews;

  const handleShare = (post: any) => {
    const url = `${window.location.origin}/blog?slug=${post.slug}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  const toggleSavePost = (id: string) => {
    if (savedPosts.includes(id)) {
      setSavedPosts(prev => prev.filter(pId => pId !== id));
    } else {
      setSavedPosts(prev => [...prev, id]);
    }
  };

  const activeReadingPost = allPosts.find(p => p.id === selectedPostId);

  // Parse markdown-like content to simple HTML paragraphs
  const renderFormattedContent = (content: string) => {
    if (!content) return null;
    return content.split('\n\n').map((paragraph, index) => {
      const trimmed = paragraph.trim();
      if (trimmed.startsWith('# ')) {
        return <h1 id={`h1-${index}`} key={index} className="text-3xl font-black text-white mt-8 mb-4 tracking-tight uppercase italic border-l-4 border-[#1d9bf0] pl-3">{trimmed.replace('# ', '')}</h1>;
      }
      if (trimmed.startsWith('## ')) {
        return <h2 id={`h2-${index}`} key={index} className="text-xl font-bold text-white mt-6 mb-3 tracking-tight">{trimmed.replace('## ', '')}</h2>;
      }
      if (trimmed.startsWith('### ')) {
        return <h3 id={`h3-${index}`} key={index} className="text-lg font-bold text-[#1d9bf0] mt-5 mb-2">{trimmed.replace('### ', '')}</h3>;
      }
      if (trimmed.startsWith('> ')) {
        return (
          <blockquote id={`quote-${index}`} key={index} className="border-l-4 border-[#1d9bf0] bg-[#272729] p-4 rounded-r-md text-sm text-[#d7dadc] italic my-4">
            {trimmed.replace('> ', '')}
          </blockquote>
        );
      }
      if (trimmed.startsWith('- ')) {
        return (
          <ul id={`ul-${index}`} key={index} className="list-disc pl-5 space-y-1 my-3 text-slate-300">
            {trimmed.split('\n').map((li, i) => (
              <li key={i} className="text-sm md:text-base leading-relaxed">{li.replace('- ', '')}</li>
            ))}
          </ul>
        );
      }
      // Check for numbered lists
      if (/^\d+\.\s/.test(trimmed)) {
        return (
          <ol id={`ol-${index}`} key={index} className="list-decimal pl-5 space-y-1.5 my-3 text-slate-300">
            {trimmed.split('\n').map((li, i) => (
              <li key={i} className="text-sm md:text-base leading-relaxed">{li.replace(/^\d+\.\s/, '')}</li>
            ))}
          </ol>
        );
      }
      return <p id={`p-${index}`} key={index} className="text-sm md:text-base text-slate-300 leading-relaxed mb-4">{trimmed}</p>;
    });
  };

  if (activeReadingPost) {
    return (
      <div id="blog-reader-view" className="max-w-4xl mx-auto px-4 py-8 animate-in fade-in duration-300 font-[Inter] mb-12">
        {/* Back Button */}
        <button 
          id="btn-back-to-blog"
          onClick={() => setSelectedPostId(null)}
          className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[#818384] hover:text-white mb-8 transition-colors"
        >
          <ArrowLeft size={16} /> Voltar ao Blog
        </button>

        {/* Cover Image */}
        <div id="blog-reader-cover" className="relative w-full h-[250px] md:h-[420px] rounded-sm overflow-hidden border border-[#343536] mb-8 bg-[#1a1a1b]">
          <img 
            src={activeReadingPost.cover_image} 
            alt={activeReadingPost.title} 
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6">
            <span className="inline-block px-2.5 py-1 bg-[#1d9bf0] text-black text-[10px] font-black uppercase tracking-widest rounded-sm mb-3">
              {activeReadingPost.category}
            </span>
            <h1 className="text-xl md:text-3xl font-black text-white leading-tight uppercase tracking-tight italic">
              {activeReadingPost.title}
            </h1>
          </div>
        </div>

        {/* Metadata section */}
        <div id="blog-reader-meta" className="flex flex-wrap items-center justify-between border-b border-[#343536] pb-5 mb-8 gap-4">
          <div className="flex items-center gap-6 text-[10px] font-black uppercase tracking-widest text-[#818384]">
            <span className="flex items-center gap-1.5"><User size={14} className="text-[#1d9bf0]" /> {activeReadingPost.author_name}</span>
            <span className="flex items-center gap-1.5"><Calendar size={14} /> {new Date(activeReadingPost.created_at).toLocaleDateString('pt-BR')}</span>
            <span className="flex items-center gap-1.5"><Clock size={14} /> {activeReadingPost.read_time} min leitura</span>
          </div>

          <div className="flex items-center gap-3">
            <button 
              id="btn-save-post"
              onClick={() => toggleSavePost(activeReadingPost.id)}
              className={cn(
                "p-2 rounded-sm border transition-colors",
                savedPosts.includes(activeReadingPost.id) 
                  ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/30" 
                  : "bg-[#1a1a1b] text-[#818384] border-[#343536] hover:text-white"
              )}
              title="Salvar artigo"
            >
              <Bookmark size={16} />
            </button>
            <button 
              id="btn-share-post"
              onClick={() => handleShare(activeReadingPost)}
              className="p-2 bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-white rounded-sm transition-colors flex items-center gap-2 text-[10px] font-black uppercase tracking-widest"
            >
              <Share2 size={16} />
              <span className="hidden md:inline">{copySuccess ? 'Copiado!' : 'Compartilhar'}</span>
            </button>
          </div>
        </div>

        {/* Article Body */}
        <div id="blog-reader-body" className="prose prose-invert max-w-none text-slate-300 border border-[#343536] bg-[#1a1a1b] rounded-sm p-6 md:p-10 shadow-xl shadow-black/40">
          {renderFormattedContent(activeReadingPost.content)}
        </div>

        {/* Call To Action Box */}
        <div id="blog-reader-cta" className="mt-10 bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
          <div className="space-y-1.5 text-center md:text-left">
            <h4 className="text-sm font-black text-white uppercase tracking-wider italic flex items-center justify-center md:justify-start gap-2">
              <Sparkles size={16} className="text-[#1d9bf0]" />
              Precisa de ajuda com seu processo?
            </h4>
            <p className="text-xs text-[#818384] max-w-md">Temos especialistas qualificados em nossa plataforma prontos para assessorar vistos, cidadanias e residência.</p>
          </div>
          <Link 
            id="link-blog-cta-specialists"
            to="/specialists"
            className="px-5 py-2.5 bg-[#1d9bf0] text-black rounded-sm text-xs font-black uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all text-center whitespace-nowrap"
          >
            Falar com Especialistas
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div id="blog-container" className="max-w-7xl mx-auto px-4 font-[Inter] mb-12">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
            <BookOpen size={32} className="text-[#1d9bf0]" />
          </div>
          <div>
            <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
              Blog da Emigração
            </h1>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
              Conselhos práticos, guias atualizados de vistos, novidades regulatórias e histórias inspiradoras de cidadãos que conquistaram uma vida melhor no exterior.
            </p>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-[#272729] p-3 rounded-sm border border-[#343536] max-w-2xl shadow-sm mb-12">
        <div className="relative group">
          <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-[#818384] group-focus-within:text-[#1d9bf0] transition-colors" size={20} />
          <input 
            id="blog-search-input"
            type="text"
            placeholder="Pesquisar guias, vistos ou países..."
            className="w-full pl-14 pr-6 py-5 bg-[#1a1a1b] border border-[#343536] rounded-sm text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0]/50 focus:border-[#1d9bf0]/50 transition-all placeholder:text-[#818384] font-medium shadow-inner uppercase text-[10px] tracking-widest font-black italic"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Navigation Tabs for Articles vs News */}
      <div id="blog-section-tabs" className="flex border-b border-[#343536] mb-8 overflow-x-auto scrollbar-hide">
        <button 
          id="tab-blog-articles"
          onClick={() => { setActiveSection('artigos'); setSelectedPostId(null); }}
          className={cn(
            "px-6 py-4 text-xs font-black uppercase tracking-widest border-b-2 transition-all flex items-center gap-2 whitespace-nowrap",
            activeSection === 'artigos' 
              ? "border-[#1d9bf0] text-white animate-pulse" 
              : "border-transparent text-[#818384] hover:text-[#d7dadc]"
          )}
        >
          <BookOpen size={16} className={cn(activeSection === 'artigos' ? "text-[#1d9bf0]" : "text-[#818384]")} />
          Guias & Artigos
        </button>
        <button 
          id="tab-blog-news"
          onClick={() => { setActiveSection('noticias'); setSelectedPostId(null); }}
          className={cn(
            "px-6 py-4 text-xs font-black uppercase tracking-widest border-b-2 transition-all flex items-center gap-2 relative whitespace-nowrap",
            activeSection === 'noticias' 
              ? "border-[#1d9bf0] text-white" 
              : "border-transparent text-[#818384] hover:text-[#d7dadc]"
          )}
        >
          <Newspaper size={16} className={cn(activeSection === 'noticias' ? "text-[#1d9bf0]" : "text-[#818384]")} />
          Central de Notícias 24h
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#1d9bf0]"></span>
          </span>
        </button>
      </div>

      {activeSection === 'artigos' ? (
        <>
          {/* Categories Bar */}
          <div id="blog-categories" className="flex items-center gap-2 overflow-x-auto pb-4 mb-8 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  "px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-sm transition-all border whitespace-nowrap",
                  selectedCategory === cat 
                    ? "bg-[#1d9bf0] text-black border-[#1d9bf0] shadow-lg shadow-[#1d9bf0]/20" 
                    : "bg-[#1a1a1b] text-[#818384] border-[#343536] hover:bg-[#272729]"
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Featured / Empty Banner */}
          {filteredPosts.length === 0 ? (
            <div id="blog-empty-state" className="text-center py-20 bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-xl">
              <FileText size={48} className="mx-auto text-[#818384] mb-4" />
              <h3 className="text-lg font-bold text-white uppercase italic">Nenhum artigo encontrado</h3>
              <p className="text-xs text-[#818384] mt-1 max-w-md mx-auto">Não encontramos artigos correspondentes aos seus filtros de pesquisa atuais. Tente buscar outros termos.</p>
            </div>
          ) : (
            <div className="space-y-10">
              {/* Main Featured Post Card */}
              {featuredPost && selectedCategory === 'Todos' && !searchQuery && (
                <div id="blog-featured-card" className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col lg:flex-row group shadow-2xl transition-all hover:border-[#818384]">
                  <div className="lg:w-3/5 h-[280px] lg:h-[450px] overflow-hidden relative">
                    <img 
                      src={featuredPost.cover_image} 
                      alt={featuredPost.title} 
                      className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] via-[#1a1a1b]/20 to-transparent lg:hidden" />
                  </div>
                  <div className="lg:w-2/5 p-6 md:p-10 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-1 bg-[#1d9bf0]/10 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest rounded-sm border border-[#1d9bf0]/20">
                          ★ DESTAQUE • {featuredPost.category}
                        </span>
                        <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest flex items-center gap-1">
                          <Clock size={12} /> {featuredPost.read_time} min
                        </span>
                      </div>
                      <h2 className="text-xl md:text-2xl font-black text-white leading-tight uppercase tracking-tight italic">
                        {featuredPost.title}
                      </h2>
                      <p className="text-xs md:text-sm text-[#818384] leading-relaxed">
                        {featuredPost.summary}
                      </p>
                    </div>

                    <div className="pt-6 border-t border-[#343536] mt-6 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#818384]">
                        <User size={12} className="text-[#1d9bf0]" />
                        <span>{featuredPost.author_name}</span>
                      </div>
                      <button 
                        onClick={() => setSelectedPostId(featuredPost.id)}
                        className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-white hover:text-[#1d9bf0] transition-colors"
                      >
                        Ler Artigo <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Grid of Remaining Posts */}
              <div id="blog-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(selectedCategory === 'Todos' && !searchQuery ? remainingPosts : filteredPosts).map((post) => (
                  <div 
                    key={post.id}
                    className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col justify-between hover:border-[#818384] transition-all group shadow-xl"
                  >
                    <div>
                      <div className="h-[200px] overflow-hidden relative border-b border-[#343536]">
                        <img 
                          src={post.cover_image} 
                          alt={post.title} 
                          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                        />
                        <span className="absolute bottom-3 left-3 px-2 py-0.5 bg-[#1a1a1b] text-white text-[9px] font-black uppercase tracking-widest rounded-sm border border-[#343536]">
                          {post.category}
                        </span>
                      </div>
                      <div className="p-5 space-y-3">
                        <div className="flex items-center justify-between text-[9px] font-black text-[#818384] uppercase tracking-widest">
                          <span className="flex items-center gap-1"><Calendar size={12} /> {new Date(post.created_at).toLocaleDateString('pt-BR')}</span>
                          <span className="flex items-center gap-1"><Clock size={12} /> {post.read_time} min</span>
                        </div>
                        <h3 className="text-sm font-black text-white leading-snug line-clamp-2 uppercase tracking-tight italic hover:text-[#1d9bf0] transition-colors cursor-pointer" onClick={() => setSelectedPostId(post.id)}>
                          {post.title}
                        </h3>
                        <p className="text-xs text-[#818384] line-clamp-3 leading-relaxed">
                          {post.summary}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 pt-0">
                      <div className="border-t border-[#343536] pt-4 flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] truncate max-w-[120px] inline-flex items-center gap-1">
                          <User size={10} className="text-[#1d9bf0]" /> {post.author_name}
                        </span>
                        <button 
                          onClick={() => setSelectedPostId(post.id)}
                          className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] group-hover:text-white flex items-center gap-1 transition-colors"
                        >
                          Ler Artigo <ChevronRight size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* News Categories Bar */}
          <div id="news-categories" className="flex items-center gap-2 overflow-x-auto pb-4 mb-8 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0">
            {newsCategories.map((cat) => (
              <button
                key={cat}
                onClick={() => setNewsCategory(cat)}
                className={cn(
                  "px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-sm transition-all border whitespace-nowrap",
                  newsCategory === cat 
                    ? "bg-[#1d9bf0] text-black border-red-600 shadow-lg shadow-red-600/20" 
                    : "bg-[#1a1a1b] text-[#818384] border-[#343536] hover:bg-[#272729]"
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Curated 24h Headline Ticker */}
          <NewsTicker />

          {/* News Grid / Content list */}
          {filteredNews.length === 0 ? (
            <div id="news-empty-state" className="text-center py-20 bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-xl">
              <FileText size={48} className="mx-auto text-[#818384] mb-4" />
              <h3 className="text-lg font-bold text-white uppercase italic">Nenhuma notícia encontrada</h3>
              <p className="text-xs text-[#818384] mt-1 max-w-md mx-auto">Não encontramos notícias correspondentes às suas pesquisas atuais.</p>
            </div>
          ) : (
            <div className="space-y-10">
              {/* Highlight News Card */}
              {featuredNews && newsCategory === 'Todos' && !searchQuery && (
                <div id="news-featured-card" className="bg-[#1a1a1b] border-2 border-[#1d9bf0]/20 rounded-sm overflow-hidden flex flex-col lg:flex-row group shadow-2xl transition-all hover:border-[#1d9bf0]/40">
                  <div className="lg:w-3/5 h-[280px] lg:h-[450px] overflow-hidden relative">
                    <img 
                      src={featuredNews.cover_image} 
                      alt={featuredNews.title} 
                      className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                    />
                    <span className="absolute top-4 left-4 inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-black bg-[#1d9bf0] px-3 py-1 rounded-sm border border-[#1d9bf0]/20 shadow-md">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                      PLANTÃO DESTAQUE
                    </span>
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1b] via-[#1a1a1b]/20 to-transparent lg:hidden" />
                  </div>
                  <div className="lg:w-2/5 p-6 md:p-10 flex flex-col justify-between">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className={cn(
                          "px-2.5 py-1 text-[9px] font-black uppercase tracking-widest rounded-sm border",
                          featuredNews.urgency === 'alta' 
                            ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                            : featuredNews.urgency === 'media'
                              ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                              : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                        )}>
                          {featuredNews.urgency === 'alta' ? '★ Urgente' : featuredNews.urgency === 'media' ? '⚠ Alerta' : 'ℹ Informação'} • {featuredNews.category}
                        </span>
                        <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest flex items-center gap-1">
                          <Clock size={12} /> {featuredNews.read_time} min
                        </span>
                      </div>
                      <h2 className="text-xl md:text-2xl font-black text-white leading-tight uppercase tracking-tight italic hover:text-[#1d9bf0] transition-colors cursor-pointer" onClick={() => setSelectedPostId(featuredNews.id)}>
                        {featuredNews.title}
                      </h2>
                      <p className="text-xs md:text-sm text-[#818384] leading-relaxed">
                        {featuredNews.summary}
                      </p>
                    </div>

                    <div className="pt-6 border-t border-[#343536] mt-6 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#818384]">
                        <User size={12} className="text-[#1d9bf0]" />
                        <span>{featuredNews.author_name}</span>
                      </div>
                      <button 
                        onClick={() => setSelectedPostId(featuredNews.id)}
                        className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] hover:text-white transition-colors"
                      >
                        Ler Notícia <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Grid of Remaining News */}
              <div id="news-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(newsCategory === 'Todos' && !searchQuery ? remainingNews : filteredNews).map((post) => (
                  <div 
                    key={post.id}
                    className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col justify-between hover:border-[#1d9bf0]/20 transition-all group shadow-xl"
                  >
                    <div>
                      <div className="h-[200px] overflow-hidden relative border-b border-[#343536]">
                        <img 
                          src={post.cover_image} 
                          alt={post.title} 
                          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                        />
                        <span className={cn(
                          "absolute top-3 left-3 px-2 py-0.5 text-[8px] font-black uppercase tracking-widest rounded-sm border shadow-md",
                          post.urgency === 'alta' 
                            ? "bg-[#1d9bf0] text-black border-red-600"
                            : post.urgency === 'media'
                              ? "bg-amber-500 text-black border-amber-600"
                              : "bg-[#1a1a1b] text-[#818384] border-[#343536]"
                        )}>
                          {post.urgency === 'alta' ? 'Urgente' : post.urgency === 'media' ? 'Alerta' : 'Notícia'}
                        </span>
                        <span className="absolute bottom-3 left-3 px-2 py-0.5 bg-[#1a1a1b] text-white text-[9px] font-black uppercase tracking-widest rounded-sm border border-[#343536]">
                          {post.category}
                        </span>
                      </div>
                      <div className="p-5 space-y-3">
                        <div className="flex items-center justify-between text-[9px] font-black text-[#818384] uppercase tracking-widest">
                          <span className="flex items-center gap-1"><Calendar size={12} /> {new Date(post.created_at).toLocaleDateString('pt-BR')}</span>
                          <span className="flex items-center gap-1"><Clock size={12} /> {post.read_time} min</span>
                        </div>
                        <h3 className="text-sm font-black text-white leading-snug line-clamp-2 uppercase tracking-tight italic hover:text-[#1d9bf0] transition-colors cursor-pointer" onClick={() => setSelectedPostId(post.id)}>
                          {post.title}
                        </h3>
                        <p className="text-xs text-[#818384] line-clamp-3 leading-relaxed">
                          {post.summary}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 pt-0">
                      <div className="border-t border-[#343536] pt-4 flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] truncate max-w-[120px] inline-flex items-center gap-1">
                          <User size={10} className="text-[#1d9bf0]" /> {post.author_name}
                        </span>
                        <button 
                          onClick={() => setSelectedPostId(post.id)}
                          className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] group-hover:text-white flex items-center gap-1 transition-colors"
                        >
                          Ler Notícia <ChevronRight size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
