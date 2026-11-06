import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, Check, ChevronLeft, Copy, Loader2, Mic, MoreHorizontal, Square, Star, Volume2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { formatResetCountdown, type AiUsageStatus } from '../../lib/aiUsageClient';
import { PanfiloQuickAdd } from './PanfiloQuickAdd';
import { askBeforeDevice, rememberPermission } from '../../lib/permissionAsk';
import './panfiloChat.css';

/**
 * Panfilo.ai's chat, laid out like the Claude app (the owner, 2026-10-30: "a interface de chat de
 * Panfilo.ai seja exactamente assim"):
 *
 *  - a header of round glass controls — back on the left; the name exactly in the centre (the
 *    owner: "o nome do Panfilo deve aparecer no centro do cabeçalho"); on the right Panfilo.ai's
 *    avatar (a spinner while it writes) and "…" for the rest;
 *  - each answer under Panfilo.ai's avatar and name, as plain text, large and readable, with copy /
 *    read aloud / star under it;
 *  - a blue status line while it writes;
 *  - one rounded composer: the text on top; under it the current session's usage line, from the
 *    box's left edge to the microphone (the owner, 2026-10-30), dictation and send —
 *    send in the platform's blue with a black arrow (AGENTS.md). No "+".
 *
 * Both of the panel's chats use it: Panfilo.ai and the interview simulator.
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
  /** Without it the left of the header stays empty, and the name stays in the centre. */
  onBack?: () => void;
  backLabel: string;
  menuItems: PanfiloMenuItem[];
  menuLabel: string;
  /** Full screen: the header sits over the conversation, below the phone's status bar. */
  floating: boolean;
}) {
  return (
    <div className={cn('pf-header', floating && 'pf-header--floating')}>
      <div className="pf-header-start">
        {onBack && (
          <button type="button" className="pf-round" onClick={onBack} aria-label={backLabel} title={backLabel}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        )}
      </div>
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

/** Above each answer: who is answering — Panfilo.ai, or the agent it plays in an interview. */
export function PanfiloAnswerHeader({ name }: { name: string }) {
  return (
    <div className="pf-answer-head">
      <PanfiloAvatar className="h-8 w-8 shrink-0" />
      <span className="pf-answer-name">{name}</span>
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
  const start = useCallback(async () => {
    const Recognition = recognitionConstructor();
    if (!Recognition) return;
    // The browser's dictation opens the microphone: HIMMIH TRIP asks first (lib/permissionAsk.ts).
    if (!(await askBeforeDevice('microphone'))) return;
    const instance = new Recognition();
    instance.lang = speechLocale(language);
    instance.interimResults = false;
    instance.continuous = false;
    instance.onresult = (event) => {
      let text = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) text += event.results[i][0].transcript;
      }
      rememberPermission('microphone', true);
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

/**
 * The current session's use of the AI allowance, as a line across the composer from its left edge
 * to the microphone (the owner, 2026-10-30: "a linha de sessão atual e não de semanal", "deve
 * chegar até noutro lado do input"). Its colour moves from the platform's blue to red as it fills —
 * one colour at a time, never a gradient along the bar. The words are its label and tooltip; a tap
 * opens the credits page. It is ALWAYS there (the owner, 2026-11-01: "a barra deve aparecer sempre, é a
 * que mostra o uso"): while the usage is still being read, or for an account with no allowance to draw,
 * it is the empty track — only the "add credit" button beside it waits for the session to run out.
 */
export function PanfiloUsageLine({ usage }: { usage: AiUsageStatus | null | undefined }) {
  const { t } = useLanguage();
  const session = usage?.plan ? usage.session : null;
  const percent = session ? Math.max(0, Math.min(100, Math.round(Number(session.percent) || 0))) : 0;
  const resets = session ? formatResetCountdown(session.resets_at) : '';
  const label = `${t('aiUsageUsedPrefix')} ${percent}%${resets ? ` · ${t('aiUsageResetsIn')} ${resets}` : ''}`;
  return (
    <Link to="/credits" className="pf-usage" aria-label={label} title={label}>
      <span className="pf-usage-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span
          className="pf-usage-fill"
          style={{ width: `${percent}%`, backgroundColor: `color-mix(in srgb, var(--color-error) ${percent}%, #1d9bf0)` }}
        />
      </span>
    </Link>
  );
}

export function PanfiloComposer({ value, onChange, onSend, sending, sendDisabled, placeholder, status, usage, safeAreaBottom, flush = false, autoFocus = false, identity = false, onIdentityClick, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  sendDisabled: boolean;
  placeholder: string;
  /** The blue line above the composer while Panfilo.ai writes. */
  status: string | null;
  /** Drawn as the usage line left of the microphone. */
  usage?: AiUsageStatus | null;
  safeAreaBottom: boolean;
  /**
   * The composer as the bottom of a bar that already has its own rounded shape (the Home's create
   * menu): edge to edge, no frame of its own, so the bar's side curves are its curves.
   */
  flush?: boolean;
  /** Focus the field when the composer appears. */
  autoFocus?: boolean;
  /** Panfilo.ai's avatar and name left of the microphone, where the chat draws its usage line. */
  identity?: boolean;
  /** Makes that avatar and name a button: a tap goes straight to the chat, so nobody has to type to get there. */
  onIdentityClick?: () => void;
  /** The field and the microphone cannot be used (the chat is not there yet), without the sending spinner. */
  disabled?: boolean;
}) {
  const { t, language } = useLanguage();
  const field = useRef<HTMLTextAreaElement>(null);
  const locked = sending || disabled;
  const dictation = useDictation(language, (text) => onChange(value.trim() ? `${value.trimEnd()} ${text}` : text));
  useEffect(() => { if (autoFocus) field.current?.focus(); }, [autoFocus]);

  // The field grows with what is written, up to six lines, then scrolls.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 168)}px`;
  }, [value]);

  return (
    <div className={cn('pf-composer-wrap', flush && 'pf-composer-wrap--flush')} style={safeAreaBottom ? { paddingBottom: 'max(12px, env(safe-area-inset-bottom))' } : undefined}>
      {status && <p className="pf-status" aria-live="polite">{status}</p>}
      <div className={cn('pf-composer', flush && 'pf-composer--flush')}>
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
          disabled={locked}
          placeholder={placeholder}
          aria-label={placeholder}
          className="pf-composer-field"
        />
        <div className="pf-composer-row">
          {usage?.plan || !identity ? <PanfiloUsageLine usage={usage} /> : (
            onIdentityClick ? (
              <button type="button" className="pf-identity pf-identity--button" onClick={onIdentityClick}>
                <PanfiloAvatar className="h-8 w-8" />
                <span className="pf-identity-name">Panfilo.ai</span>
              </button>
            ) : (
              <span className="pf-identity">
                <PanfiloAvatar className="h-8 w-8" />
                <span className="pf-identity-name">Panfilo.ai</span>
              </span>
            )
          )}
          {dictation.supported && (
            <button
              type="button"
              className={cn('pf-round pf-round--small', dictation.listening && 'pf-round--listening')}
              onClick={dictation.listening ? dictation.stop : dictation.start}
              disabled={locked}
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
          <PanfiloQuickAdd usage={usage} />
        </div>
      </div>
    </div>
  );
}
