import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, Check, ChevronLeft, Copy, Loader2, Menu, Mic, MoreHorizontal, Square, Star, Volume2 } from 'lucide-react';
import { PanfiloFace } from './PanfiloFace';
import { formatResetCountdown } from './resetCountdown';
import './panfiloChat.css';

/**
 * Panfilo.ai's chat — the assistant chat layout (the owner, 2026-10-30: "a interface de chat de
 * Panfilo.ai seja exactamente assim") — the ONE chat interface of every Panfilo.ai conversation, on
 * immitrip.com and on HIMMIH Business (AGENTS.md, "Panfilo.ai chats"):
 *
 *  - a header of round glass controls — back on the left; the name exactly in the centre; on the
 *    right Panfilo.ai's avatar (a spinner while it writes; a tap opens the PANFILO.ai page) and "…" for the rest;
 *  - each answer under Panfilo.ai's avatar and name, as plain text, large and readable, with copy /
 *    read aloud / star under it;
 *  - a blue status line while it writes;
 *  - one rounded composer: the text on top; under it the current session's usage line, from the
 *    box's left edge to the microphone, dictation and send — send in the platform's blue with a
 *    black arrow.
 *
 * Framework-free beyond React and the router: no app dictionary, no data client. The words come from
 * the product that draws it (PanfiloChatTextContext, or the `text` prop): immitrip.com's wrapper is
 * src/components/ai/PanfiloChat.tsx, HIMMIH Business's is its Panfilo.ai page. Only the look lives
 * here: what is sent, stored and proposed stays with each product.
 */

export interface PanfiloChatLabels {
  copy: string;
  copied: string;
  readAloud: string;
  stopReading: string;
  star: string;
  unstar: string;
  dictate: string;
  stopDictation: string;
  send: string;
  /** "Used" before the session's percentage on the usage line. */
  usageUsed: string;
  /** "Resets in" before the countdown on the usage line. */
  usageResetsIn: string;
}

export interface PanfiloChatText {
  labels: PanfiloChatLabels;
  /** The reader's language: dictation and reading aloud use it. */
  language: string;
}

const ENGLISH: PanfiloChatText = {
  language: 'en',
  labels: {
    copy: 'Copy', copied: 'Copied', readAloud: 'Read aloud', stopReading: 'Stop reading', star: 'Star', unstar: 'Remove star',
    dictate: 'Dictate', stopDictation: 'Stop dictation', send: 'Send', usageUsed: 'Used', usageResetsIn: 'resets in',
  },
};

/** The words of the chat, given by the product that draws it (English when nothing gives them). */
export const PanfiloChatTextContext = createContext<PanfiloChatText>(ENGLISH);

function useChatText(text?: PanfiloChatText): PanfiloChatText {
  const fromContext = useContext(PanfiloChatTextContext);
  return text ?? fromContext;
}

/** The session part of an allowance, as both products report it (immitrip.com's AiUsageStatus fits). */
export interface PanfiloSessionUsage {
  /** Present when there is an allowance to draw on; without it the line is the empty track. */
  plan?: unknown;
  session: { percent: number | string; resets_at: string | null };
}

const join = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

export interface PanfiloMenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  active?: boolean;
  disabled?: boolean;
}

/** A small menu under its round button; closes on a choice, a tap outside or Escape. */
export function RoundMenu({ label, icon, items, className, align = 'end', placement = 'below' }: {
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
        <div role="menu" className={join('pf-menu', align === 'start' ? 'pf-menu--start' : 'pf-menu--end', placement === 'above' && 'pf-menu--above')}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={item.active ?? false}
              disabled={item.disabled}
              className={join('pf-menu-item', item.active && 'pf-menu-item--active')}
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

function GuideLink({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  const host = typeof window === 'undefined' ? '' : window.location.hostname;
  // HIMMIH Business and Ads already use /panfilo for their own screen. The guide stays on the social site.
  if (host === 'business.localhost' || host.startsWith('business.') || host.startsWith('ads.')) {
    return <a href="https://immitrip.com/panfilo" className={className} aria-label={label} title={label}>{children}</a>;
  }
  return <Link to="/panfilo" className={className} aria-label={label} title={label}>{children}</Link>;
}

export function PanfiloChatHeader({ title, subtitle, busy, onBack, backLabel, onMenu, menuOpenLabel, menuItems, menuLabel, floating }: {
  title: string;
  subtitle?: string;
  busy: boolean;
  /** Without it the left of the header stays empty, and the name stays in the centre. */
  onBack?: () => void;
  backLabel: string;
  /** Optional travel / history menu (hamburger) next to back — e.g. Muse sidebar on the Painel. */
  onMenu?: () => void;
  menuOpenLabel?: string;
  menuItems: PanfiloMenuItem[];
  menuLabel: string;
  /** Full screen: the header sits over the conversation, below the phone's status bar. */
  floating: boolean;
}) {
  return (
    <div className={join('pf-header', floating && 'pf-header--floating')}>
      <div className="pf-header-start">
        {onBack && (
          <button type="button" className="pf-round" onClick={onBack} aria-label={backLabel} title={backLabel}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
        )}
        {onMenu && (
          <button
            type="button"
            className="pf-round"
            onClick={onMenu}
            aria-label={menuOpenLabel || menuLabel}
            title={menuOpenLabel || menuLabel}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="pf-header-title">
        <span className="pf-header-name">{title}</span>
        {subtitle && <span className="pf-header-subtitle">{subtitle}</span>}
      </div>
      <div className="pf-header-side">
        <GuideLink className={join('pf-round pf-round--status', busy && 'pf-round--busy')} label={title}>
          {busy ? <Loader2 size={20} className="pf-spin" /> : <PanfiloFace className="pf-face--32" alt="" />}
        </GuideLink>
        <RoundMenu label={menuLabel} icon={<MoreHorizontal size={20} aria-hidden="true" />} items={menuItems} className="pf-round" />
      </div>
    </div>
  );
}

/** Above each answer: who is answering — Panfilo.ai, or the agent it plays in an interview. */
export function PanfiloAnswerHeader({ name }: { name: string }) {
  return (
    <div className="pf-answer-head">
      <PanfiloFace className="pf-face--32" />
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

// Kiswahili: the Web Speech API names it by country (sw-TZ, sw-KE), never as bare 'sw'.
// African / Arabic UI ids map onto a catalogue voice (same delivery map as notifications).
const SPEECH_LOCALE: Record<string, string> = {
  pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR', sw: 'sw-TZ',
  umb: 'pt-PT', ibinda: 'pt-PT',
  ln: 'fr-FR', kg: 'fr-FR', fon: 'fr-FR', wo: 'fr-FR', ff: 'fr-FR',
  zgh: 'fr-FR', ha: 'fr-FR', so: 'fr-FR', ar: 'fr-FR',
  zu: 'en-GB', om: 'en-GB',
};
const speechLocale = (language: string) => {
  const base = String(language ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  return SPEECH_LOCALE[base] ?? language;
};

/** One answer read aloud at a time, by the browser's own voice — nothing is sent anywhere. */
let speakingId: string | null = null;

export function PanfiloMessageActions({ id, text, starred, onToggleStar, extra, chatText }: {
  id: string;
  text: string;
  starred: boolean;
  onToggleStar?: () => void;
  /** More buttons after the standard three (HIMMIH Business: print the answer). */
  extra?: ReactNode;
  chatText?: PanfiloChatText;
}) {
  const { labels, language } = useChatText(chatText);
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
      <button type="button" className="pf-action" onClick={() => void copy()} aria-label={copied ? labels.copied : labels.copy} title={copied ? labels.copied : labels.copy}>
        {copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
      </button>
      {canSpeak && (
        <button type="button" className="pf-action" onClick={toggleSpeech} data-guide="panfilo-read-aloud" aria-pressed={speaking} aria-label={speaking ? labels.stopReading : labels.readAloud} title={speaking ? labels.stopReading : labels.readAloud}>
          {speaking ? <Square size={18} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
        </button>
      )}
      {onToggleStar && (
        <button type="button" className={join('pf-action', starred && 'pf-action--on')} onClick={onToggleStar} aria-pressed={starred} aria-label={starred ? labels.unstar : labels.star} title={starred ? labels.unstar : labels.star}>
          <Star size={20} className={starred ? 'pf-star--on' : undefined} aria-hidden="true" />
        </button>
      )}
      {extra}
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
/**
 * What runs before dictation opens the microphone. immitrip.com sets HIMMIH TRIP's own question
 * (components/ai/PanfiloChat.tsx, lib/permissionAsk.ts); elsewhere the browser asks alone. Injected, so
 * this shared chat keeps to React, the router and CSS.
 */
let beforeDictation: () => Promise<boolean> = async () => true;
export function setBeforeDictation(gate: () => Promise<boolean>) {
  beforeDictation = gate;
}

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
    // The browser's dictation opens the microphone: the product asks first (setBeforeDictation).
    if (!(await beforeDictation())) return;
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

/**
 * The current session's use of the AI allowance, as a line across the composer from its left edge
 * to the microphone (the owner, 2026-10-30: "a linha de sessão atual e não de semanal", "deve
 * chegar até noutro lado do input"). Its colour moves from the platform's blue to red as it fills —
 * one colour at a time, never a gradient along the bar. The words are its label and tooltip; a tap
 * opens the product's credits (`to`) or runs `onClick`. It is ALWAYS there (the owner, 2026-11-01:
 * "a barra deve aparecer sempre, é a que mostra o uso"): while the usage is still being read, or for
 * an account with no allowance to draw, it is the empty track.
 */
export function PanfiloUsageLine({ usage, to, onClick, chatText }: {
  usage: PanfiloSessionUsage | null | undefined;
  to?: string;
  onClick?: () => void;
  chatText?: PanfiloChatText;
}) {
  const { labels } = useChatText(chatText);
  const session = usage?.plan ? usage.session : null;
  const percent = session ? Math.max(0, Math.min(100, Math.round(Number(session.percent) || 0))) : 0;
  const resets = session ? formatResetCountdown(session.resets_at) : '';
  const label = `${labels.usageUsed} ${percent}%${resets ? ` · ${labels.usageResetsIn} ${resets}` : ''}`;
  const track = (
    <span className="pf-usage-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span
        className="pf-usage-fill"
        style={{ width: `${percent}%`, backgroundColor: `color-mix(in srgb, var(--color-error) ${percent}%, #1d9bf0)` }}
      />
    </span>
  );
  if (to) return <Link to={to} className="pf-usage" aria-label={label} title={label}>{track}</Link>;
  if (onClick) return <button type="button" className="pf-usage" onClick={onClick} aria-label={label} title={label}>{track}</button>;
  return <span className="pf-usage" aria-label={label} title={label}>{track}</span>;
}

export function PanfiloComposer({
  value, onChange, onSend, sending, sendDisabled, placeholder, status, usage, safeAreaBottom, flush = false, autoFocus = false,
  identity = false, onIdentityClick, disabled = false, usageTo, onUsageClick, extra, chatText,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  sendDisabled: boolean;
  placeholder: string;
  /** The blue line above the composer while Panfilo.ai writes. */
  status: string | null;
  /** Drawn as the usage line left of the microphone. */
  usage?: PanfiloSessionUsage | null;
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
  /** Where a tap on the usage line goes (the product's credits). */
  usageTo?: string;
  onUsageClick?: () => void;
  /** After send: the product's own one-tap extra (immitrip.com: credits when the wallet runs low). */
  extra?: ReactNode;
  chatText?: PanfiloChatText;
}) {
  const text = useChatText(chatText);
  const { labels, language } = text;
  const field = useRef<HTMLTextAreaElement>(null);
  const locked = sending || disabled;
  const dictation = useDictation(language, (spoken) => onChange(value.trim() ? `${value.trimEnd()} ${spoken}` : spoken));
  const empty = value.trim().length === 0;
  // The group field's move: an empty send becomes the microphone and drops under where send sat.
  const [audioReady, setAudioReady] = useState(false);
  const showAudio = !flush && audioReady && empty && dictation.supported && !sending;
  useEffect(() => { if (!empty) setAudioReady(false); }, [empty]);
  useEffect(() => { if (autoFocus) field.current?.focus(); }, [autoFocus]);

  // The field grows with what is written, up to six lines, then scrolls.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 96)}px`;
  }, [value]);

  return (
    <div className={join('pf-composer-wrap', flush && 'pf-composer-wrap--flush')} style={safeAreaBottom ? { paddingBottom: 'calc(4px + env(safe-area-inset-bottom))' } : undefined}>
      {status && <p className="pf-status" aria-live="polite">{status}</p>}
      <div className={join('pf-composer', flush && 'pf-composer--flush')} data-audio={showAudio ? 'true' : undefined}>
        <textarea
          ref={field}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          enterKeyHint="enter"
          disabled={locked}
          placeholder={placeholder}
          aria-label={placeholder}
          className="pf-composer-field"
        />
        <div className="pf-composer-row">
          {usage?.plan || !identity ? <PanfiloUsageLine usage={usage} to={usageTo} onClick={onUsageClick} chatText={text} /> : (
            onIdentityClick ? (
              <button type="button" className="pf-identity pf-identity--button" onClick={onIdentityClick}>
                <PanfiloFace className="pf-face--32" />
                <span className="pf-identity-name">Panfilo.ai</span>
              </button>
            ) : (
              <span className="pf-identity">
                <PanfiloFace className="pf-face--32" />
                <span className="pf-identity-name">Panfilo.ai</span>
              </span>
            )
          )}
          <div className="pf-composer-actions">
            <button
              type="button"
              className={join('pf-send', showAudio && 'pf-audio', showAudio && dictation.listening && 'pf-round--listening')}
              onClick={() => {
                if (locked) return;
                if (!empty) {
                  if (!sendDisabled) onSend();
                  return;
                }
                if (flush || !dictation.supported) return;
                if (!showAudio) {
                  setAudioReady(true);
                  return;
                }
                if (dictation.listening) dictation.stop();
                else dictation.start();
              }}
              disabled={locked || (!empty && sendDisabled) || (empty && (flush || !dictation.supported))}
              aria-pressed={showAudio ? dictation.listening : undefined}
              aria-label={showAudio ? (dictation.listening ? labels.stopDictation : labels.dictate) : labels.send}
              title={showAudio ? (dictation.listening ? labels.stopDictation : labels.dictate) : labels.send}
            >
              {sending ? <Loader2 size={18} className="pf-spin" aria-hidden="true" /> : showAudio ? <Mic size={18} aria-hidden="true" /> : <ArrowUp size={18} strokeWidth={2.5} aria-hidden="true" />}
            </button>
          </div>
          {extra}
        </div>
      </div>
    </div>
  );
}
