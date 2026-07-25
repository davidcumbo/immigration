import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, X, Send, RefreshCw, Bot, User, ShieldAlert } from 'lucide-react';
import Markdown from 'react-markdown';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { streamChat, ChatMessage } from '../lib/aiClient';

const STORAGE_KEY = 'immigration_chat_widget_messages';

const markdownComponents = {
  p: ({ node, ...props }: any) => <p className="mb-2 last:mb-0" {...props} />,
  strong: ({ node, ...props }: any) => <strong className="font-bold text-foreground" {...props} />,
  ul: ({ node, ...props }: any) => <ul className="list-disc pl-4 mb-2" {...props} />,
  ol: ({ node, ...props }: any) => <ol className="list-decimal pl-4 mb-2" {...props} />,
  li: ({ node, ...props }: any) => <li className="mb-1" {...props} />,
};

function useWidgetText(language: 'en' | 'pt' | 'fr' | 'es') {
  if (language === 'en') {
    return {
      title: 'Immigration Assistant',
      subtitle: 'Ask about visas, the platform, or your journey',
      disclaimer: 'This AI assistant provides general information, not legal advice. Consult a qualified immigration attorney for specific guidance.',
      placeholder: 'Type your message…',
      empty: "Hi! I'm the Immigration assistant. How can I help today?",
      typing: 'Typing…',
      reset: 'Reset conversation',
      noResponse: 'No valid response from the assistant.',
      close: 'Close',
      open: 'Open assistant',
    };
  }
  if (language === 'fr') {
    return {
      title: 'Assistant Immigration',
      subtitle: 'Posez vos questions sur les visas, la plateforme ou votre parcours',
      disclaimer: "Cet assistant IA fournit des informations générales, pas un avis juridique. Consultez un avocat spécialisé en immigration pour un conseil précis.",
      placeholder: 'Écrivez votre message…',
      empty: "Bonjour ! Je suis l'assistant Immigration. Comment puis-je vous aider aujourd'hui ?",
      typing: "En train d'écrire…",
      reset: 'Réinitialiser la conversation',
      noResponse: "Pas de réponse valide de l'assistant.",
      close: 'Fermer',
      open: "Ouvrir l'assistant",
    };
  }
  if (language === 'es') {
    return {
      title: 'Asistente Immigration',
      subtitle: 'Pregunta sobre visados, la plataforma o tu viaje',
      disclaimer: 'Este asistente de IA proporciona información general, no asesoría legal. Consulta a un abogado de inmigración calificado para orientación específica.',
      placeholder: 'Escribe tu mensaje…',
      empty: '¡Hola! Soy el asistente de Immigration. ¿Cómo puedo ayudarte hoy?',
      typing: 'Escribiendo…',
      reset: 'Reiniciar conversación',
      noResponse: 'No hay una respuesta válida del asistente.',
      close: 'Cerrar',
      open: 'Abrir asistente',
    };
  }
  return {
    title: 'Assistente Immigration',
    subtitle: 'Pergunta sobre vistos, a plataforma ou a tua jornada',
    disclaimer: 'Este assistente de IA fornece informações gerais, não aconselhamento jurídico. Consulta um advogado de imigração qualificado para orientação específica.',
    placeholder: 'Escreve a tua mensagem…',
    empty: 'Olá! Sou o assistente da Immigration. Como posso ajudar-te hoje?',
    typing: 'A escrever…',
    reset: 'Reiniciar conversa',
    noResponse: 'Sem resposta válida do assistente.',
    close: 'Fechar',
    open: 'Abrir assistente',
  };
}

export function ChatWidget() {
  const { language } = useLanguage();
  const { addToast } = useToast();
  const t = useWidgetText(language);

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [awaitingFirstToken, setAwaitingFirstToken] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      if (messages.length > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // localStorage may be unavailable (private browsing); conversation just won't persist.
    }
  }, [messages]);

  useEffect(() => {
    if (isOpen) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen, awaitingFirstToken]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isSending) return;

    setInput('');
    const updated: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(updated);
    setIsSending(true);
    setAwaitingFirstToken(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let assistantContent = '';
    let started = false;

    try {
      await streamChat(
        updated,
        (token) => {
          assistantContent += token;
          if (!started) {
            started = true;
            setAwaitingFirstToken(false);
            setMessages((prev) => [...prev, { role: 'assistant', content: assistantContent }]);
          } else {
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = { role: 'assistant', content: assistantContent };
              return copy;
            });
          }
        },
        { signal: controller.signal }
      );

      if (!started) throw new Error(t.noResponse);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        addToast(err?.message || t.noResponse, 'error');
      }
    } finally {
      setIsSending(false);
      setAwaitingFirstToken(false);
      abortRef.current = null;
    }
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setMessages([]);
    setIsSending(false);
    setAwaitingFirstToken(false);
  };

  return (
    <>
      <button
        onClick={() => setIsOpen((v) => !v)}
        aria-label={isOpen ? t.close : t.open}
        className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-[60] w-12 h-12 rounded-full bg-accent text-accent-foreground flex items-center justify-center shadow-lg shadow-accent/25 hover:opacity-90 transition-all active:scale-95"
      >
        {isOpen ? <X size={20} /> : <MessageCircle size={20} />}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.15 }}
            className="fixed bottom-36 md:bottom-24 right-4 md:right-6 z-[60] w-[calc(100vw-2rem)] sm:w-96 h-[70vh] max-h-[560px] bg-surface border border-border rounded-sm shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 border-b border-border bg-background/40 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center text-accent shrink-0">
                  <Bot size={16} />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-foreground">{t.title}</h3>
                  <p className="text-xs text-muted-foreground font-semibold mt-0.5">{t.subtitle}</p>
                </div>
              </div>
              <button
                onClick={handleReset}
                title={t.reset}
                className="p-2 text-muted-foreground hover:text-foreground transition-colors"
              >
                <RefreshCw size={14} />
              </button>
            </div>

            {/* Disclaimer */}
            <div className="px-4 py-2 border-b border-border bg-accent/5 flex items-start gap-2 shrink-0">
              <ShieldAlert size={12} className="text-accent mt-0.5 shrink-0" />
              <p className="text-xs text-muted-foreground leading-relaxed">{t.disclaimer}</p>
            </div>

            {/* Messages */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 no-scrollbar">
              {messages.length === 0 && (
                <div className="flex gap-3 max-w-[90%] self-start">
                  <div className="w-7 h-7 rounded-sm bg-surface border border-border flex items-center justify-center text-muted-foreground shrink-0">
                    <Bot size={12} />
                  </div>
                  <div className="p-3 rounded-sm border bg-surface border-border text-xs text-muted-foreground leading-relaxed">
                    {t.empty}
                  </div>
                </div>
              )}

              {messages.map((msg, index) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={index} className={`flex gap-3 max-w-[90%] ${isUser ? 'self-end flex-row-reverse ml-auto' : 'self-start'}`}>
                    <div
                      className={`w-7 h-7 rounded-sm border flex items-center justify-center shrink-0 ${
                        isUser ? 'bg-accent/10 border-accent/25 text-accent' : 'bg-surface border-border text-muted-foreground'
                      }`}
                    >
                      {isUser ? <User size={12} /> : <Bot size={12} />}
                    </div>
                    <div
                      className={`p-3 rounded-sm border text-xs leading-relaxed ${
                        isUser ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface border-border text-muted-foreground'
                      }`}
                    >
                      <div className="prose dark:prose-invert max-w-none text-xs leading-relaxed">
                        <Markdown components={markdownComponents}>{msg.content}</Markdown>
                      </div>
                    </div>
                  </div>
                );
              })}

              {awaitingFirstToken && (
                <div className="flex gap-3 max-w-[90%] self-start animate-pulse">
                  <div className="w-7 h-7 rounded-sm bg-surface border border-border flex items-center justify-center text-muted-foreground shrink-0">
                    <Bot size={12} />
                  </div>
                  <div className="p-3 rounded-sm border bg-surface border-border text-xs text-muted-foreground flex items-center gap-2">
                    <RefreshCw size={11} className="animate-spin" />
                    <span>{t.typing}</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="p-3 border-t border-border bg-background/40 flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                disabled={isSending}
                placeholder={t.placeholder}
                className="flex-1 bg-surface border border-border rounded-sm py-2.5 px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-accent transition-all disabled:opacity-50"
              />
              <button
                onClick={handleSend}
                disabled={isSending || !input.trim()}
                className="p-2.5 bg-accent text-accent-foreground rounded-sm hover:opacity-90 disabled:opacity-35 transition-all shrink-0"
              >
                <Send size={14} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
