import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { bindModalKeyboardFit } from '../lib/modalKeyboardFit';
import { acquireScrollLock } from '../lib/scrollLock';
import { ArrowRight, BadgeCheck, Ban, Check, CircleAlert, CircleDashed, Clock, Loader2, TriangleAlert, X, XCircle } from 'lucide-react';
import { useBusinessT } from './i18n';
import { verificationLabel } from './format';
import { DashTabs } from '../dashboard/DashKit';

/**
 * Dialog footer cancel — icon on phones (platform :has(svg) rule), label on larger screens.
 * Long words never clip the sheet.
 */
export function DialogCancelButton({ onClick, disabled, label }: {
  onClick(): void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button type="button" className="biz-btn" onClick={onClick} disabled={disabled} aria-label={label}>
      <X className="h-4 w-4" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/**
 * Dialog footer primary — arrow/check/send icon on phones; keeps the full label for desktop and a11y.
 */
export function DialogPrimaryButton({
  label,
  onClick,
  disabled,
  busy,
  type = 'button',
  form,
  icon = 'arrow',
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  type?: 'button' | 'submit';
  form?: string;
  icon?: 'arrow' | 'check' | 'send';
}) {
  const Icon = icon === 'check' ? Check : ArrowRight;
  return (
    <button
      type={type}
      form={form}
      className="biz-btn-primary"
      onClick={onClick}
      disabled={disabled || busy}
      aria-label={label}
    >
      {busy
        ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        : <Icon className="h-4 w-4" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

// ── Layout ─────────────────────────────────────────────────────────────────────────────

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="dash-enter mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-wider text-biz-accent-text">{eyebrow}</p>}
        <h1 className="break-words text-2xl font-bold tracking-tight text-biz-text sm:fs-30 sm:leading-tight">{title}</h1>
        {description && <div className="mt-1.5 text-sm text-biz-muted">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '', flush = false, description }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean; description?: ReactNode;
}) {
  return (
    <section className={`biz-card dash-enter ${className}`}>
      {(title || actions) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-3 px-3 pt-3 pb-1 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            {title && <h2 className="fs-14 font-semibold text-biz-text">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-biz-muted">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={flush ? '' : 'p-3 pt-3 sm:p-5 sm:pt-3'}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="biz-card dash-enter px-5 py-4">
      <p className="text-xs font-semibold text-biz-muted">{label}</p>
      <p className="mt-1.5 fs-26 font-bold leading-none tracking-tight text-biz-text">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-biz-muted">{hint}</p>}
    </div>
  );
}

// ── Status ─────────────────────────────────────────────────────────────────────────────

const VERIFICATION_ICON = { VERIFIED: BadgeCheck, PENDING: Clock, REJECTED: XCircle, UNVERIFIED: CircleDashed } as const;

/** Icon shape + text, so meaning never depends on colour; only VERIFIED uses the accent. */
export function VerificationBadge({ status }: { status: string }) {
  useBusinessT();
  const Icon = VERIFICATION_ICON[status as keyof typeof VERIFICATION_ICON] ?? CircleDashed;
  const tone = status === 'VERIFIED' ? 'border-biz-accent text-biz-accent-text' : status === 'REJECTED' ? 'border-biz-text-2 text-biz-text' : 'border-biz-border text-biz-muted';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />{verificationLabel(status)}
    </span>
  );
}

export function OrgStatusBadge({ status }: { status: string }) {
  const { t } = useBusinessT();
  if (status === 'active') return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-biz-text-2 px-2 py-0.5 text-xs font-semibold text-biz-text">
      <Ban className="h-3 w-3" aria-hidden="true" />{t(`orgStatus.${status}`)}
    </span>
  );
}

export function Avatar({ name, url, size = 32 }: { name: string | null | undefined; url?: string | null; size?: number }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
  // Profile photos are HIMMIH media paths or https URLs written by HIMMIH itself; anything else
  // falls back to initials rather than being loaded.
  const safe = url && (url.startsWith('/media/') || url.startsWith('https://')) ? url : null;
  return safe ? (
    <img src={safe} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
  ) : (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full bg-biz-surface-2 text-xs font-bold text-biz-text-2" style={{ width: size, height: size }}>{initials}</span>
  );
}

// ── Feedback ───────────────────────────────────────────────────────────────────────────

export function Spinner({ label }: { label?: string }) {
  const { t } = useBusinessT();
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-biz-muted" role="status" data-static-shell="route">
      <Loader2 className="h-4 w-4 animate-spin platform-spinner" aria-hidden="true" />{label ?? t('common.loading')}…
    </div>
  );
}

const NOTICE_TONES = {
  neutral: 'border-biz-border bg-biz-surface text-biz-text-2',
  info: 'border-biz-accent bg-biz-accent-soft text-biz-text',
  // Warnings are red, like errors (owner's rule): border, icon and text.
  warning: 'border-biz-danger bg-biz-surface font-semibold text-biz-danger',
} as const;

export function Notice({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: keyof typeof NOTICE_TONES; icon?: ReactNode }) {
  const shownIcon = icon ?? (tone === 'warning' ? <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : null);
  return (
    <div role={tone === 'info' ? 'status' : tone === 'warning' ? 'alert' : undefined}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm ${NOTICE_TONES[tone]}`}>
      {shownIcon}<div className="min-w-0">{children}</div>
    </div>
  );
}

/** Every error message in red: border, icon and text (owner's rule, 2026-10-05). */
export function ErrorNote({ message, onRetry }: { message: string | null | undefined; onRetry?: () => void }) {
  const { t } = useBusinessT();
  if (!message) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-biz-danger bg-biz-surface px-3 py-2.5 text-sm">
      <span className="flex min-w-0 items-start gap-2 font-semibold text-biz-danger">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{message}
      </span>
      {onRetry && <button type="button" className="biz-btn" onClick={onRetry}>{t('common.tryAgain')}</button>}
    </div>
  );
}

/** A field's validation message, in red, announced to screen readers. */
export function FieldError({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span id={id} role="alert" className="mt-1 flex items-start gap-1 text-xs font-semibold text-biz-danger">
      <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />{children}
    </span>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      {icon && <div className="mb-1 text-biz-muted">{icon}</div>}
      <p className="font-bold text-biz-text">{title}</p>
      {body && <div className="max-w-md text-sm text-biz-muted">{body}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// ── Form ───────────────────────────────────────────────────────────────────────────────

export function Field({ label, hint, children, htmlFor, required = false }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; required?: boolean }) {
  const { t } = useBusinessT();
  return (
    <div className="biz-field min-w-0 max-w-full">
      <label className="biz-label" htmlFor={htmlFor}>
        {label}{required && <span className="sr-only"> ({t('common.required')})</span>}{required && <span aria-hidden="true"> *</span>}
      </label>
      {children}
      {hint && <p className="biz-hint">{hint}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: {
  tabs: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void; label: string;
}) {
  return (
    // The dashboard's pill row with the sliding active pill, like the Business top navigation.
    <div className="dash mb-4 max-w-full">
      <DashTabs label={label} role="tablist">
        {tabs.map((tab) => (
          <button key={tab.value} type="button" role="tab" aria-selected={value === tab.value} className="dash-tab" onClick={() => onChange(tab.value)}>
            {tab.label}
          </button>
        ))}
      </DashTabs>
    </div>
  );
}

// ── Overlays ───────────────────────────────────────────────────────────────────────────

/** Closes on outside pointer-down and on Escape; returns focus to the trigger. */
export function usePopover(): { open: boolean; setOpen(open: boolean): void; ref: RefObject<HTMLDivElement | null>; toggle(): void } {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        (ref.current?.querySelector('[aria-haspopup]') as HTMLElement | null)?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return { open, setOpen, ref, toggle: useCallback(() => setOpen((o) => !o), []) };
}

/** Accessible modal dialog: labelled, Escape closes, focus moved in, trapped and restored. */
export function Dialog({ open, title, onClose, children, footer, side = false }: {
  open: boolean; title: string; onClose(): void; children: ReactNode; footer?: ReactNode; side?: boolean;
}) {
  const { t } = useBusinessT();
  const titleId = useId();
  const backdrop = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const close = () => closeRef.current();
    const previous = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []);
    // Focus the dialog shell — never an input/textarea/select. Autofocusing a field
    // opens the mobile keyboard before the member taps anything.
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'Tab') {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    // The page behind is held by the platform's counted scroll lock (lib/scrollLock.ts),
    // released with this effect — never a saved-and-restored inline style.
    const releaseScrollLock = acquireScrollLock('BusinessModal');
    const releaseKeyboardFit = backdrop.current && panel.current
      ? bindModalKeyboardFit({ backdrop: backdrop.current, panel: panel.current, body: body.current })
      : () => {};
    return () => {
      document.removeEventListener('keydown', onKey);
      releaseKeyboardFit();
      releaseScrollLock();
      const active = document.activeElement as HTMLElement | null;
      if (active && panel.current?.contains(active)) active.blur();
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      ref={backdrop}
      className={`platform-backdrop biz-modal-backdrop fixed inset-0 z-50 flex ${side ? 'justify-start' : 'items-end justify-center sm:items-center'} bg-black/60`}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={side
          ? 'platform-drawer biz-modal-drawer flex h-full w-full max-w-full flex-col border-r border-biz-border bg-biz-sidebar sm:w-[min(22rem,92vw)] sm:max-w-[92vw]'
          : 'platform-panel biz-modal-panel flex w-full max-h-[min(92dvh,92svh,92vh)] flex-col rounded-t-xl border border-biz-border bg-biz-surface sm:max-h-[min(90dvh,90svh,90vh)] sm:max-w-lg sm:rounded-xl'}
      >
        <div className="biz-modal-head sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-biz-border bg-biz-surface px-3 sm:px-4">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-bold text-biz-text">{title}</h2>
          <button type="button" className="biz-icon-btn shrink-0" onClick={onClose} aria-label={t('common.close')}><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div ref={body} className="biz-modal-body min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain p-3 sm:p-4">{children}</div>
        {footer && (
          <div className="biz-modal-footer flex w-full min-w-0 shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-t border-biz-border px-3 py-3 sm:px-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
