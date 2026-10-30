import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, Check, ChevronLeft, Copy, Loader2, Mic, MoreHorizontal, Plus, Square, Star, Volume2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { AiUsageStatus } from '../../lib/aiUsageClient';
import { PanfiloAvatar } from '../PanfiloAvatar';
import './panfiloChat.css';

/**
 * Panfilo.ai's chat, laid out like the Claude app (the owner, 2026-10-30: "a interface de chat de
 * Panfilo.ai seja exactamente assim"):
 *
 *  - a header of round glass controls — back on the left; the name and what the chat is about in the
 *    middle; on the right Panfilo.ai's avatar (a spinner while it writes) and "…" for the rest;
 *  - the answers as plain text, large and readable, with copy / read aloud / star under each;
 *  - a blue status line while it writes;
 *  - one rounded composer: the text on top, and under it "+", the Panfilo.ai pill (with the AI
 *    allowance used), dictation and send.
 *
 * Only the look moves here: what is sent, stored and proposed stays in MyJourneyPage.
 */

export interface PanfiloMenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  active?: boolean;
  disabled?: boolean;
}

/** A small menu under its round button; closes on a choice, a tap outside or Escape. */
function RoundMenu({ label, icon, items, className, align = 'end', placement = 'below' }: {
  label: string;
  icon: React.ReactNode;
  items: PanfiloMenuItem[];
  className?: string;
  align?: 'start' | 'end';
  placement?: 'below' | 'above';
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapper} className="pf-menu-anchor">
      <button
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
      </button>
      {open && (
        <div role="menu" className={cn('pf-menu', align === 'start' ? 'pf-menu--start' : 'pf-menu--end', placement === 'above' && 'pf-menu--above')}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={item.active ?? false}
              disabled={item.disabled}
              className={cn('pf-menu-item', item.active && 'pf-menu-item--active')}
              onClick={() => { setOpen(false); item.onSelect(); }}
            >
              <span className="pf-menu-icon" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PanfiloChatHeader({ title, subtitle, busy, onBack, backLabel, menuItems, menuLabel, floating }: {
  title: string;
  subtitle?: string;
  busy: boolean;
  onBack: () => void;
  backLabel: string;
  menuItems: PanfiloMenuItem[];
  menuLabel: string;
  /** Full screen: the header sits over the conversation, below the phone's status bar. */
  floating: boolean;
}) {
  return (
    <div className={cn('pf-header', floating && 'pf-header--floating')}>
      <button type="button" className="pf-round" onClick={onBack} aria-label={backLabel} title={backLabel}>
        <ChevronLeft size={24} aria-hidden="true" />
      </button>
      <div className="pf-header-title">
        <span className="pf-header-name">{title}</span>
        {subtitle && <span className="pf-header-subtitle">{subtitle}</span>}
      </div>
      <div className="pf-header-side">
        <span className={cn('pf-round pf-round--status', busy && 'pf-round--busy')} aria-hidden="true">
          {busy ? <Loader2 size={24} className="pf-spin" /> : <PanfiloAvatar className="h-8 w-8" />}
        </span>
        <RoundMenu label={menuLabel} icon={<MoreHorizontal size={22} aria-hidden="true" />} items={menuItems} className="pf-round" />
      </div>
    </div>
  );
}

/** The words of an answer without its Markdown: what is copied and read aloud. */
export function plainAnswerText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~>#|]+/g, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SPEECH_LOCALE: Record<string, string> = { pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' };
const speechLocale = (language: string) => SPEECH_LOCALE[language.slice(0, 2)] ?? language;

/** One answer read aloud at a time, by the browser's own voice — nothing is sent anywhere. */
let speakingId: string | null = null;

export function PanfiloMessageActions({ id, text, starred, onToggleStar }: {
  id: string;
  text: string;
  starred: boolean;
  onToggleStar?: () => void;
}) {
  const { t, language } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => () => {
    if (speakingId === id && canSpeak) { window.speechSynthesis.cancel(); speakingId = null; }
  }, [id, canSpeak]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainAnswerText(text));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const toggleSpeech = () => {
    if (!canSpeak) return;
    const synth = window.speechSynthesis;
    if (speaking) { synth.cancel(); speakingId = null; setSpeaking(false); return; }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(plainAnswerText(text));
    utterance.lang = speechLocale(language);
    utterance.onend = () => { if (speakingId === id) speakingId = null; setSpeaking(false); };
    utterance.onerror = utterance.onend;
    speakingId = id;
    setSpeaking(true);
    synth.speak(utterance);
  };

  return (
    <div className="pf-actions">
      <button type="button" className="pf-action" onClick={() => void copy()} aria-label={copied ? t('panfiloCopied') : t('panfiloCopy')} title={copied ? t('panfiloCopied') : t('panfiloCopy')}>
        {copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
      </button>
      {canSpeak && (
        <button type="button" className="pf-action" onClick={toggleSpeech} aria-pressed={speaking} aria-label={speaking ? t('panfiloStopReading') : t('panfiloReadAloud')} title={speaking ? t('panfiloStopReading') : t('panfiloReadAloud')}>
          {speaking ? <Square size={18} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
        </button>
      )}
      {onToggleStar && (
        <button type="button" className={cn('pf-action', starred && 'pf-action--on')} onClick={onToggleStar} aria-pressed={starred} aria-label={starred ? t('unstarMessage') : t('starMessage')} title={starred ? t('unstarMessage') : t('starMessage')}>
          <Star size={20} className={starred ? 'fill-current' : ''} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// ── Dictation ────────────────────────────────────────────────────────────────────────────────

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function recognitionConstructor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** The browser's own dictation, where it has one; the words are added to what is already typed. */
function useDictation(language: string, onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<RecognitionLike | null>(null);
  const supported = recognitionConstructor() !== null;
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const stop = useCallback(() => { recognition.current?.stop(); }, []);
  const start = useCallback(() => {
    const Recognition = recognitionConstructor();
    if (!Recognition) return;
    const instance = new Recognition();
    instance.lang = speechLocale(language);
    instance.interimResults = false;
    instance.continuous = false;
    instance.onresult = (event) => {
      let text = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) text += event.results[i][0].transcript;
      }
      if (text.trim()) onTextRef.current(text.trim());
    };
    instance.onend = () => { setListening(false); recognition.current = null; };
    instance.onerror = instance.onend;
    recognition.current = instance;
    setListening(true);
    try { instance.start(); } catch { setListening(false); recognition.current = null; }
  }, [language]);

  useEffect(() => () => recognition.current?.stop(), []);
  return { supported, listening, start, stop };
}

// ── Composer ─────────────────────────────────────────────────────────────────────────────────

/** "12%" of the AI allowance used, or the credit balance without a plan — as the usage pill shows. */
function usageLabel(usage: AiUsageStatus | null): { text: string; hot: boolean } | null {
  if (!usage) return null;
  if (usage.plan) {
    const percent = Math.max(usage.session.percent, usage.week.percent);
    return { text: `${percent}%`, hot: percent >= 80 };
  }
  return { text: String(usage.credits.balance ?? '—'), hot: false };
}

export function PanfiloComposer({ value, onChange, onSend, sending, sendDisabled, placeholder, status, plusItems, usage, safeAreaBottom }: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  sendDisabled: boolean;
  placeholder: string;
  /** The blue line above the composer while Panfilo.ai writes. */
  status: string | null;
  plusItems: PanfiloMenuItem[];
  usage: AiUsageStatus | null;
  safeAreaBottom: boolean;
}) {
  const { t, language } = useLanguage();
  const field = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation(language, (text) => onChange(value.trim() ? `${value.trimEnd()} ${text}` : text));
  const used = usageLabel(usage);

  // The field grows with what is written, up to six lines, then scrolls.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
  }, [value]);

  return (
    <div className="pf-composer-wrap" style={safeAreaBottom ? { paddingBottom: 'max(12px, env(safe-area-inset-bottom))' } : undefined}>
      {status && <p className="pf-status" aria-live="polite">{status}</p>}
      <div className="pf-composer">
        <textarea
          ref={field}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!sendDisabled) onSend();
            }
          }}
          disabled={sending}
          placeholder={placeholder}
          aria-label={placeholder}
          className="pf-composer-field"
        />
        <div className="pf-composer-row">
          {plusItems.length > 0 && (
            <RoundMenu label={t('moreOptions')} icon={<Plus size={22} aria-hidden="true" />} items={plusItems} className="pf-round pf-round--small" align="start" placement="above" />
          )}
          <Link to="/credits" className="pf-model-pill" title={t('aiCredits')}>
            <span className="pf-model-name">Panfilo.ai</span>
            {used && <span className={cn('pf-model-usage', used.hot && 'text-error')}>{used.text}</span>}
          </Link>
          <span className="flex-1" />
          {dictation.supported && (
            <button
              type="button"
              className={cn('pf-round pf-round--small', dictation.listening && 'pf-round--listening')}
              onClick={dictation.listening ? dictation.stop : dictation.start}
              disabled={sending}
              aria-pressed={dictation.listening}
              aria-label={dictation.listening ? t('panfiloStopDictation') : t('panfiloDictate')}
              title={dictation.listening ? t('panfiloStopDictation') : t('panfiloDictate')}
            >
              <Mic size={20} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="pf-send"
            onClick={onSend}
            disabled={sendDisabled}
            aria-label={t('send')}
            title={t('send')}
          >
            {sending ? <Loader2 size={20} className="pf-spin" aria-hidden="true" /> : <ArrowUp size={22} strokeWidth={2.5} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  );
}
