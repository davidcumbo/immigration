import React, { useState, useEffect } from 'react';
import { 
  HelpCircle, 
  CheckCircle, 
  Clock, 
  Award, 
  ArrowRight, 
  Play, 
  FileText, 
  Search, 
  X, 
  ArrowLeft, 
  Trophy, 
  ChevronRight, 
  ChevronLeft,
  Brain,
  Timer
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

interface Question {
  id: string;
  text: string;
  options: { id: string; text: string; letter: string }[];
  correctOptionId: string;
  explanation: string;
}

interface Quiz {
  id: string;
  title: string;
  description: string;
  category: string;
  difficulty: 'Fácil' | 'Médio' | 'Difícil';
  questions: Question[];
  timeLimit: number; // in minutes
}

const CATEGORIES = [
  'Vistos', 'Documentação', 'Processo', 'Viagem', 'Turismo',
  'Trabalho', 'Educação', 'Saúde', 'Finanças',
  'Acomodação', 'Transporte', 'Negócios', 'Clima',
  'Custo de Vida', 'Habitação', 'Segurança', 'Legislação', 'Networking',
  'Direitos', 'Geral'
];

const REAL_QUESTIONS_BANK: Record<string, { q: string, a: string }[]> = {
  'Vistos': [
    { q: 'Qual é a principal diferença entre visto de turista e visto de trabalho?', a: 'O visto de turista não permite trabalhar; o de trabalho autoriza atividade remunerada.' },
    { q: 'Um visto garante entrada no país?', a: 'Não. A decisão final é do agente de fronteira.' },
    { q: 'O que é um visto Schengen?', a: 'Permite circular por vários países europeus por até 90 dias.' },
    { q: 'Posso converter visto de turista em trabalho?', a: 'Geralmente não, salvo exceções específicas.' },
    { q: 'O que significa “overstay”?', a: 'Permanecer além do tempo permitido no visto.' },
    { q: 'O que é um visto de residência?', a: 'Permite morar legalmente no país por um período prolongado.' },
    { q: 'O que é o sistema ETIAS?', a: 'Autorização de viagem para cidadãos isentos de visto na Europa.' },
    { q: 'O que é um visto de trânsito?', a: 'Permite passar por um país para chegar ao destino final.' },
    { q: 'O que é biometria no processo de visto?', a: 'Coleta de impressões digitais e foto para identificação.' },
    { q: 'Qual a validade comum de um visto de turista?', a: 'Geralmente 90 dias, dependendo do país.' }
  ],
  'Documentação': [
    { q: 'Qual documento é essencial para qualquer viagem internacional?', a: 'Passaporte válido.' },
    { q: 'Quanto tempo de validade o passaporte deve ter?', a: 'Normalmente 6 meses após a data da viagem.' },
    { q: 'O que é uma carta de convite?', a: 'Documento de um residente que justifica sua estadia.' },
    { q: 'Preciso traduzir documentos?', a: 'Sim, muitas vezes com tradução juramentada.' },
    { q: 'O que é apostila de Haia?', a: 'Certificação internacional de documentos.' },
    { q: 'O que é o NIF em Portugal?', a: 'Número de Identificação Fiscal, essencial para vida financeira.' },
    { q: 'O que é o NISS?', a: 'Número de Identificação da Segurança Social.' },
    { q: 'O que é um atestado de antecedentes criminais?', a: 'Documento que prova a ausência de registos criminais.' },
    { q: 'O que é um comprovativo de morada?', a: 'Documento que prova onde você reside oficialmente.' },
    { q: 'O que é o PB4?', a: 'Acordo de saúde entre Brasil e Portugal/Cabo Verde/Itália.' }
  ],
  'Processo': [
    { q: 'Qual o primeiro passo para emigrar?', a: 'Escolher o país e entender requisitos.' },
    { q: 'É necessário comprovar renda?', a: 'Sim, na maioria dos processos.' },
    { q: 'Quanto tempo demora um processo de visto?', a: 'Pode variar de semanas a meses.' },
    { q: 'O que pode causar recusa?', a: 'Documentação incompleta ou inconsistências.' },
    { q: 'Posso recorrer de uma recusa?', a: 'Sim, dependendo do país.' },
    { q: 'O que é reagrupamento familiar?', a: 'Processo para trazer familiares diretos para o país de destino.' },
    { q: 'O que é manifestação de interesse?', a: 'Processo legal em Portugal para regularizar trabalhadores.' },
    { q: 'O que é o SEF (agora AIMA)?', a: 'Órgão responsável pelo controle de estrangeiros em Portugal.' },
    { q: 'O que é um agendamento consular?', a: 'Marcação de data para entrega de documentos no consulado.' },
    { q: 'O que é uma entrevista de visto?', a: 'Conversa com oficial para validar intenções de viagem.' }
  ],
  'Viagem': [
    { q: 'O que levar na bagagem de mão?', a: 'Documentos, dinheiro, itens essenciais.' },
    { q: 'É obrigatório seguro viagem?', a: 'Em muitos países, sim (ex: Europa).' },
    { q: 'O que é imigração no aeroporto?', a: 'Controle de entrada no país.' },
    { q: 'Posso levar alimentos?', a: 'Depende das regras do país.' },
    { q: 'O que declarar na alfândega?', a: 'Bens acima do limite permitido.' },
    { q: 'O que é o check-in?', a: 'Confirmação de presença no voo e despacho de malas.' },
    { q: 'O que é o cartão de embarque?', a: 'Documento que autoriza a entrada no avião.' },
    { q: 'O que fazer em caso de extravio de bagagem?', a: 'Preencher o RIB (Relatório de Irregularidade de Bagagem) no aeroporto.' },
    { q: 'O que é o jet lag?', a: 'Desajuste do relógio biológico após viagens longas.' },
    { q: 'Qual o limite de líquidos na bagagem de mão?', a: 'Geralmente 100ml por frasco, totalizando 1 litro.' }
  ],
  'Turismo': [
    { q: 'Qual a diferença entre turista e imigrante?', a: 'Turista visita temporariamente; imigrante muda de país.' },
    { q: 'Posso trabalhar como turista?', a: 'Não.' },
    { q: 'O que é prova de retorno?', a: 'Passagem de volta.' },
    { q: 'É preciso comprovar hospedagem?', a: 'Sim, normalmente.' },
    { q: 'O que é roteiro de viagem?', a: 'Plano detalhado da estadia.' },
    { q: 'O que é o Free Walking Tour?', a: 'Passeio guiado onde se paga uma gorjeta ao final.' },
    { q: 'O que é o City Pass?', a: 'Cartão que dá acesso a várias atrações com desconto.' },
    { q: 'O que é o Tax Free?', a: 'Reembolso de impostos sobre compras para turistas.' },
    { q: 'O que é um hostel?', a: 'Acomodação compartilhada e econômica.' },
    { q: 'O que é o seguro de cancelamento?', a: 'Proteção financeira caso não possa viajar.' }
  ],
  'Trabalho': [
    { q: 'Preciso de contrato para visto de trabalho?', a: 'Geralmente sim.' },
    { q: 'O que é sponsor?', a: 'Empresa que apoia seu visto.' },
    { q: 'Posso procurar emprego como turista?', a: 'Sim, mas não trabalhar.' },
    { q: 'O que é salário mínimo?', a: 'Valor mínimo legal.' },
    { q: 'Experiência conta?', a: 'Muito.' },
    { q: 'O que é o CV Europass?', a: 'Modelo de currículo padrão na Europa.' },
    { q: 'O que é o LinkedIn?', a: 'Rede social profissional essencial para busca de emprego.' },
    { q: 'O que é o período de experiência?', a: 'Tempo inicial de contrato para avaliação mútua.' },
    { q: 'O que é o subsídio de desemprego?', a: 'Apoio financeiro para quem perde o emprego legalmente.' },
    { q: 'O que é o IRS/Imposto de Renda?', a: 'Imposto sobre os rendimentos do trabalho.' }
  ],
  'Educação': [
    { q: 'O que é visto de estudante?', a: 'Permite estudar legalmente.' },
    { q: 'Posso trabalhar como estudante?', a: 'Depende do país.' },
    { q: 'Diploma precisa validar?', a: 'Muitas vezes sim.' },
    { q: 'O que é equivalência?', a: 'Reconhecimento de estudos.' },
    { q: 'Posso levar família?', a: 'Em alguns casos, sim.' },
    { q: 'O que é o Erasmus?', a: 'Programa de intercâmbio estudantil na Europa.' },
    { q: 'O que é uma bolsa de estudos?', a: 'Ajuda financeira para custear os estudos.' },
    { q: 'O que é o mestrado?', a: 'Grau académico de pós-graduação.' },
    { q: 'O que é o doutorado?', a: 'Grau académico mais elevado após o mestrado.' },
    { q: 'O que é o histórico escolar?', a: 'Documento com as notas e disciplinas cursadas.' }
  ],
  'Saúde': [
    { q: 'Preciso seguro saúde?', a: 'Sim, na maioria dos casos.' },
    { q: 'O que é sistema público de saúde?', a: 'Serviço estatal.' },
    { q: 'Vacinas são exigidas?', a: 'Às vezes.' },
    { q: 'Posso usar sistema de saúde local?', a: 'Depende do status.' },
    { q: 'O que é emergência médica internacional?', a: 'Atendimento fora do país de origem.' },
    { q: 'O que é o Cartão Europeu de Seguro de Doença?', a: 'Dá acesso a cuidados de saúde na UE.' },
    { q: 'O que é um médico de família?', a: 'Médico responsável pelo acompanhamento primário.' },
    { q: 'O que é o número de utente?', a: 'Identificação no sistema de saúde em Portugal.' },
    { q: 'O que é uma farmácia de serviço?', a: 'Farmácia aberta fora do horário normal para emergências.' },
    { q: 'O que é o seguro de saúde privado?', a: 'Complemento ao sistema público para maior rapidez.' }
  ],
  'Finanças': [
    { q: 'Preciso provar dinheiro?', a: 'Sim.' },
    { q: 'O que é extrato bancário?', a: 'Histórico financeiro.' },
    { q: 'Posso trabalhar informalmente?', a: 'Não é recomendado/ilegal.' },
    { q: 'O que é custo de vida?', a: 'Despesas médias.' },
    { q: 'É preciso conta internacional?', a: 'Ajuda bastante.' },
    { q: 'O que é o IBAN?', a: 'Número internacional de conta bancária.' },
    { q: 'O que é o SWIFT/BIC?', a: 'Código para transferências internacionais.' },
    { q: 'O que é o câmbio?', a: 'Troca de uma moeda por outra.' },
    { q: 'O que é a inflação?', a: 'Aumento geral dos preços.' },
    { q: 'O que é o fundo de reserva?', a: 'Dinheiro guardado para emergências.' }
  ],
  'Acomodação': [
    { q: 'Posso alugar sem documentos locais?', a: 'Difícil.' },
    { q: 'O que é contrato de arrendamento?', a: 'Contrato de aluguel.' },
    { q: 'Caução é obrigatório?', a: 'Geralmente sim.' },
    { q: 'Posso dividir casa?', a: 'Sim.' },
    { q: 'Airbnb é válido como prova?', a: 'Às vezes.' },
    { q: 'O que é o fiador?', a: 'Pessoa que garante o pagamento do aluguel.' },
    { q: 'O que é o condomínio?', a: 'Taxa para manutenção das áreas comuns do prédio.' },
    { q: 'O que é o estúdio/T0?', a: 'Apartamento de um só cómodo.' },
    { q: 'O que é o T1, T2, T3?', a: 'Classificação por número de quartos em Portugal.' },
    { q: 'O que é o recibo de aluguel?', a: 'Prova de pagamento mensal da moradia.' }
  ],
  'Transporte': [
    { q: 'Posso usar carteira de motorista?', a: 'Depende do país.' },
    { q: 'O que é transporte público?', a: 'Sistema coletivo.' },
    { q: 'Preciso seguro para carro?', a: 'Sim.' },
    { q: 'Posso comprar carro?', a: 'Sim, com requisitos.' },
    { q: 'Transporte é caro?', a: 'Varia muito.' },
    { q: 'O que é o passe mensal?', a: 'Cartão para uso ilimitado de transporte por um mês.' },
    { q: 'O que é a Uber/Bolt?', a: 'Aplicativos de transporte privado.' },
    { q: 'O que é a ciclovia?', a: 'Pista exclusiva para bicicletas.' },
    { q: 'O que é a inspeção técnica de veículos?', a: 'Revisão obrigatória para segurança do carro.' },
    { q: 'O que é a portagem/pedágio?', a: 'Taxa para uso de autoestradas.' }
  ],
  'Legislação': [
    { q: 'Posso trabalhar ilegalmente?', a: 'Não.' },
    { q: 'O que é deportação?', a: 'Expulsão do país.' },
    { q: 'Posso ser preso por imigração ilegal?', a: 'Sim.' },
    { q: 'O que é visto vencido?', a: 'Permanência irregular.' },
    { q: 'Direitos variam por país?', a: 'Sim.' },
    { q: 'O que é a cidadania?', a: 'Vínculo jurídico com um Estado.' },
    { q: 'O que é a naturalização?', a: 'Processo para adquirir uma nova nacionalidade.' },
    { q: 'O que é o asilo político?', a: 'Proteção para quem sofre perseguição no seu país.' },
    { q: 'O que é a extradição?', a: 'Entrega de um indivíduo a outro Estado para julgamento.' },
    { q: 'O que é o estatuto de igualdade?', a: 'Acordo de direitos entre Brasil e Portugal.' }
  ],
  'Networking': [
    { q: 'Networking ajuda?', a: 'Muito.' },
    { q: 'LinkedIn é importante?', a: 'Sim.' },
    { q: 'Comunidades ajudam?', a: 'Sim.' },
    { q: 'Contatos locais são úteis?', a: 'Muito.' },
    { q: 'Eventos ajudam?', a: 'Sim.' },
    { q: 'O que é o elevator pitch?', a: 'Apresentação profissional curta e eficaz.' },
    { q: 'O que é o Meetup?', a: 'Plataforma para encontrar grupos com interesses comuns.' },
    { q: 'O que é o mentor?', a: 'Pessoa experiente que orienta sua carreira.' },
    { q: 'O que é o soft skill?', a: 'Habilidades comportamentais como comunicação e empatia.' },
    { q: 'O que é o cartão de visita?', a: 'Forma clássica de trocar contatos profissionais.' }
  ],
  'Segurança': [
    { q: 'Países são todos seguros?', a: 'Não.' },
    { q: 'É importante pesquisar?', a: 'Sim.' },
    { q: 'Posso confiar em desconhecidos?', a: 'Cautela.' },
    { q: 'Seguro cobre roubo?', a: 'Às vezes.' },
    { q: 'Polícia ajuda estrangeiros?', a: 'Sim.' },
    { q: 'O que é o número de emergência europeu?', a: '112.' },
    { q: 'O que é o consulado?', a: 'Representação do seu país para apoio ao cidadão.' },
    { q: 'O que é a zona de risco?', a: 'Área com maiores índices de criminalidade.' },
    { q: 'O que é o furto?', a: 'Subtração de bens sem violência.' },
    { q: 'O que é o roubo?', a: 'Subtração de bens com uso de força ou ameaça.' }
  ],
  'Custo de Vida': [
    { q: 'O que inclui custo de vida?', a: 'Moradia, comida, transporte.' },
    { q: 'Países variam muito?', a: 'Sim.' },
    { q: 'Salário cobre tudo?', a: 'Depende.' },
    { q: 'Impostos são altos?', a: 'Em muitos países, sim.' },
    { q: 'Planejamento é importante?', a: 'Muito.' },
    { q: 'O que é o cabaz de compras?', a: 'Conjunto de bens essenciais para medir preços.' },
    { q: 'O que é o poder de compra?', a: 'Capacidade de adquirir bens com o salário.' },
    { q: 'O que é o salário líquido?', a: 'Valor que sobra após descontos de impostos.' },
    { q: 'O que é o salário bruto?', a: 'Valor total do salário antes dos impostos.' },
    { q: 'O que é a poupança?', a: 'Dinheiro guardado para o futuro.' }
  ],
  'Direitos': [
    { q: 'Imigrantes têm direitos?', a: 'Sim.' },
    { q: 'Posso votar?', a: 'Geralmente não.' },
    { q: 'Posso trabalhar legalmente?', a: 'Com visto.' },
    { q: 'Tenho acesso à justiça?', a: 'Sim.' },
    { q: 'Posso estudar?', a: 'Sim.' },
    { q: 'O que é a liberdade de expressão?', a: 'Direito de manifestar opiniões livremente.' },
    { q: 'O que é o direito à saúde?', a: 'Acesso a cuidados médicos garantido por lei.' },
    { q: 'O que é o direito ao trabalho?', a: 'Oportunidade de exercer atividade remunerada.' },
    { q: 'O que é a proteção de dados?', a: 'Direito à privacidade das informações pessoais.' },
    { q: 'O que é a igualdade de género?', a: 'Direitos iguais para homens e mulheres.' }
  ],
  'Geral': [
    { q: 'Emigrar é fácil?', a: 'Não.' },
    { q: 'Planejamento é essencial?', a: 'Sim.' },
    { q: 'Posso falhar no processo?', a: 'Sim.' },
    { q: 'Vale a pena emigrar?', a: 'Depende do objetivo.' },
    { q: 'Informação é chave?', a: 'Sim.' },
    { q: 'O que é a resiliência?', a: 'Capacidade de superar dificuldades e adaptar-se.' },
    { q: 'O que é a saudade?', a: 'Sentimento de falta de casa e familiares.' },
    { q: 'O que é o fuso horário?', a: 'Diferença de horas entre regiões do mundo.' },
    { q: 'O que é a globalização?', a: 'Integração mundial econômica e cultural.' },
    { q: 'O que é o expatriado?', a: 'Pessoa que vive fora do seu país de origem.' }
  ]
};

const generateQuizzes = (): Quiz[] => {
  const quizzes: Quiz[] = [];
  let idCounter = 1;

  CATEGORIES.forEach(category => {
    const bank = REAL_QUESTIONS_BANK[category] || REAL_QUESTIONS_BANK['Geral'];
    const allAnswersInCategory = bank.map(q => q.a);
    
    for (let i = 1; i <= 40; i++) {
      const difficulty: Quiz['difficulty'] = i % 3 === 0 ? 'Difícil' : i % 2 === 0 ? 'Médio' : 'Fácil';
      
      const questions: Question[] = [];
      // Use the 10 questions from the bank
      for (let j = 0; j < 10; j++) {
        const qData = bank[j % bank.length];
        
        // Pick 3 other answers from the same category as distractors
        let distractors = allAnswersInCategory.filter(a => a !== qData.a);
        // Shuffle and take 3
        distractors = distractors.sort(() => Math.random() - 0.5).slice(0, 3);
        
        // If not enough distractors, add some generic ones
        while (distractors.length < 3) {
          const generic = [
            'Não é necessário para este processo.',
            'Depende exclusivamente das leis locais.',
            'Nenhuma das opções anteriores está correta.',
            'Informação não disponível no momento.',
            'Apenas para cidadãos da União Europeia.'
          ];
          const pick = generic[Math.floor(Math.random() * generic.length)];
          if (!distractors.includes(pick)) {
            distractors.push(pick);
          }
        }

        const options = [
          { id: 'a', text: qData.a, letter: 'A' },
          { id: 'b', text: distractors[0], letter: 'B' },
          { id: 'c', text: distractors[1], letter: 'C' },
          { id: 'd', text: distractors[2], letter: 'D' },
        ];

        // Shuffle options slightly by rotating based on j and i
        const rotation = (j + i) % 4;
        const shuffledOptions = [...options];
        for (let r = 0; r < rotation; r++) {
          const first = shuffledOptions.shift()!;
          shuffledOptions.push(first);
        }
        
        // Update letters after shuffle
        shuffledOptions.forEach((opt, idx) => {
          opt.letter = ['A', 'B', 'C', 'D'][idx];
        });

        const correctOpt = shuffledOptions.find(o => o.text === qData.a)!;

        questions.push({
          id: `q${idCounter}-${j}`,
          text: qData.q,
          options: shuffledOptions,
          correctOptionId: correctOpt.id,
          explanation: `A resposta correta é: ${qData.a}.`
        });
      }

      quizzes.push({
        id: idCounter.toString(),
        title: `${category} - Nível ${i}`,
        description: `Teste os seus conhecimentos reais sobre ${category.toLowerCase()} no nível ${i}.`,
        category: category,
        difficulty: difficulty,
        timeLimit: 5 + (i % 3) * 5,
        questions: questions
      });
      idCounter++;
    }
  });

  return quizzes;
};

const QUIZZES_DATA: Quiz[] = generateQuizzes();

export function QuizzesPage() {
  const { t } = useLanguage();
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [currentStep, setCurrentStep] = useState<'list' | 'playing' | 'results'>('list');
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [selectedDifficulty, setSelectedDifficulty] = useState('Todas');

  const handleStartQuiz = (quiz: Quiz) => {
    setActiveQuiz(quiz);
    setCurrentQuestionIndex(0);
    setAnswers({});
    setCurrentStep('playing');
  };

  const handleSelectOption = (questionId: string, optionId: string) => {
    setAnswers(prev => ({ ...prev, [questionId]: optionId }));
  };

  const handleNext = () => {
    if (activeQuiz && currentQuestionIndex < activeQuiz.questions.length - 1) {
      setCurrentQuestionIndex(prev => prev + 1);
    } else {
      setCurrentStep('results');
    }
  };

  const handlePrevious = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(prev => prev - 1);
    }
  };

  const handleRestart = () => {
    setCurrentQuestionIndex(0);
    setAnswers({});
    setCurrentStep('playing');
  };

  const handleBackToList = () => {
    setActiveQuiz(null);
    setCurrentStep('list');
  };

  const calculateScore = () => {
    if (!activeQuiz) return 0;
    let correct = 0;
    activeQuiz.questions.forEach(q => {
      if (answers[q.id] === q.correctOptionId) {
        correct++;
      }
    });
    return Math.round((correct / activeQuiz.questions.length) * 100);
  };

  const getCorrectCount = () => {
    if (!activeQuiz) return 0;
    let correct = 0;
    activeQuiz.questions.forEach(q => {
      if (answers[q.id] === q.correctOptionId) {
        correct++;
      }
    });
    return correct;
  };

  const filteredQuizzes = QUIZZES_DATA.filter(quiz => {
    const matchesSearch = quiz.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                         quiz.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === 'Todos' || quiz.category === selectedCategory;
    const matchesDifficulty = selectedDifficulty === 'Todas' || quiz.difficulty === selectedDifficulty;
    return matchesSearch && matchesCategory && matchesDifficulty;
  });

  if (currentStep === 'playing' && activeQuiz) {
    const currentQuestion = activeQuiz.questions[currentQuestionIndex];
    const progress = ((currentQuestionIndex + 1) / activeQuiz.questions.length) * 100;

    return (
      <div className="min-h-screen bg-[#0a0a0b] text-white p-4 md:p-8 flex flex-col items-center">
        <div className="w-full max-w-4xl bg-black border border-white/5 rounded-xl overflow-hidden">
          {/* Header */}
          <div className="p-6 flex items-center justify-between border-b border-white/5">
            <div className="px-3 py-1 bg-white/10 border border-white/20 rounded-md text-[10px] font-bold text-white uppercase tracking-widest">
              Questão {currentQuestionIndex + 1} de {activeQuiz.questions.length}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs text-muted-foreground">{activeQuiz.category} • {activeQuiz.difficulty}</span>
              <button 
                onClick={handleBackToList}
                className="flex items-center gap-1 text-white hover:text-slate-300 transition-colors text-sm font-bold"
              >
                <X size={16} /> Desistir
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-1.5 w-full bg-white/5">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              className="h-full bg-white"
            />
          </div>

          {/* Question */}
          <div className="p-8 md:p-12">
            <h2 className="text-xl md:text-2xl font-bold mb-8 leading-relaxed">
              {currentQuestion.text}
            </h2>

            <div className="space-y-4">
              {currentQuestion.options.map((option) => (
                <button
                  key={option.id}
                  onClick={() => handleSelectOption(currentQuestion.id, option.id)}
                  className={cn(
                    "w-full p-5 rounded-xl border transition-all flex items-center gap-4 group text-left",
                    answers[currentQuestionIndex] === option.id
                      ? "bg-white/10 border-white/20"
                      : "bg-white/5 border-white/10 hover:border-white/20 hover:bg-white/10"
                  )}
                >
                  <div className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 transition-colors",
                    answers[currentQuestion.id] === option.id
                      ? "bg-white text-black"
                      : "bg-white/10 text-muted-foreground group-hover:bg-white/20"
                  )}>
                    {option.letter}
                  </div>
                  <span className="text-sm md:text-base font-medium">{option.text}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Footer */}
          <div className="p-6 bg-black/20 border-t border-white/5 flex items-center justify-between gap-4">
            <button
              onClick={handlePrevious}
              disabled={currentQuestionIndex === 0}
              className="flex items-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed rounded-md font-bold text-sm transition-all"
            >
              <ArrowLeft size={18} /> Anterior
            </button>
            <button
              onClick={handleNext}
              disabled={!answers[currentQuestion.id]}
              className="flex-1 max-w-xs px-8 py-3 bg-white text-black hover:bg-white/90 disabled:opacity-50 disabled:cursor-not-allowed rounded-md font-bold text-sm transition-all"
            >
              {currentQuestionIndex === activeQuiz.questions.length - 1 ? 'Finalizar' : 'Próxima'}
            </button>
          </div>
        </div>

        {/* Branding Footer */}
        <div className="mt-12 w-full max-w-4xl flex flex-col md:flex-row items-center justify-between gap-6 opacity-60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-black">
              <Award size={20} />
            </div>
            <span className="font-bold text-lg tracking-tighter">The Student</span>
          </div>
          <div className="text-right">
            <p className="text-xs">© 2026 The Student. Todos os direitos reservados.</p>
            <p className="text-[10px] mt-1">Uma iniciativa <span className="text-white font-bold">The Cedav</span> para educação em Angola</p>
          </div>
        </div>
      </div>
    );
  }

  if (currentStep === 'results' && activeQuiz) {
    const score = calculateScore();
    const correctCount = getCorrectCount();

    return (
      <div className="min-h-screen bg-[#0a0a0b] text-white p-4 md:p-8 flex flex-col items-center overflow-y-auto custom-scrollbar">
        <div className="w-full max-w-4xl space-y-8">
          <div className="bg-black border border-white/5 rounded-xl overflow-hidden p-12 text-center">
            <div className="w-24 h-24 bg-white/10 rounded-full flex items-center justify-center mx-auto mb-8 border border-white/20">
              <Trophy size={48} className="text-white" />
            </div>
            <h1 className="text-4xl font-bold mb-4">Quiz Completo!</h1>
            <p className="text-muted-foreground mb-12">Parabéns por testar os seus conhecimentos</p>

            <div className="bg-black/40 rounded-2xl p-10 border border-white/5 mb-12 max-w-md mx-auto">
              <div className="text-7xl font-black mb-4 text-white">
                {score}%
              </div>
              <p className="text-lg font-medium text-slate-300 mb-6">{correctCount} de {activeQuiz.questions.length} questões corretas</p>
              <div className="flex items-center justify-center gap-2 text-white font-bold uppercase tracking-widest text-xs">
                <Brain size={16} /> Continue a praticar!
              </div>
            </div>

            <p className="text-xs text-muted-foreground mb-8 italic">A aguardar publicidade...</p>

            <div className="flex flex-col md:flex-row items-center justify-center gap-4">
              <button 
                onClick={handleBackToList}
                className="w-full md:w-auto px-10 py-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md font-bold text-sm transition-all flex items-center justify-center gap-2"
              >
                <ArrowLeft size={18} /> Voltar aos Quizzes
              </button>
              <button 
                onClick={handleRestart}
                className="w-full md:w-auto px-10 py-4 bg-white text-black hover:bg-white/90 rounded-md font-bold text-sm transition-all"
              >
                Tentar Novamente
              </button>
            </div>
          </div>

          {/* Review Section */}
          <div className="bg-black border border-white/5 rounded-xl overflow-hidden p-8 md:p-12">
            <h2 className="text-2xl font-bold mb-2">Revisão de Respostas</h2>
            <p className="text-muted-foreground text-sm mb-10">Veja as respostas corretas e explicações</p>

            <div className="space-y-6">
              {activeQuiz.questions.map((q, idx) => {
                const userAnswerId = answers[q.id];
                const isCorrect = userAnswerId === q.correctOptionId;
                const userAnswer = q.options.find(o => o.id === userAnswerId)?.text;
                const correctAnswer = q.options.find(o => o.id === q.correctOptionId)?.text;

                return (
                  <div key={q.id} className="p-6 bg-black/40 rounded-xl border border-white/5 flex gap-6">
                    <div className={cn(
                      "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
                      isCorrect ? "bg-white/20 text-white" : "bg-white/5 text-slate-400"
                    )}>
                      {isCorrect ? <CheckCircle size={20} /> : <X size={20} />}
                    </div>
                    <div className="space-y-3">
                      <h3 className="font-bold leading-relaxed">{idx + 1}. {q.text}</h3>
                      <div className="space-y-1 text-sm">
                        <p className={cn(isCorrect ? "text-white" : "text-slate-400")}>
                          Sua resposta: <span className="font-medium">{userAnswer || 'Não respondida'}</span>
                        </p>
                        {!isCorrect && (
                          <p className="text-white">
                            Resposta correta: <span className="font-medium">{correctAnswer}</span>
                          </p>
                        )}
                      </div>
                      <p className="text-xs text-white/60 italic leading-relaxed">
                        {q.explanation}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Branding Footer */}
        <div className="mt-12 w-full max-w-4xl flex flex-col md:flex-row items-center justify-between gap-6 opacity-60 pb-12">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-black">
              <Award size={20} />
            </div>
            <span className="font-bold text-lg tracking-tighter">The Student</span>
          </div>
          <div className="text-right">
            <p className="text-xs">© 2026 The Student. Todos os direitos reservados.</p>
            <p className="text-[10px] mt-1">Uma iniciativa <span className="text-white font-bold">The Cedav</span> para educação em Angola</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-10 pb-24 bg-[#0a0a0b] min-h-screen text-white overflow-y-auto custom-scrollbar">
      {/* Header Panel */}
      <div className="max-w-7xl mx-auto mb-12">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <Brain size={32} className="text-[#1d9bf0]" />
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                Quizzes sobre Emigração
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {filteredQuizzes.length} quizzes disponíveis • Teste os seus conhecimentos sobre vistos e processos!
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-[#272729] p-3 rounded-sm border border-[#343536] max-w-2xl shadow-sm mb-12">
        <div className="relative group">
          <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-[#818384] group-focus-within:text-[#1d9bf0] transition-colors" size={20} />
          <input 
            type="text" 
            placeholder="Procurar quizzes por título ou descrição..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-14 pr-6 py-5 bg-[#1a1a1b] border border-[#343536] rounded-sm text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0]/50 focus:border-[#1d9bf0]/50 transition-all placeholder:text-[#818384] font-medium shadow-inner uppercase text-[10px] tracking-widest font-black italic"
          />
        </div>
      </div>

      {/* Main filters inside a nice card */}
      <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 mb-10 shadow-xl shadow-black/20">
        {/* Categories */}
        <div className="relative z-10">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-sm font-bold uppercase tracking-widest text-slate-200">Categoria</h3>
            <button 
              onClick={() => setSelectedCategory('Todos')}
              className={cn(
                "px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2",
                selectedCategory === 'Todos' ? "bg-white text-black" : "bg-white/5 text-slate-400 hover:bg-white/10"
              )}
            >
              Todos
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {CATEGORIES.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  "px-4 py-3 rounded-xl border text-xs font-bold transition-all truncate",
                  selectedCategory === cat 
                    ? "bg-white/10 border-white/20 text-white" 
                    : "bg-black/40 border-white/5 text-slate-400 hover:border-white/10 hover:bg-white/5"
                )}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Difficulty */}
        <div className="mt-10 relative z-10">
          <h3 className="text-sm font-bold uppercase tracking-widest text-slate-200 mb-6">Dificuldade</h3>
          <div className="flex flex-wrap gap-4">
            {['Todas', 'Fácil', 'Médio', 'Difícil'].map(diff => (
              <button
                key={diff}
                onClick={() => setSelectedDifficulty(diff)}
                className={cn(
                  "px-8 py-3 rounded-xl border text-sm font-bold transition-all min-w-[120px]",
                  selectedDifficulty === diff 
                    ? "bg-white text-black border-white" 
                    : "bg-black/40 border-white/5 text-slate-400 hover:border-white/10 hover:bg-white/5"
                )}
              >
                {diff}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quiz Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredQuizzes.map((quiz, index) => (
          <motion.div
            key={quiz.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="bg-card-blue border border-white/5 rounded-2xl p-8 hover:border-white/30 transition-all group flex flex-col"
          >
            <div className="flex items-start justify-between mb-8">
              <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center border border-white/10">
                <FileText size={24} className="text-white" />
              </div>
              <div className={cn(
                "px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest",
                quiz.difficulty === 'Fácil' ? "bg-white/10 text-white border border-white/20" :
                quiz.difficulty === 'Médio' ? "bg-white/10 text-white border border-white/20" :
                "bg-white/10 text-white border border-white/20"
              )}>
                {quiz.difficulty}
              </div>
            </div>

            <h3 className="text-xl font-bold mb-3 group-hover:text-white transition-colors">{quiz.title}</h3>
            <p className="text-slate-400 text-sm mb-8 line-clamp-2 leading-relaxed">{quiz.description}</p>
            
            <div className="flex items-center gap-6 mb-8 mt-auto">
              <div className="flex items-center gap-2 text-xs text-slate-500 font-bold uppercase tracking-widest">
                <Brain size={16} /> {quiz.questions.length} questões
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 font-bold uppercase tracking-widest">
                <Timer size={16} /> {quiz.timeLimit} min
              </div>
            </div>

            <button 
              onClick={() => handleStartQuiz(quiz)}
              className="w-full py-4 bg-white hover:bg-white/90 text-black rounded-xl font-bold text-sm flex items-center justify-center gap-3 transition-all"
            >
              <Play size={18} className="fill-current" /> Começar Quiz
            </button>
          </motion.div>
        ))}
      </div>

      {/* Floating Help Button */}
      <button className="fixed bottom-6 right-6 w-12 h-12 bg-white/5 backdrop-blur-md border border-white/10 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-all z-40">
        <HelpCircle size={24} />
      </button>
    </div>
  );
}
