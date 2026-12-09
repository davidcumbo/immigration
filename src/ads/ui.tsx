import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { bindModalKeyboardFit } from '../lib/modalKeyboardFit';
import { acquireScrollLock } from '../lib/scrollLock';
import {
  ArrowRight, Ban, CalendarClock, Check, CheckCircle2, CircleAlert, CircleDot, CircleSlash, Clock, Loader2, MoreHorizontal, PauseCircle, PencilLine, Play, X, XCircle,
} from 'lucide-react';
import { CTA_LABELS, STATUS_LABELS } from './format';
import { mediaUrl, videoUrl } from './api';
import { useAdsT } from './i18n';
import { DashTabs } from '../dashboard/DashKit';

/** Dialog footer cancel — icon on phones, label on larger screens. */
export function DialogCancelButton({ onClick, disabled, label }: {
  onClick(): void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button type="button" className="ads-btn" onClick={onClick} disabled={disabled} aria-label={label}>
      <X className="h-4 w-4" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** Dialog footer primary — arrow/check on phones; full label for desktop and a11y. */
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
      className="ads-btn-primary"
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

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="dash-enter mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-wider text-ads-accent-text">{eyebrow}</p>}
        <h1 className="break-words text-2xl font-bold tracking-tight text-ads-text sm:fs-30 sm:leading-tight">{title}</h1>
        {description && <div className="mt-1.5 text-sm text-ads-muted">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '', flush = false, description }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean; description?: ReactNode;
}) {
  return (
    <section className={`ads-card dash-enter ${className}`}>
      {(title || actions) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-3 px-3 pt-3 pb-1 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            {title && <h2 className="fs-14 font-semibold text-ads-text">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-ads-muted">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={flush ? '' : 'p-3 pt-3 sm:p-5 sm:pt-3'}>{children}</div>
    </section>
  );
}

export function MetricCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="ads-card dash-enter px-5 py-4">
      <p className="text-xs font-semibold text-ads-muted">{label}</p>
      <p className="mt-1.5 fs-26 font-bold leading-none tracking-tight text-ads-text">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-ads-muted">{hint}</p>}
    </div>
  );
}

// ── Status ─────────────────────────────────────────────────────────────────────────────

/** "Scheduled" is an approved campaign whose start is still in the future. */
export function displayStatus(status: string, startAt?: string | null): string {
  if (status === 'APPROVED' && startAt && Date.parse(startAt) > Date.now()) return 'SCHEDULED';
  return status;
}

const STATUS_ICON: Record<string, typeof Clock> = {
  ACTIVE: CircleDot,
  SCHEDULED: CalendarClock,
  APPROVED: CheckCircle2,
  LIMITED: CircleSlash,
  PENDING_REVIEW: Clock,
  PENDING_PAYMENT: Clock,
  PAUSED: PauseCircle,
  REJECTED: XCircle,
  SUSPENDED: Ban,
  COMPLETED: CheckCircle2,
  DRAFT: PencilLine,
};

/**
 * Restrained status: an icon shape plus a text label, so meaning never depends on colour.
 * Only live delivery states use the accent; everything else stays neutral (no red/yellow).
 */
export function StatusBadge({ status, startAt }: { status: string; startAt?: string | null }) {
  useAdsT(); // re-render on a language switch; the label itself comes from STATUS_LABELS' getters
  const shown = displayStatus(status, startAt);
  const Icon = STATUS_ICON[shown] ?? Clock;
  // SCHEDULED is derived here, not stored, but it has a label like every stored status.
  const label = STATUS_LABELS[shown] ?? shown;
  const tone = shown === 'ACTIVE'
    ? 'border-ads-accent text-ads-accent-text'
    : ['SCHEDULED', 'APPROVED', 'LIMITED'].includes(shown)
      ? 'border-ads-border-strong text-ads-text'
      : ['REJECTED', 'SUSPENDED'].includes(shown)
        ? 'border-ads-text-2 text-ads-text'
        : 'border-ads-border text-ads-muted';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />{label}
    </span>
  );
}

// ── Feedback ───────────────────────────────────────────────────────────────────────────

export function Spinner({ label }: { label?: string }) {
  const { t } = useAdsT();
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-ads-muted" role="status" data-static-shell="route">
      <Loader2 className="h-4 w-4 animate-spin platform-spinner" aria-hidden="true" />{label ?? t('common.loading')}…
    </div>
  );
}

export function Notice({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: 'neutral' | 'info'; icon?: ReactNode }) {
  return (
    <div role={tone === 'info' ? 'status' : undefined}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm ${tone === 'info' ? 'border-ads-accent bg-ads-accent-soft text-ads-text' : 'border-ads-border bg-ads-surface text-ads-text-2'}`}>
      {icon}<div className="min-w-0">{children}</div>
    </div>
  );
}

/** Every error message in red: border, icon and text (owner's rule, 2026-10-05). */
export function ErrorNote({ message, onRetry }: { message: string | null | undefined; onRetry?: () => void }) {
  const { t } = useAdsT();
  if (!message) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ads-danger bg-ads-surface px-3 py-2.5 text-sm">
      <span className="flex min-w-0 items-start gap-2 font-semibold text-ads-danger">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{message}
      </span>
      {onRetry && <button type="button" className="ads-btn" onClick={onRetry}>{t('common.tryAgain')}</button>}
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      {icon && <div className="mb-1 text-ads-muted">{icon}</div>}
      <p className="font-bold text-ads-text">{title}</p>
      {body && <div className="max-w-md text-sm text-ads-muted">{body}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// ── Form ───────────────────────────────────────────────────────────────────────────────

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="ads-field min-w-0 max-w-full">
      <label className="ads-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="ads-hint">{hint}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: {
  tabs: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void; label?: string;
}) {
  const { t } = useAdsT();
  return (
    // The dashboard's pill row with the sliding active pill.
    <div className="dash mb-4 max-w-full">
      <DashTabs label={label ?? t('common.sections')} role="tablist">
        {tabs.map((tab) => (
          <button key={tab.value} type="button" role="tab" aria-selected={value === tab.value} className="dash-tab" onClick={() => onChange(tab.value)}>
            {tab.label}
          </button>
        ))}
      </DashTabs>
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label, wrap = false }: {
  options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void; label: string;
  /** Lets the options flow onto a second line in a narrow card (the five languages) instead of overflowing. */
  wrap?: boolean;
}) {
  return (
    <div className={wrap ? 'ads-segmented ads-segmented-wrap' : 'ads-segmented'} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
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

/**
 * Accessible modal dialog: labelled, Escape to close, focus moved in and restored on close,
 * Tab kept inside while open.
 */
export function Dialog({ open, title, onClose, children, footer, wide = false, side = false }: {
  open: boolean; title: string; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean; side?: boolean;
}) {
  const { t } = useAdsT();
  const titleId = useId();
  const backdrop = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Callers pass inline closures; reading the latest through a ref keeps the effect below from
  // re-running (and moving focus) on every parent render while the dialog is open.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onClose = () => closeRef.current();
    const previous = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []);
    // Focus the dialog shell — never an input/textarea/select. Autofocusing a field
    // opens the mobile keyboard before the member taps anything.
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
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
    const releaseScrollLock = acquireScrollLock('AdsModal');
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
      className={`platform-backdrop ads-modal-backdrop fixed inset-0 z-50 flex ${side ? 'justify-start' : 'items-end justify-center sm:items-center'} bg-black/60`}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={side
          ? 'platform-drawer ads-modal-drawer flex h-full w-full max-w-full flex-col border-r border-ads-border bg-ads-sidebar sm:w-[min(22rem,92vw)] sm:max-w-[92vw]'
          : `platform-panel ads-modal-panel flex w-full max-h-[min(92dvh,92svh,92vh)] flex-col rounded-t-xl border border-ads-border bg-ads-surface sm:max-h-[min(90dvh,90svh,90vh)] sm:rounded-xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        <div className="ads-modal-head sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-ads-border bg-ads-surface px-3 sm:px-4">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-bold text-ads-text">{title}</h2>
          <button type="button" className="ads-icon-btn shrink-0" onClick={onClose} aria-label={t('common.close')}><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div ref={body} className="ads-modal-body min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain p-3 sm:p-4">{children}</div>
        {footer && (
          <div className="ads-modal-footer flex w-full min-w-0 shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-t border-ads-border px-3 py-3 sm:px-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Ads-specific ───────────────────────────────────────────────────────────────────────

export interface PreviewCreative {
  headline: string;
  primary_text?: string | null;
  cta: string;
  destination_host?: string | null;
  media_key?: string | null;
  /** A VIDEO creative's poster image; `media_key` is then the MP4. */
  poster_key?: string | null;
  format?: string | null;
  width?: number | null;
  height?: number | null;
}

/** The still that stands for a creative: its image, or a video's poster. */
export function creativeStillUrl(creative: { media_key?: string | null; poster_key?: string | null }): string | undefined {
  return mediaUrl(creative.poster_key ?? creative.media_key);
}

/** The "this is a video" mark laid over a poster. */
export function VideoBadge({ className = '', small = false }: { className?: string; small?: boolean }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none flex ${small ? 'h-5 w-5' : 'h-7 w-7'} items-center justify-center rounded-full bg-black/60 text-white ${className}`}>
      <Play className={`ml-0.5 ${small ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'}`} fill="currentColor" />
    </span>
  );
}

/**
 * How the ad will render in the Feed once delivery launches. Every ad is labelled "Sponsored"
 * with the advertiser's name and carries the transparency menu. Advertiser text is rendered as
 * React text nodes (escaped); there is no HTML path for advertiser content in HIMMIH Ads.
 *
 * The "Sponsored" label is shown in the Ads Manager's language — each HIMMIH reader sees it in
 * their own, so no single language is the right one here; this used to hard-code English AND
 * Portuguese side by side to cover both, which is what one language per reader replaces.
 */
export function AdPreview({ creative, advertiser, compact = false }: { creative: PreviewCreative; advertiser: string; compact?: boolean }) {
  const { t } = useAdsT();
  const src = creativeStillUrl(creative);
  // A video creative plays here (staff review it in full before approving it); the compact card
  // in pickers shows its poster with the video mark.
  const video = creative.format === 'VIDEO' ? videoUrl(creative.media_key) : undefined;
  return (
    <article className="overflow-hidden rounded-lg border border-ads-border bg-ads-surface" aria-label={t('preview.aria')}>
      <header className="flex items-center justify-between px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ads-text">{advertiser}</p>
          <p className="text-xs text-ads-muted">{t('preview.sponsored')}</p>
        </div>
        <span className="text-ads-muted" title={t('preview.transparencyMenu')}>
          <MoreHorizontal className="h-5 w-5" aria-label={t('preview.options')} />
        </span>
      </header>
      {!compact && creative.primary_text && <p className="whitespace-pre-line px-3 pb-2 text-sm text-ads-text-2">{creative.primary_text}</p>}
      <div className="relative aspect-[1.91/1] w-full bg-ads-surface-2">
        {video && !compact
          ? (
            // Width-first contain — avoid fill+contain collapse on Safari for landscape creatives.
            <video
              src={video}
              poster={src}
              controls
              muted
              playsInline
              preload="none"
              className="absolute inset-x-0 top-1/2 h-auto max-h-full w-full -translate-y-1/2 bg-black object-contain"
            />
          )
          : src ? <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" /> : null}
        {video && compact && <VideoBadge className="absolute left-2 top-2" />}
      </div>
      <footer className="flex items-center justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0">
          {creative.destination_host && <p className="truncate fs-11 uppercase text-ads-muted">{creative.destination_host}</p>}
          <p className="truncate text-sm font-bold text-ads-text">{creative.headline || t('preview.headlinePlaceholder')}</p>
        </div>
        <span className="shrink-0 rounded-md bg-ads-accent px-2.5 py-1 text-xs font-extrabold text-black">{CTA_LABELS[creative.cta] ?? t('cta.LEARN_MORE')}</span>
      </footer>
    </article>
  );
}

export function BudgetBar({ spent, total, label }: { spent: number; total: number; label?: string }) {
  const { t } = useAdsT();
  const pct = total > 0 ? Math.min(100, Math.round((spent / total) * 100)) : 0;
  return (
    <div className="ads-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? t('common.budgetSpent')}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
