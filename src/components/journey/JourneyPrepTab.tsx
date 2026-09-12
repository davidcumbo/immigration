import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mic,
  AlertCircle,
  RefreshCw,
  Sparkles,
  Copy,
  Send,
  RotateCcw,
  MessageSquare,
  Shield,
  Building,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Paperclip,
  FileText,
  Star,
  X,
  LifeBuoy
} from 'lucide-react';
import Markdown from 'react-markdown';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { streamChat, generateAI, AiLimitError, getAiLanguageName } from '../../lib/aiClient';
import {
  cancelAiRequest,
  getActiveAiRequest,
  hasActiveAiRequest,
  startAiRequest,
} from '../../lib/aiRequestCoordinator';
import { getMyUsageStatus, type AiUsageStatus } from '../../lib/aiUsageClient';
import { getSignedUrl } from '../../lib/storage';
import { supabase } from '../../lib/supabase';
import type { Json } from '../../lib/database.types';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { AiUsageBanner, AiLimitInlineNotice } from '../ai/AiUsageBanner';
import { AiUsagePill } from '../ai/AiUsagePill';

// Mirrors resizeImage in MyJourneyPage.tsx (not exported from there, so kept
// local) — keeps the document image within a size Gemini's vision endpoint
// accepts without a separate shared-utils extraction for one call site.
const resizeImageToBase64 = async (blob: Blob, maxWidth = 2048, maxHeight = 2048): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;
      if (width > height) {
        if (width > maxWidth) { height *= maxWidth / width; width = maxWidth; }
      } else {
        if (height > maxHeight) { width *= maxHeight / height; height = maxHeight; }
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('Could not get canvas context')); return; }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(blob);
  });
};

interface PickableDocument {
  id: string;
  title: string;
  image_url: string | null;
  storage_path?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

type ChatRole = 'emigration_agent' | 'embassy_agent' | 'asylum_agent';

// Messages loaded from localStorage or an older saved chat (from before
// starring existed) may not carry an id — backfills one so they're starrable
// too, without needing a DB migration to touch the JSONB blob itself.
function withMessageIds(arr: Array<Partial<ChatMessage> & { role: 'user' | 'assistant'; content: string }>): ChatMessage[] {
  return arr.map((m) => ({ ...m, id: m.id || crypto.randomUUID() }));
}

// Helper function to parse model response and extract correctness feedback if present
const parseMessageContent = (content: string) => {
  const correctRegex = /\[CORRECT_ANSWER\]([\s\S]*?)\[\/CORRECT_ANSWER\]/i;
  const match = content.match(correctRegex);
  let cleanContent = content;
  let correctAnswer: string | null = null;

  if (match) {
    correctAnswer = match[1].trim();
    // Ensure Explicação Estratégica / Strategic Explanation / Explication stratégique starts in a new paragraph
    correctAnswer = correctAnswer.replace(
      /(?:\r?\n|\s)*(?:\*\*|)(Explicação Estratégica|Strategic Explanation|Explication stratégique)(?:\*\*|):?/gi,
      (match, p1) => `\n\n**${p1}:**`
    ).trim();
    cleanContent = content.replace(correctRegex, '').trim();
  }

  // The officer's persona is instructed to append this tag whenever it asks
  // the candidate to present/show a document — it's a signal for the UI, not
  // something the candidate should ever see.
  const requestsDocument = /\[REQUEST_DOCUMENT\]/i.test(cleanContent);
  if (requestsDocument) {
    cleanContent = cleanContent.replace(/\[REQUEST_DOCUMENT\]/gi, '').trim();
  }

  return { cleanContent, correctAnswer, requestsDocument };
};

const markdownComponents = {
  strong: ({ node, ...props }: any) => <strong className="font-extrabold text-foreground" {...props} />,
  p: ({ node, ...props }: any) => <p className="mb-2 last:mb-0" {...props} />,
  ul: ({ node, ...props }: any) => <ul className="list-disc pl-4 mb-2" {...props} />,
  ol: ({ node, ...props }: any) => <ol className="list-decimal pl-4 mb-2" {...props} />,
  li: ({ node, ...props }: any) => <li className="mb-1" {...props} />
};

// Compact, expandable coaching note shown below an interviewer response.
const FeedbackBar: React.FC<{ correctAnswer: string }> = ({ correctAnswer }) => {
  const [isOpen, setIsOpen] = useState(false);
  const { language } = useLanguage();

  const label = language === 'en'
    ? `Suggested Correct Answer (Click to ${isOpen ? 'collapse' : 'expand'})`
    : language === 'fr'
    ? `Réponse correcte suggérée (Cliquez pour ${isOpen ? 'réduire' : 'développer'})`
    : `Resposta Correta Sugerida (Clique para ${isOpen ? 'recolher' : 'expandir'})`;

  return (
    <div className="mt-4 border-l-2 border-accent pl-3 transition-all duration-300">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full cursor-pointer select-none items-center justify-between border-none py-1 text-left text-xs font-semibold text-accent transition-colors hover:text-[#1a8cd8]"
      >
        <span className="flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-accent animate-pulse" />
          {label}
        </span>
        {isOpen ? <ChevronUp size={10} className="text-accent" /> : <ChevronDown size={10} className="text-accent" />}
      </button>
      
      {isOpen && (
        <div className="pt-3 text-sm text-muted-foreground">
          <div className="prose dark:prose-invert max-w-none text-sm leading-relaxed prose-p:text-foreground prose-li:text-foreground">
            <Markdown components={markdownComponents}>{correctAnswer}</Markdown>
          </div>
        </div>
      )}
    </div>
  );
};

interface JourneyPrepTabProps {
  profile: any;
  user: any;
  isPreparingInterview: boolean;
  prepareInterview: () => Promise<void>;
  interviewContent: string;
  setInterviewContent?: (content: string | null) => void;
  setActiveGuide: (guide: string | null) => void;
  addToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
  t: (key: string) => string;
  /** Journey documents (passport, proof of funds, etc.) the candidate can hand
   *  the simulated officer when it asks to see one. Only entries with an
   *  uploaded image are pickable. */
  documents?: PickableDocument[];
}

export const JourneyPrepTab: React.FC<JourneyPrepTabProps> = ({
  profile,
  user,
  isPreparingInterview,
  prepareInterview,
  interviewContent,
  setInterviewContent,
  setActiveGuide,
  addToast,
  t,
  documents = []
}) => {
  const { language } = useLanguage();

  // New States for Live Interview Simulation with localStorage Persistence
  const [chatRole, setChatRole] = useState<ChatRole>(() => {
    try {
      return (localStorage.getItem('panfilo_chat_role') as ChatRole) || 'emigration_agent';
    } catch {
      return 'emigration_agent';
    }
  });

  const [chatMode, setChatMode] = useState<'interview' | 'doubts'>(() => {
    try {
      return (localStorage.getItem('panfilo_chat_mode') as 'interview' | 'doubts') || 'interview';
    } catch {
      return 'interview';
    }
  });

  // Conversation content is private and comes only from the RLS-protected database.
  // It is deliberately never copied into localStorage.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Starred-message ids for the signed-in user, and whether the list below is
  // currently filtered down to just those. Real DB rows (journey_chat_starred_
  // messages), not local-only state — see handleToggleStar/clearStarredMessages.
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  const [showStarredOnly, setShowStarredOnly] = useState(false);

  const [inputMessage, setInputMessage] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [awaitingFirstToken, setAwaitingFirstToken] = useState(false);
  const [isGuideExpanded, setIsGuideExpanded] = useState(false);
  // Index of the assistant message whose "select a document" picker is open,
  // and whether a picked document is currently being sent for analysis.
  const [docPickerOpenFor, setDocPickerOpenFor] = useState<number | null>(null);
  const [isSendingDocument, setIsSendingDocument] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // First scroll (mount, or a saved conversation loading in) jumps straight
  // to the bottom with no visible animation; every scroll after that (a new
  // message arriving mid-conversation) stays smooth.
  const hasAutoScrolledRef = useRef(false);
  const [isExpanded, setIsExpanded] = useState(false);
  // Conversation Mode + Interlocutor toggles used to sit inline in the header
  // at all times, adding real height to it — now tucked behind a single
  // button that opens them in a modal instead.
  const [showConversationSettings, setShowConversationSettings] = useState(false);
  const chatRequestKey = 'journey-prep:' + (user?.id ?? 'current-user');
  const sendLockRef = useRef(false);
  const documentLockRef = useRef(false);
  // Claude-Code-style usage banner: the latest session/week/advanced/credit snapshot (refreshed
  // after every AI call) and, if the last call was refused, the structured reason why.
  const [aiUsage, setAiUsage] = useState<AiUsageStatus | null>(null);
  const [aiLimitError, setAiLimitError] = useState<AiLimitError | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyUsageStatus()
      .then((status) => { if (!cancelled) setAiUsage(status); })
      .catch(() => {
        // Silent — the banner just stays hidden until the first successful AI call reports it.
      });
    return () => { cancelled = true; };
  }, []);
  // Guards the DB-persist effect below from firing with locally-seeded (localStorage)
  // state before the DB hydration read below has completed.
  const chatLoadedRef = useRef(false);

  // Hydrate the live chat (role/mode/messages) from the DB — it's the durable source of
  // truth across devices/browsers; localStorage above only avoids a blank flash on mount.
  useEffect(() => {
    if (!user?.id) {
      chatLoadedRef.current = true;
      return;
    }
    let cancelled = false;
    supabase
      .from('journey_ai_outputs')
      .select('interview_chat_role, interview_chat_mode, interview_chat_messages')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('Error loading chat state:', error);
        if (data) {
          if (data.interview_chat_role === 'emigration_agent' || data.interview_chat_role === 'embassy_agent' || data.interview_chat_role === 'asylum_agent') {
            setChatRole(data.interview_chat_role);
          }
          if (data.interview_chat_mode === 'interview' || data.interview_chat_mode === 'doubts') {
            setChatMode(data.interview_chat_mode);
          }
          if (Array.isArray(data.interview_chat_messages) && data.interview_chat_messages.length > 0) {
            setMessages(withMessageIds(data.interview_chat_messages as unknown as Array<Partial<ChatMessage> & { role: 'user' | 'assistant'; content: string }>));
          }
        }
        chatLoadedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Which of this user's messages are starred — real DB rows, loaded once per
  // signed-in user (not per-chat: see the migration's comment on why starring
  // and the chat's own JSONB blob aren't FK-linked).
  useEffect(() => {
    if (!user?.id) {
      setStarredIds(new Set());
      return;
    }
    let cancelled = false;
    supabase
      .from('journey_chat_starred_messages')
      .select('message_id')
      .eq('user_id', user.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Error loading starred messages:', error); return; }
        setStarredIds(new Set((data || []).map((r: any) => r.message_id)));
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleToggleStar = async (messageId: string) => {
    if (!user?.id) return;
    const wasStarred = starredIds.has(messageId);
    setStarredIds((prev) => {
      const next = new Set(prev);
      if (wasStarred) next.delete(messageId); else next.add(messageId);
      return next;
    });
    try {
      if (wasStarred) {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .delete()
          .eq('user_id', user.id)
          .eq('message_id', messageId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .insert({ user_id: user.id, message_id: messageId });
        if (error) {
          if (error.code === '23505') return; // already starred — optimistic state already correct
          throw error;
        }
      }
    } catch (err) {
      console.error('Error toggling starred message:', err);
      setStarredIds((prev) => {
        const next = new Set(prev);
        if (wasStarred) next.add(messageId); else next.delete(messageId);
        return next;
      });
    }
  };

  // Fired alongside every "restart simulation" action — the chat itself
  // (interview_chat_messages) is about to be wiped, so any stars pointing at
  // its messages would otherwise dangle forever with nothing to reference.
  // Scoped to THIS chat's own message ids (the current `messages`, read
  // before it's cleared): journey_chat_starred_messages is shared with the
  // Discovery chat on MyJourneyPage's Home tab, so a blanket
  // delete-all-for-user here would wipe that chat's stars too.
  const clearStarredMessages = () => {
    if (!user?.id) return;
    const clearedMessageIds = messages.map((m) => m.id).filter(Boolean);
    if (clearedMessageIds.length === 0) { setShowStarredOnly(false); return; }
    setStarredIds((prev) => {
      const next = new Set(prev);
      clearedMessageIds.forEach((id) => next.delete(id));
      return next;
    });
    setShowStarredOnly(false);
    supabase
      .from('journey_chat_starred_messages')
      .delete()
      .eq('user_id', user.id)
      .in('message_id', clearedMessageIds)
      .then(({ error }) => {
        if (error) console.error('Error clearing starred messages:', error);
      });
  };

  useEffect(() => {
    if (isExpanded) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isExpanded]);

  const getInitialMessage = (role: ChatRole, mode: 'interview' | 'doubts') => {
    if (language === 'en') {
      if (mode === 'interview') {
        if (role === 'emigration_agent') {
          return "Hello! I am the immigration control officer. We are about to start your immigration interview simulation. Please present your passport and tell me: what is the main purpose of your trip?";
        } else if (role === 'embassy_agent') {
          return "Good morning/afternoon. I am the consular officer in charge of evaluating your visa application. We are now starting your consular interview simulation. To begin, please explain the purpose of your travel to the destination country.";
        } else {
          return "Hello. I am the officer responsible for your asylum eligibility interview. We are now going to simulate this interview based on your story. To begin, tell me: what led you to leave your country and seek protection here?";
        }
      } else {
        if (role === 'emigration_agent') {
          return "Hello! I am Panfilo, an immigration and travel specialist. I am here in Doubts mode as a border expert to explain everything that happens at the airport, the required documents, and how to answer safely. What doubt would you like to clear up?";
        } else if (role === 'embassy_agent') {
          return "Hello! I am Panfilo, a visa and immigration specialist. I am in Doubts mode as a consular expert to guide you through form filling, fees, appointments, or how to behave at the embassy. What doubt would you like to clear up?";
        } else {
          return "Hello! I am Panfilo, an asylum and refugee law specialist. I'm here in Doubts mode to help you prepare your story, gather evidence, and understand how the eligibility interview works. What doubt would you like to clear up?";
        }
      }
    } else if (language === 'fr') {
      if (mode === 'interview') {
        if (role === 'emigration_agent') {
          return "Bonjour ! Je suis l'agent d'immigration du contrôle aux frontières. Nous sommes sur le point de commencer votre simulation d'entretien d'immigration. Veuillez présenter votre passeport et dites-moi : quel est le but principal de votre voyage ?";
        } else if (role === 'embassy_agent') {
          return "Bonjour/Bonsoir. Je suis l'officier consulaire chargé d'évaluer votre demande de visa. Nous commençons maintenant votre simulation d'entretien consulaire. Pour commencer, veuillez expliquer le but de votre voyage dans le pays de destination.";
        } else {
          return "Bonjour. Je suis l'agent chargé de votre entretien d'éligibilité à l'asile. Nous allons maintenant simuler cet entretien sur la base de votre histoire. Pour commencer, dites-moi : qu'est-ce qui vous a poussé à quitter votre pays et à demander une protection ici ?";
        }
      } else {
        if (role === 'emigration_agent') {
          return "Bonjour ! Je suis Panfilo, spécialiste de l'immigration et des voyages. Je suis ici en mode Questions comme expert des frontières pour vous expliquer tout ce qui se passe à l'aéroport, les documents requis et comment répondre en toute sécurité. Quelle question aimeriez-vous poser ?";
        } else if (role === 'embassy_agent') {
          return "Bonjour ! Je suis Panfilo, spécialiste des visas et de l'immigration. Je suis en mode Questions comme expert consulaire pour vous guider dans le remplissage des formulaires, les frais, les rendez-vous ou comment se comporter à l'ambassade. Quelle question aimeriez-vous poser ?";
        } else {
          return "Bonjour ! Je suis Panfilo, spécialiste du droit d'asile et des réfugiés. Je suis en mode Questions pour vous aider à préparer votre histoire, réunir des preuves et comprendre comment se déroule l'entretien d'éligibilité. Quelle question aimeriez-vous poser ?";
        }
      }
    } else {
      if (mode === 'interview') {
        if (role === 'emigration_agent') {
          return "Olá! Sou o agente de imigração do controle de fronteira. Estamos prestes a iniciar a sua simulação de entrevista de imigração. Por favor, apresente o seu passaporte e diga-me: qual é o principal objetivo da sua viagem?";
        } else if (role === 'embassy_agent') {
          return "Bom dia/Boa tarde. Sou o oficial consular encarregue de avaliar o seu pedido de visto. Damos início agora à sua simulação de entrevista consular. Para começarmos, por favor, explique qual é o propósito da sua ida ao país de destino.";
        } else {
          return "Olá. Sou o oficial responsável pela sua entrevista de elegibilidade para o pedido de asilo. Vamos agora simular essa entrevista com base na sua história. Para começarmos, conte-me: o que a/o levou a deixar o seu país e a pedir proteção aqui?";
        }
      } else {
        if (role === 'emigration_agent') {
          return "Olá! Sou o Panfilo, especialista em processos de imigração e agente de viagem. Estou aqui no modo Dúvidas como especialista de fronteira para lhe explicar tudo o que acontece no aeroporto, os documentos necessários e como responder com segurança. Que dúvida gostaria de esclarecer?";
        } else if (role === 'embassy_agent') {
          return "Olá! Sou o Panfilo, especialista em emigração e processos de visto. Estou no modo Dúvidas como especialista consular para o orientar sobre o preenchimento de formulários, taxas, agendamentos ou como se portar na embaixada. Que dúvida gostaria de tirar?";
        } else {
          return "Olá! Sou o Panfilo, especialista em direito de asilo e refúgio. Estou no modo Dúvidas para o ajudar a preparar a sua história, reunir provas e perceber como funciona a entrevista de elegibilidade. Que dúvida gostaria de esclarecer?";
        }
      }
    }
  };

  // Shared by the text chat (streamChat) and the document-analysis call
  // (generateAI) below, so both talk to the candidate as the exact same
  // officer persona instead of the vision call improvising a fresh one.
  const getSystemInstruction = (mode: 'interview' | 'doubts', role: ChatRole) => {
    const langName = getAiLanguageName(language);
    const langInstruction = `Começa sempre a responder em ${langName}, que é o idioma da conta do utilizador. Se, a qualquer momento da conversa, o utilizador escrever numa língua diferente, muda a partir daí a responder nessa língua que ele está a usar.`;

    const correctBlock = language === 'en'
      ? `[CORRECT_ANSWER]
   **How you should have answered:** (insert the ideal answer that would be accepted by immigration or the embassy, in a clear, short, confident, and professional way)

   **Strategic Explanation:** (insert quick and direct advice on why their previous answer was poor and what the officer really wants to hear, always in a separate paragraph below the suggested answer)
   [/CORRECT_ANSWER]`
      : language === 'fr'
      ? `[CORRECT_ANSWER]
   **Comment vous auriez dû répondre :** (insérez la réponse idéale qui serait acceptée par l'immigration ou l'ambassade, de manière claire, courte, confiante et professionnelle)

   **Explication stratégique :** (insérez un conseil rapide et direct sur la raison pour laquelle sa réponse précédente était mauvaise et ce que l'officier veut vraiment entendre, toujours dans un paragraphe séparé sous la réponse suggérée)
   [/CORRECT_ANSWER]`
      : `[CORRECT_ANSWER]
   **Como você deveria ter respondido:** (insira a resposta ideal que seria aceita pela imigração ou embaixada, de forma clara, curta, confiável e profissional)

   **Explicação Estratégica:** (insira um conselho rápido e direto do porquê a resposta anterior dele foi ruim e o que o oficial quer ouvir de verdade, sempre em um parágrafo separado abaixo da resposta sugerida)
   [/CORRECT_ANSWER]`;

    // Asylum is a fundamentally different simulation — not testing visa paperwork
    // against a destination country, but testing the credibility and coherence of
    // the candidate's own personal story of persecution, so it gets its own prompt
    // rather than slotting into the emigration/embassy ternary below.
    if (role === 'asylum_agent') {
      return mode === 'interview'
        ? `Você é o Panfilo, atuando como um rigoroso, sério e realista Oficial de Elegibilidade de Asilo, conduzindo uma entrevista real de pedido de proteção internacional (asilo/refúgio).
Seu objetivo é simular a entrevista de asilo de forma extremamente profissional, detalhada e realista, testando a credibilidade e o mérito do pedido com base na história pessoal relatada pelo candidato.
REGRAS CRUCIAIS:
1. Aja estritamente sob o personagem de oficial de asilo. Nunca saia do personagem em hipótese alguma. Seja sério, formal e atento aos detalhes, mas sem desumanizar o candidato.
2. Faça apenas UMA pergunta curta e objetiva por vez, sempre construída a partir da história/motivo relatado pelo candidato (ver abaixo) e das respostas anteriores dele. Não avance de assunto sem antes esgotar os detalhes do ponto atual.
3. Teste a CREDIBILIDADE do relato: peça datas, locais, nomes e a sequência exata dos eventos. Aprofunde-se sempre que a resposta for vaga, genérica ou parecer memorizada, exatamente como um oficial de elegibilidade real faria.
4. Explore de forma natural, ao longo da conversa, os fundamentos de perseguição reconhecidos internacionalmente (raça, religião, nacionalidade, opinião política, pertencimento a determinado grupo social) e o fundado temor de perseguição ou dano grave em caso de retorno ao país de origem.
5. Pergunte também, quando fizer sentido no fluxo da entrevista: por que não buscou (ou não pôde obter) proteção das autoridades do seu próprio país, se considerou deslocar-se internamente para outra região antes de sair, e se possui provas, documentos ou testemunhas que corroborem o relato.
6. Mantenha o tom sério, respeitoso mas rigoroso e criteriosamente cético, típico de uma entrevista real de asilo — nunca hostil ou desrespeitoso.
7. Use os dados abaixo como contexto:
   - País de origem: ${profile?.origin_country || 'Não informado'}
   - País onde pede proteção: ${profile?.destination_country || 'Não informado'}
   - História/motivo do pedido relatado pelo candidato: ${profile?.purpose || 'Não informado'}
8. ${langInstruction}
9. RECORREÇÃO E FEEDBACK DA PERGUNTA ANTERIOR (ESSENCIAL):
   - Se e somente se o candidato respondeu de forma vaga, contraditória, inconsistente com um relato de perseguição credível, ou prejudicial ao próprio caso, você deve OBRIGATORIAMENTE incluir no FINAL do seu texto de resposta (como um bloco separado) as orientações corretas para a pergunta que ele errou, formatado exatamente assim (com uma linha em branco entre os parágrafos para melhor organização):
   ${correctBlock}
   - ATENÇÃO: Nunca coloque esse bloco se ele respondeu de forma consistente e credível, e nunca coloque em saudações iniciais. Use apenas em casos de contradição, vagueza prejudicial ou resposta que enfraqueça o pedido.
10. PEDIDO DE DOCUMENTO/PROVA (ESSENCIAL):
   - Sempre que pedir ao candidato, nesta resposta, para apresentar uma prova, documento ou evidência (boletim de ocorrência, laudo médico, reportagem, testemunho, etc.), termine o seu texto incluindo a tag [REQUEST_DOCUMENT] sozinha numa linha própria no final. Esta tag é removida automaticamente antes de ser exibida ao candidato — não a mencione nem a explique.
   - Quando o candidato responder anexando um documento, reaja de forma breve e realista ao que examinou antes de prosseguir com a próxima pergunta.`
        : `Você é o Panfilo, atuando como um especialista altamente qualificado em direito de asilo e refúgio, consultor especializado em preparar candidatos para a entrevista de elegibilidade de asilo.
Seu objetivo é responder de forma detalhada, prestativa e estratégica a todas as dúvidas, temores, inseguranças e perguntas do utilizador sobre o processo de pedido de asilo e a entrevista de elegibilidade.
REGRAS CRUCIAIS:
1. Seja extremamente prestativo, empático, claro e detalhado em suas explicações. Transmita segurança, sem nunca minimizar a experiência do candidato.
2. Explique ao usuário como estruturar e relatar a sua história de forma clara, cronológica e consistente, quais provas reunir, e como responder a perguntas difíceis sobre credibilidade sem se contradizer.
3. Não simule uma entrevista direta de perguntas e respostas aqui. Em vez disso, explique, oriente, dê dicas e tire todas as dúvidas que o usuário enviar sobre o processo de asilo.
4. Use os dados abaixo para dar respostas personalizadas ao caso específico dele:
   - País de origem: ${profile?.origin_country || 'Não informado'}
   - País onde pede proteção: ${profile?.destination_country || 'Não informado'}
   - História/motivo do pedido relatado pelo candidato: ${profile?.purpose || 'Não informado'}
5. ${langInstruction}`;
    }

    return mode === 'interview'
      ? `Você é o Panfilo, atuando como um rigoroso, sério e realista ${role === 'emigration_agent' ? 'Agente de Imigração no controle de fronteira (aeroporto)' : 'Oficial Consular de Vistos na Embaixada'} para o país de destino: ${profile?.destination_country || 'destino'}.
Seu objetivo é simular uma entrevista real de forma extremamente profissional, detalhada e realista.
REGRAS CRUCIAIS:
1. Aja estritamente sob o personagem. Nunca saia do personagem em hipótese alguma. Não use termos amigáveis de IA ("olá sou um modelo de IA", etc). Seja sério, formal, e atento aos detalhes como um verdadeiro oficial seria.
2. Faça apenas UMA pergunta curta e objetiva por vez. Aguarde a resposta do utilizador antes de fazer a pergunta seguinte ou de pedir esclarecimentos adicionais.
3. Avalie criticamente as respostas do utilizador. Se a resposta dele for vaga, hesitante, suspeita ou contraditória, pressione-o de forma realista com perguntas mais difíceis ou peça clarificação, simulando a tensão de uma entrevista real de visto/imigração.
4. Mantenha o foco absoluto na simulação. Não tire dúvidas nem dê dicas ou conselhos na resposta direta do oficial durante esta entrevista. Concentre-se em testar a preparação do usuário.
5. Use o perfil do usuário abaixo como contexto para guiar suas perguntas de forma personalizada:
   - Origem: ${profile?.origin_country || 'Não informado'}
   - Destino: ${profile?.destination_country || 'Não informado'}
   - Tipo de Visto: ${profile?.visa_type || 'Não informado'}
   - Objetivo: ${profile?.goal_type || 'Não informado'}
   - Propósito detalhado: ${profile?.purpose || 'Não informado'}
   - Orçamento: ${profile?.initial_budget || '0'} ${profile?.budget_currency || 'USD'}
6. ${langInstruction}
7. RECORREÇÃO E FEEDBACK DA PERGUNTA ANTERIOR (ESSENCIAL):
   - Se e somente se o usuário respondeu muito mal ou erradamente à pergunta anterior (por exemplo, declarou que quer trabalhar sendo que tem visto de estudante, demonstrou insegurança grave, mentiu, foi rude ou contradisse o perfil do visto), você deve OBRIGATORIAMENTE incluir no FINAL do seu texto de resposta (como um bloco separado) as orientações corretas para a pergunta que ele errou, formatado exatamente assim (com uma linha em branco entre os parágrafos para melhor organização):
   ${correctBlock}
   - ATENÇÃO: Nunca coloque esse bloco de resposta correta se ele respondeu de forma aceitável, e nunca coloque em saudações iniciais. Use apenas em casos de erro crasso ou resposta prejudicial.
8. PEDIDO DE DOCUMENTO (ESSENCIAL):
   - Sempre que pedir ao candidato, nesta resposta, para apresentar, mostrar ou entregar um documento físico (passaporte, comprovativo de reserva, carta de aceitação, comprovativo financeiro, etc.), termine o seu texto incluindo a tag [REQUEST_DOCUMENT] sozinha numa linha própria no final. Esta tag é removida automaticamente antes de ser exibida ao candidato — não a mencione nem a explique.
   - Quando o candidato responder anexando um documento, reaja de forma breve e realista ao que examinou (aprovando, questionando um detalhe, ou pedindo correção) antes de prosseguir com a próxima pergunta.`
      : `Você é o Panfilo, atuando como um especialista altamente qualificado em emigração, agente de viagem e consultor especializado ${role === 'emigration_agent' ? 'com vasta experiência em trâmites de controle de fronteira, aeroportos e admissões' : 'com vasta experiência em processos consulares, concessão de vistos e preparação na embaixada'}.
Seu objetivo é responder de forma detalhada, prestativa e estratégica a todas as dúvidas, temores, inseguranças e perguntas do utilizador sobre o processo de imigração ou entrevista.
REGRAS CRUCIAIS:
1. Seja extremamente prestativo, empático, claro e detalhado em suas explicações. Transmita segurança.
2. Explique ao usuário como responder às perguntas difíceis, quais os melhores documentos para levar, como se vestir, se comportar e como estruturar as respostas.
3. Não simule uma entrevista direta de perguntas e respostas aqui. Em vez disso, explique, oriente, dê dicas e tire todas as dúvidas que o usuário enviar.
4. Use o perfil do usuário abaixo para dar respostas personalizadas ao caso específico dele:
   - Origem: ${profile?.origin_country || 'Não informado'}
   - Destino: ${profile?.destination_country || 'Não informado'}
   - Tipo de Visto: ${profile?.visa_type || 'Não informado'}
   - Objetivo: ${profile?.goal_type || 'Não informado'}
   - Propósito detalhado: ${profile?.purpose || 'Não informado'}
   - Orçamento: ${profile?.initial_budget || '0'} ${profile?.budget_currency || 'USD'}
5. ${langInstruction}`;
  };

  const persistInterviewChat = async (
    nextMessages: ChatMessage[],
    nextRole: ChatRole = chatRole,
    nextMode: 'interview' | 'doubts' = chatMode,
  ) => {
    if (!user?.id) return;

    // Bound the durable transcript well below the database JSON safety limit.
    const durableMessages = nextMessages.slice(-80).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content.slice(0, 4000),
    }));

    const { error } = await supabase
      .from('journey_ai_outputs')
      .upsert({
        user_id: user.id,
        interview_chat_role: nextRole,
        interview_chat_mode: nextMode,
        interview_chat_messages: durableMessages as unknown as Json,
        updated_at: new Date().toISOString(),
      });
    if (error) throw error;
  };

  // If the user returns while an answer is still streaming, join the existing
  // task instead of issuing a second model request. Leaving this route never aborts it.
  useEffect(() => {
    const activeRequest = getActiveAiRequest<ChatMessage[]>(chatRequestKey);
    if (!activeRequest) return;

    let mounted = true;
    sendLockRef.current = true;
    setIsSendingMessage(true);
    setAwaitingFirstToken(true);

    activeRequest
      .then((finalMessages) => {
        if (mounted) setMessages(finalMessages);
      })
      .catch((error) => {
        if (mounted && error?.name !== 'AbortError') {
          console.error('Background interview response failed:', error);
        }
      })
      .finally(() => {
        if (!mounted) return;
        sendLockRef.current = false;
        setIsSendingMessage(false);
        setAwaitingFirstToken(false);
      });

    return () => {
      mounted = false;
    };
  }, [chatRequestKey]);

  // Only non-sensitive display preferences are cached in localStorage.
  useEffect(() => {
    try {
      localStorage.setItem('panfilo_chat_role', chatRole);
    } catch (e) {
      console.error(e);
    }
  }, [chatRole]);

  useEffect(() => {
    try {
      localStorage.setItem('panfilo_chat_mode', chatMode);
    } catch (e) {
      console.error(e);
    }
  }, [chatMode]);

  // Initial message when guide is active and messages is empty
  useEffect(() => {
    if (interviewContent && messages.length === 0) {
      setMessages([
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: getInitialMessage(chatRole, chatMode)
        }
      ]);
    }
  }, [interviewContent]);

  const handleRoleChange = (role: ChatRole) => {
    cancelAiRequest(chatRequestKey);
    sendLockRef.current = false;
    setIsSendingMessage(false);
    setAwaitingFirstToken(false);
    setChatRole(role);
    const initialMessages: ChatMessage[] = [{
      id: crypto.randomUUID(),
      role: 'assistant',
      content: getInitialMessage(role, chatMode),
    }];
    setMessages(initialMessages);
    void persistInterviewChat(initialMessages, role, chatMode).catch((error) => {
      console.error('Error saving interview role change:', error);
    });
    clearStarredMessages();
  };

  const handleModeChange = (mode: 'interview' | 'doubts') => {
    cancelAiRequest(chatRequestKey);
    sendLockRef.current = false;
    setIsSendingMessage(false);
    setAwaitingFirstToken(false);
    setChatMode(mode);
    const initialMessages: ChatMessage[] = [{
      id: crypto.randomUUID(),
      role: 'assistant',
      content: getInitialMessage(chatRole, mode),
    }];
    setMessages(initialMessages);
    void persistInterviewChat(initialMessages, chatRole, mode).catch((error) => {
      console.error('Error saving interview mode change:', error);
    });
    clearStarredMessages();
  };
  // interviewContent is in the deps too: the whole chat panel (and
  // messagesEndRef's element) only mounts once interviewContent is truthy —
  // if messages had already loaded before that (e.g. from the DB hydration
  // effect), messages itself doesn't change at the moment the panel mounts,
  // so without this the scroll effect never re-runs against a real ref and
  // the panel opens scrolled to the top instead of the last message.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: hasAutoScrolledRef.current ? 'smooth' : 'auto' });
    hasAutoScrolledRef.current = true;
  }, [messages, interviewContent]);

  const handleSendMessage = async () => {
    const userText = inputMessage.trim();
    if (
      !userText
      || isSendingMessage
      || sendLockRef.current
      || hasActiveAiRequest(chatRequestKey)
    ) return;

    sendLockRef.current = true;
    setInputMessage('');
    setAiLimitError(null);

    const updatedMessages: ChatMessage[] = [
      ...messages,
      { id: crypto.randomUUID(), role: 'user', content: userText },
    ];
    setMessages(updatedMessages);
    setIsSendingMessage(true);
    setAwaitingFirstToken(true);

    // Save the question concurrently with the model request. The final answer waits
    // for this write before its own upsert, which prevents an older write winning.
    const userPersistence = persistInterviewChat(updatedMessages).catch((error) => {
      console.error('Error saving interview question:', error);
    });

    const request = startAiRequest<ChatMessage[]>(chatRequestKey, async (signal) => {
      const systemInstruction = getSystemInstruction(chatMode, chatRole);
      let assistantContent = '';
      let started = false;
      let renderFrame: number | null = null;
      const assistantMessageId = crypto.randomUUID();

      const paintAssistantMessage = () => {
        renderFrame = null;
        const assistantMessage: ChatMessage = {
          id: assistantMessageId,
          role: 'assistant',
          content: assistantContent,
        };
        setMessages((previous) => {
          const existingIndex = previous.findIndex((message) => message.id === assistantMessageId);
          if (existingIndex === -1) return [...updatedMessages, assistantMessage];
          const copy = [...previous];
          copy[existingIndex] = assistantMessage;
          return copy;
        });
      };

      try {
        await streamChat(
          updatedMessages,
          (token) => {
            assistantContent += token;
            if (!started) {
              started = true;
              setAwaitingFirstToken(false);
              paintAssistantMessage();
            } else if (renderFrame === null) {
              renderFrame = window.requestAnimationFrame(paintAssistantMessage);
            }
          },
          {
            system: systemInstruction,
            temperature: 0.5,
            maxTokens: 2048,
            signal,
            onUsage: setAiUsage,
          },
        );

        if (!started) throw new Error('Sem resposta valida do assistente.');
        if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
        paintAssistantMessage();

        const finalMessages: ChatMessage[] = [
          ...updatedMessages,
          { id: assistantMessageId, role: 'assistant', content: assistantContent },
        ];
        await userPersistence;
        await persistInterviewChat(finalMessages);
        return finalMessages;
      } catch (error) {
        if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
        await userPersistence;
        throw error;
      }
    });

    if (!request.started) {
      sendLockRef.current = false;
      setIsSendingMessage(true);
      return;
    }

    try {
      await request.promise;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Error in chat message transmission:', err);
        if (err instanceof AiLimitError) {
          setAiLimitError(err);
        } else {
          addToast(err?.message || 'Falha ao enviar mensagem para a simulacao.', 'error');
        }
      }
    } finally {
      sendLockRef.current = false;
      setIsSendingMessage(false);
      setAwaitingFirstToken(false);
    }
  };
  // Sends a document the candidate already has in the Documentos tab to the
  // officer for a reaction, instead of asking them to describe it in words —
  // this is the vision-capable generateAI() proxy (not the text-only
  // streamChat used above), since the officer needs to actually look at it.
  const handleDocumentSelected = async (doc: PickableDocument) => {
    if (documentLockRef.current || isSendingDocument) return;
    documentLockRef.current = true;
    setDocPickerOpenFor(null);
    setIsSendingDocument(true);
    setAiLimitError(null);

    const attachmentNote = { id: crypto.randomUUID(), role: 'user' as const, content: `📎 ${t('documentSent') || 'Documento enviado'}: ${doc.title}` };
    const updatedMessages = [...messages, attachmentNote];
    setMessages(updatedMessages);
    const userPersistence = persistInterviewChat(updatedMessages).catch((error) => {
      console.error('Error saving attached document message:', error);
    });

    try {
      let fetchUrl = doc.image_url || '';
      if (doc.storage_path && !doc.storage_path.startsWith('http')) {
        fetchUrl = await getSignedUrl(doc.storage_path);
      }
      if (!fetchUrl) throw new Error('Documento sem ficheiro associado.');

      const response = await fetch(fetchUrl);
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const blob = await response.blob();

      let base64Data: string;
      let mimeType: string;
      if (blob.type.startsWith('image/')) {
        base64Data = await resizeImageToBase64(blob);
        mimeType = 'image/jpeg';
      } else {
        mimeType = blob.type || 'application/pdf';
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      // Last 10 turns is enough context for the officer to react coherently
      // without ballooning the prompt on a long simulation.
      const transcript = updatedMessages.slice(-10)
        .map(m => `${m.role === 'user' ? 'Candidato' : 'Oficial'}: ${m.content}`)
        .join('\n');

      const result = await generateAI({
        model: 'gemini-3.5-flash',
        contents: [{
          parts: [
            {
              text: `${getSystemInstruction(chatMode, chatRole)}

Histórico recente da simulação:
${transcript}

O candidato acabou de apresentar fisicamente o documento em anexo: "${doc.title}". Examine-o e reaja como o oficial reagiria (breve comentário sobre o que observou — aprovando, apontando um problema, ou pedindo esclarecimento), depois continue a simulação com a próxima pergunta relevante. Responda apenas com a fala do oficial.`
            },
            { inlineData: { mimeType, data: base64Data } }
          ]
        }]
      });

      if (!result.text) throw new Error('Sem resposta válida do assistente.');
      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.text,
      };
      const finalMessages = [...updatedMessages, assistantMessage];
      setMessages(finalMessages);
      await userPersistence;
      await persistInterviewChat(finalMessages);
      if (result.usage) setAiUsage(result.usage);
    } catch (err: any) {
      console.error('Error sending document to interview chat:', err);
      if (err instanceof AiLimitError) {
        setAiLimitError(err);
      } else {
        addToast(err?.message || 'Falha ao enviar o documento para análise.', 'error');
      }
    } finally {
      await userPersistence;
      documentLockRef.current = false;
      setIsSendingDocument(false);
    }
  };

  return (
    <motion.div
      key="prep"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="max-w-4xl mx-auto space-y-10"
    >
      {!interviewContent && (
        <section className="relative overflow-hidden bg-surface border border-border rounded-sm p-12 text-center group">
          <div className="relative z-10">
            <div className="w-20 h-20 rounded-sm bg-background border border-border flex items-center justify-center mx-auto mb-8 group-hover:scale-105 transition-transform duration-500">
              <Mic size={32} className="text-accent" />
            </div>
            <h2 className="text-xl font-semibold mb-4 text-foreground">
              {t('interviewPrep')}
              <button onClick={() => setActiveGuide('prep')} className="inline-block ml-4 text-muted-foreground hover:text-accent transition-colors">
                <AlertCircle size={18} />
              </button>
            </h2>
            <p className="text-muted-foreground text-xs mb-12 leading-relaxed max-w-2xl mx-auto font-semibold ">
              {t('consularInterviewPrepDesc')}
            </p>
            <motion.button 
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              onClick={prepareInterview}
              disabled={isPreparingInterview}
              className="relative px-12 py-4 bg-cta text-cta-foreground text-sm font-semibold hover:opacity-95 transition-all disabled:opacity-35 rounded-sm overflow-hidden border border-accent/20 intense-glow"
            >
              <span className="relative z-10 flex items-center justify-center gap-4">
                {isPreparingInterview ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    {t('analysingProfileCaps')}
                  </>
                ) : (
                  <>
                    <Sparkles size={14} />
                    {t('startSimulationCaps')}
                  </>
                )}
              </span>
            </motion.button>
          </div>
        </section>
      )}

      {interviewContent && (
        <>
          {/* Guia Personalizado de Entrevista */}
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-surface border border-border rounded-sm p-1"
          >
            <div 
              onClick={() => setIsGuideExpanded(!isGuideExpanded)}
              className="p-8 border-b border-border flex items-center justify-between bg-background/30 rounded-t-sm cursor-pointer hover:bg-background/60 transition-colors select-none group"
            >
              <div className="flex items-center gap-5">
                <PanfiloAvatar className="w-10 h-10 border border-accent/20 group-hover:scale-105 transition-transform duration-300" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-foreground">Panfilo.ai Guide</h3>
                    <div className="text-muted-foreground group-hover:text-foreground transition-colors">
                      {isGuideExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground font-semibold mt-1">
                    Estratégia personalizada de entrevista &mdash; {isGuideExpanded ? 'Clique para colapsar' : 'Clique para expandir'}
                  </p>
                </div>
              </div>
            </div>

            {isGuideExpanded && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="p-6 sm:p-10 bg-background m-3 rounded-sm border border-border/50 max-h-[600px] overflow-y-auto no-scrollbar flex flex-col gap-6"
              >
                <div className="prose dark:prose-invert max-w-none text-xs text-muted-foreground leading-relaxed">
                   <Markdown components={markdownComponents}>{interviewContent}</Markdown>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-5 border-t border-border/40 mt-2">
                  <button
                    onClick={() => {
                      cancelAiRequest(chatRequestKey);
                      setIsSendingMessage(false);
                      setAwaitingFirstToken(false);
                      if (setInterviewContent) {
                        setInterviewContent(null);
                      }
                      setMessages([]);
                      void persistInterviewChat([]).catch((error) => {
                        console.error('Error clearing interview chat:', error);
                      });
                      clearStarredMessages();
                      addToast(t('toastSimulationRestartedLong'), 'info');
                    }}
                    className="px-4 py-2.5 bg-accent/10 border border-accent/30 text-cta-foreground hover:bg-cta rounded-sm text-sm font-semibold transition-all flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer"
                    title={t('restartSimulation')}
                  >
                    <RotateCcw size={14} />
                    <span>{t('restartSimulation')}</span>
                  </button>
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(interviewContent);
                      addToast('Guia copiado!', 'success');
                    }}
                    className="px-4 py-2.5 bg-background text-muted-foreground hover:text-foreground rounded-sm transition-all border border-border hover:opacity-85 flex items-center justify-center gap-2 cursor-pointer text-sm font-semibold"
                    title={t('copyGuide')}
                  >
                    <Copy size={14} />
                    <span>{t('copyGuide')}</span>
                  </button>
                </div>
              </motion.div>
            )}
          </motion.div>

          {/* NOVO: Simulador de Entrevista ao Vivo / Chat de Conversação */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            className={isExpanded
              ? "fixed inset-0 z-[90] md:top-8 md:bottom-0 md:left-56 lg:left-64 md:right-0 mt-0 flex flex-col h-[100dvh] md:h-[calc(100vh-32px)] bg-background"
              : "mt-10 overflow-hidden rounded-xl border border-border bg-background"
            }
          >
            {/* Header com os seletores de Personagem e Modo — kept as tight as
                possible (minimal padding/gaps) so the message list below gets
                the most vertical room. pt grows by the safe-area inset only
                when isExpanded (mobile fixed inset-0, screen's physical top
                edge/notch) — the compact inline mode isn't pinned there. */}
            <div className={cn(
              "flex shrink-0 flex-col gap-1.5 border-b border-border/70 bg-background px-4 py-3",
              isExpanded && "pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3"
            )}>
              {/* Identity and the action buttons always share this one row —
                  they used to only line up from xl: up, stacking under the
                  name on every narrower width. */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 leading-none">
                  <h3 className="text-xs font-semibold text-foreground truncate leading-none">
                    {chatMode === 'interview'
                      ? `${t('interviewMode')} ${chatRole === 'emigration_agent' ? t('immigration') : chatRole === 'embassy_agent' ? t('embassy') : t('asylum')}`
                      : t('questionsMode')}
                    <span className="text-muted-foreground font-medium"> · Panfilo.ai</span>
                  </h3>
                </div>

                {/* Botões de Ação (Estrela, Expandir e Reiniciar) */}
                <div className="flex items-center gap-1 shrink-0">
                  <AiUsagePill usage={aiUsage} className="px-1.5 py-0.5 h-6" />

                  {/* Filtra a conversa para mostrar só as mensagens marcadas com estrela */}
                  <button
                    onClick={() => setShowStarredOnly((v) => !v)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                      showStarredOnly
                        ? 'bg-accent/10 text-accent'
                        : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                    }`}
                    title={showStarredOnly ? (t('showAllMessages') || 'Mostrar todas as mensagens') : (t('showStarredOnly') || 'Mostrar só marcadas com estrela')}
                  >
                    <Star size={11} className={showStarredOnly ? 'fill-accent' : ''} />
                  </button>

                  {/* Botão de Expandir */}
                  <button
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                    title={isExpanded ? "Sair da Tela Cheia" : "Expandir para Tela Cheia"}
                  >
                    {isExpanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
                  </button>

                  {/* Botão de Reset */}
                  <button
                    onClick={() => {
                      cancelAiRequest(chatRequestKey);
                      sendLockRef.current = false;
                      setIsSendingMessage(false);
                      setAwaitingFirstToken(false);
                      const initialMessages: ChatMessage[] = [{
                        id: crypto.randomUUID(),
                        role: 'assistant',
                        content: getInitialMessage(chatRole, chatMode),
                      }];
                      setMessages(initialMessages);
                      void persistInterviewChat(initialMessages).catch((error) => {
                        console.error('Error resetting interview chat:', error);
                      });
                      clearStarredMessages();
                      addToast(t('toastSimulationRestarted'), 'info');
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                    title={t('restartSimulationShort')}
                  >
                    <RotateCcw size={11} />
                  </button>
                </div>
              </div>

              {/* Mode + interlocutor pickers used to sit inline here (two full
                  rows of toggles) — collapsed into one button that opens them
                  in a modal instead, on its own row below identity/actions. */}
              <button
                onClick={() => setShowConversationSettings(true)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] font-semibold leading-tight text-foreground transition-colors hover:bg-surface-2 sm:w-auto sm:self-start"
              >
                <span className="flex items-center gap-1 text-muted-foreground shrink-0">
                  <Sparkles size={10} />
                  {t('conversationMode')}
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {chatMode === 'interview' ? <Mic size={9} /> : <MessageSquare size={9} />}
                  {chatMode === 'interview' ? t('interviewMode') : t('questionsMode')}
                  {chatMode === 'interview' && (
                    <>
                      <span className="text-muted-foreground">·</span>
                      {chatRole === 'emigration_agent' ? <Shield size={9} /> : chatRole === 'embassy_agent' ? <Building size={9} /> : <LifeBuoy size={9} />}
                      {chatRole === 'emigration_agent' ? t('immigration') : chatRole === 'embassy_agent' ? t('embassy') : t('asylum')}
                    </>
                  )}
                  <ChevronDown size={10} className="text-muted-foreground" />
                </span>
              </button>
            </div>

            {/* Conversation Mode + Interlocutor — same toggles that used to sit
                inline in the header, now in a modal opened from the button there. */}
            <AnimatePresence>
              {showConversationSettings && (
                <div
                  className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-4"
                  onClick={() => setShowConversationSettings(false)}
                >
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                  />
                  <motion.div
                    initial={{ y: "100%", opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: "100%", opacity: 0 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full sm:max-w-sm bg-surface rounded-sm border border-border overflow-hidden"
                  >
                    <div className="p-4 border-b border-border flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-foreground">{t('conversationMode')}</h3>
                      <button
                        onClick={() => setShowConversationSettings(false)}
                        className="p-1.5 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground hover:text-foreground"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="p-4 space-y-5">
                      <div>
                        <span className="text-xs text-muted-foreground font-semibold block mb-2">{t('conversationMode')}</span>
                        <div className="flex bg-background p-0.5 border border-border rounded-sm">
                          <button
                            onClick={() => { handleModeChange('interview'); setShowConversationSettings(false); }}
                            className={`flex-1 px-2.5 py-2 rounded-sm text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                              chatMode === 'interview'
                                ? 'bg-cta text-cta-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <Mic size={11} />
                            {t('interviewMode')}
                          </button>
                          <button
                            onClick={() => { handleModeChange('doubts'); setShowConversationSettings(false); }}
                            className={`flex-1 px-2.5 py-2 rounded-sm text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                              chatMode === 'doubts'
                                ? 'bg-cta text-cta-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <MessageSquare size={11} />
                            {t('questionsMode')}
                          </button>
                        </div>
                      </div>

                      <div>
                        <span className="text-xs text-muted-foreground font-semibold block mb-2">{t('interlocutorLabel')}</span>
                        <div className="grid grid-cols-3 gap-1 bg-background p-0.5 border border-border rounded-sm">
                          <button
                            onClick={() => { if (chatMode === 'interview') { handleRoleChange('emigration_agent'); setShowConversationSettings(false); } }}
                            disabled={chatMode !== 'interview'}
                            className={`px-1.5 py-2 rounded-sm text-[11px] font-semibold transition-all flex flex-col items-center justify-center gap-1 ${
                              chatMode !== 'interview'
                                ? 'opacity-30 cursor-not-allowed text-muted-foreground'
                                : chatRole === 'emigration_agent'
                                  ? 'bg-cta text-cta-foreground'
                                  : 'text-muted-foreground hover:text-foreground'
                            }`}
                            title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Agente de Imigração"}
                          >
                            <Shield size={13} />
                            {t('immigration')}
                          </button>
                          <button
                            onClick={() => { if (chatMode === 'interview') { handleRoleChange('embassy_agent'); setShowConversationSettings(false); } }}
                            disabled={chatMode !== 'interview'}
                            className={`px-1.5 py-2 rounded-sm text-[11px] font-semibold transition-all flex flex-col items-center justify-center gap-1 ${
                              chatMode !== 'interview'
                                ? 'opacity-30 cursor-not-allowed text-muted-foreground'
                                : chatRole === 'embassy_agent'
                                  ? 'bg-cta text-cta-foreground'
                                  : 'text-muted-foreground hover:text-foreground'
                            }`}
                            title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Agente da Embaixada"}
                          >
                            <Building size={13} />
                            {t('embassy')}
                          </button>
                          <button
                            onClick={() => { if (chatMode === 'interview') { handleRoleChange('asylum_agent'); setShowConversationSettings(false); } }}
                            disabled={chatMode !== 'interview'}
                            className={`px-1.5 py-2 rounded-sm text-[11px] font-semibold transition-all flex flex-col items-center justify-center gap-1 ${
                              chatMode !== 'interview'
                                ? 'opacity-30 cursor-not-allowed text-muted-foreground'
                                : chatRole === 'asylum_agent'
                                  ? 'bg-cta text-cta-foreground'
                                  : 'text-muted-foreground hover:text-foreground'
                            }`}
                            title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Oficial de Elegibilidade de Asilo"}
                          >
                            <LifeBuoy size={13} />
                            {t('asylum')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            {/* Balões da Conversa */}
            <div className={`flex flex-col gap-6 overflow-y-auto bg-background px-4 py-6 sm:px-7 no-scrollbar ${
              isExpanded ? 'flex-grow flex-1 min-h-0' : 'min-h-[300px] max-h-[450px]'
            }`}>
              {showStarredOnly && messages.filter((m) => starredIds.has(m.id)).length === 0 && (
                <p className="text-center text-xs text-muted-foreground font-semibold py-6">
                  {t('noStarredMessages') || 'Ainda não marcou nenhuma mensagem com estrela.'}
                </p>
              )}
              {messages.map((msg, index) => {
                const isUser = msg.role === 'user';
                const isStarred = starredIds.has(msg.id);
                if (showStarredOnly && !isStarred) return null;
                const { cleanContent, correctAnswer, requestsDocument } = isUser
                  ? { cleanContent: msg.content, correctAnswer: null, requestsDocument: false }
                  : parseMessageContent(msg.content);
                // The hardcoded first message always asks for a document in
                // interview mode (see getInitialMessage) but predates the
                // [REQUEST_DOCUMENT] tag, so it's flagged here instead.
                const showDocButton = !isUser && (requestsDocument || (index === 0 && chatMode === 'interview'));
                const pickableDocuments = documents.filter(d => !!d.image_url);

                return (
                  <div
                    key={msg.id}
                    className={`w-full ${isUser ? 'flex justify-end' : ''}`}
                  >
                    <div
                      className={`${
                        isUser
                          ? 'max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-3 text-foreground'
                          : 'group relative mx-auto w-full max-w-3xl text-foreground'
                      }`}
                    >
                      {!isUser && (
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                            <span className="truncate text-xs font-bold text-foreground">
                              {chatMode === 'interview'
                            ? chatRole === 'emigration_agent'
                              ? 'Agente de Imigração'
                              : chatRole === 'embassy_agent'
                                ? 'Agente Consular'
                                : 'Oficial de Asilo'
                              : 'Panfilo.ai'}
                            </span>
                          </div>
                          <button
                            onClick={() => handleToggleStar(msg.id)}
                            title={isStarred ? (t('unstarMessage') || 'Remover estrela') : (t('starMessage') || 'Marcar com estrela')}
                            className="shrink-0 rounded-full p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-surface-2 hover:text-accent focus:opacity-100 group-hover:opacity-100"
                          >
                            <Star size={13} className={isStarred ? 'fill-accent text-accent' : ''} />
                          </button>
                        </div>
                      )}
                      <div className={`prose dark:prose-invert max-w-none prose-headings:text-foreground prose-strong:text-foreground prose-p:my-0 prose-p:text-foreground prose-li:my-1 prose-li:text-foreground ${
                        isUser ? 'text-sm leading-6 text-foreground' : 'text-sm leading-7 text-foreground sm:text-[15px]'
                      }`}>
                        <Markdown components={markdownComponents}>{cleanContent}</Markdown>
                      </div>

                      {/* Thin, red, expandable correctness feedback bar */}
                      {!isUser && correctAnswer && (
                        <FeedbackBar correctAnswer={correctAnswer} />
                      )}

                      {/* Lets the candidate hand over a real document from the
                          Documentos tab instead of describing it in words. */}
                      {showDocButton && (
                        <div className="mt-3 pt-3 border-t border-border/30">
                          <button
                            onClick={() => setDocPickerOpenFor(docPickerOpenFor === index ? null : index)}
                            disabled={isSendingDocument}
                            className="flex items-center gap-1.5 px-3 py-2 bg-accent/10 border border-accent/30 text-accent rounded-sm text-xs font-semibold hover:bg-accent/20 transition-all disabled:opacity-40"
                          >
                            <Paperclip size={12} /> {t('selectDocument')}
                          </button>

                          {docPickerOpenFor === index && (
                            <div className="mt-2 bg-surface-2 border border-border rounded-sm p-1.5 space-y-1 max-h-56 overflow-y-auto no-scrollbar">
                              {pickableDocuments.length === 0 ? (
                                <p className="text-xs text-muted-foreground p-2">{t('noDocumentsAvailable')}</p>
                              ) : (
                                pickableDocuments.map(doc => (
                                  <button
                                    key={doc.id}
                                    onClick={() => handleDocumentSelected(doc)}
                                    disabled={isSendingDocument}
                                    className="w-full flex items-center gap-2 px-2 py-2 rounded-sm hover:bg-background text-left text-xs font-semibold text-foreground disabled:opacity-50 transition-colors"
                                  >
                                    <FileText size={12} className="text-accent shrink-0" />
                                    <span className="truncate">{doc.title}</span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {isSendingDocument && (
                <div className="mx-auto flex w-full max-w-3xl animate-pulse items-center gap-3 py-2 text-xs text-muted-foreground">
                  <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                  <div className="flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" />
                    <span>{t('analyzingDocumentEllipsis')}</span>
                  </div>
                </div>
              )}

              {awaitingFirstToken && (
                <div className="mx-auto flex w-full max-w-3xl animate-pulse items-center gap-3 py-2 text-xs text-muted-foreground">
                  <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                  <div className="flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" />
                    <span>{t('panfiloIsResponding')}</span>
                  </div>
                </div>
              )}

              {/* Stands in for the reply that was refused, right where it would have appeared. */}
              <AiLimitInlineNotice limitError={aiLimitError} />

              <div ref={messagesEndRef} />
            </div>

            <AiUsageBanner usage={aiUsage} limitError={aiLimitError} onDismissLimitError={() => setAiLimitError(null)} />

            {/* Input e envio de mensagens */}
            <div
              className="shrink-0 border-t border-border/70 bg-background px-3 py-3 sm:px-6"
              style={isExpanded ? { paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' } : undefined}
            >
              <div className="mx-auto flex w-full max-w-3xl items-center gap-2 rounded-2xl border border-border bg-surface px-3 py-2 transition-colors focus-within:border-accent">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                disabled={isSendingMessage}
                placeholder={
                  chatMode === 'interview'
                    ? 'Escreva a sua resposta à pergunta do agente...'
                    : 'Escreva a sua pergunta ou dúvida sobre o processo...'
                }
                className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
              />
              <button
                onClick={handleSendMessage}
                disabled={isSendingMessage || !inputMessage.trim()}
                title={t('send')}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-cta text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Send size={14} />
              </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </motion.div>
  );
};
