import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ThumbsUp, ThumbsDown, Check, Loader2, Send } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { cn } from '../../lib/utils';
import { REPORT_REASONS } from '../../lib/reportReasons';
import { setReaction, reportPin, updatePin, deletePin } from '../../lib/geoPinsClient';
import { listGeoPinComments, postGeoPinComment } from '../../lib/pinMapAvatarsClient';
import type { GeoPinComment } from '../../types/pinMapAvatar';
import {
  PIN_CATEGORIES, PIN_VISIBILITIES, pinCategoryLabel, pinVisibilityLabel,
  type NearbyGeoPin, type PinCategory, type PinVisibility,
} from '../../types/geoPin';
import { UiChips, UiSegmented } from '../ui/Surface';

interface PinDetailSheetProps {
  pin: NearbyGeoPin;
  currentUserId: string | null;
  isAdmin: boolean;
  onClose: () => void;
  onChanged: () => void;
  floating?: boolean;
}

const CATEGORY_CODES = PIN_CATEGORIES.map((c) => c.code);
const VISIBILITY_CODES = PIN_VISIBILITIES.map((v) => v.code);

export function PinDetailSheet({ pin, currentUserId, isAdmin, onClose, onChanged, floating = false }: PinDetailSheetProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [customReason, setCustomReason] = useState('');

  const [title, setTitle] = useState(pin.title);
  const [message, setMessage] = useState(pin.message || '');
  const [category, setCategory] = useState<PinCategory>(pin.category);
  const [visibility, setVisibility] = useState<PinVisibility>(pin.visibility);

  const isOwner = !!currentUserId && currentUserId === pin.user_id;
  const canModerate = isOwner || isAdmin;
  const canSubmitReport = !!reportReason && (reportReason !== 'other' || customReason.trim().length > 0);

  const react = async (reaction: 'like' | 'dislike') => {
    if (busy) return;
    setBusy(true);
    try {
      await setReaction(pin.id, pin.user_reaction === reaction ? null : reaction);
      onChanged();
    } catch (err: any) {
      addToast(err?.message || t('somethingWentWrong'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitReport = async () => {
    if (!canSubmitReport) return;
    setBusy(true);
    try {
      const finalReason = reportReason === 'other' ? customReason.trim() : (reportReason as string);
      await reportPin(pin.id, pin.user_id, finalReason);
      addToast(t('toastPostReported'), 'success');
      setShowReport(false);
    } catch (err: any) {
      addToast(err?.message || t('somethingWentWrong'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await updatePin(pin.id, { title, message, category, visibility });
      addToast(t('pinUpdatedSuccess'), 'success');
      setEditing(false);
      onChanged();
      onClose();
    } catch (err: any) {
      addToast(err?.message || t('somethingWentWrong'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(t('confirmDeletePin'))) return;
    setBusy(true);
    try {
      await deletePin(pin.id);
      addToast(t('pinDeletedSuccess'), 'success');
      onChanged();
      onClose();
    } catch (err: any) {
      addToast(err?.message || t('somethingWentWrong'), 'error');
      setBusy(false);
    }
  };

  if (showReport) {
    return (
      <AnimatePresence>
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => !busy && setShowReport(false)}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('report')}
            className="ui-liquid-dialog relative w-full max-w-sm overflow-hidden max-h-[85vh] flex flex-col"
          >
            <div className="ui-sheet-head">
              <h3 className="ui-section-label">{t('report')}</h3>
              <button type="button" onClick={() => setShowReport(false)} disabled={busy} aria-label={t('close')} className="ui-control">
                <X size={18} />
              </button>
            </div>
            <p className="ui-row-desc px-4 pb-2 text-center">{t('selectReportReason')}</p>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="divide-y divide-border">
                {REPORT_REASONS.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    role="radio"
                    aria-checked={reportReason === r.code}
                    onClick={() => setReportReason(r.code)}
                    disabled={busy}
                    className="ui-row w-full text-left disabled:opacity-60"
                  >
                    <span className="ui-row-title">{t(r.translationKey)}</span>
                    {reportReason === r.code && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
              {reportReason === 'other' && (
                <div className="p-4">
                  <textarea
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder={t('reportReasonOtherPlaceholder')}
                    aria-label={t('reportReasonOtherPlaceholder')}
                    rows={3}
                    autoFocus
                    className="ui-input"
                  />
                </div>
              )}
            </div>
            <div className="ui-dialog-foot flex shrink-0 gap-2 border-t border-border p-4">
              <button type="button" onClick={() => setShowReport(false)} disabled={busy} className="ui-pill flex-1 disabled:opacity-60">
                {t('cancel')}
              </button>
              <button type="button" onClick={submitReport} disabled={busy || !canSubmitReport} className="ui-pill ui-pill--primary flex-1 disabled:opacity-60">
                {t('report')}
              </button>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      <div className={cn(
        'fixed inset-0 z-[10000] flex p-4',
        floating ? 'pointer-events-none items-end justify-center md:items-center md:justify-end md:p-6' : 'items-center justify-center'
      )}>
        {!floating && <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        />}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: floating ? 18 : 0 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: floating ? 18 : 0 }}
          role="dialog"
          aria-modal={!floating}
          aria-label={editing ? t('editPin') : pin.title}
          className={cn('ui-liquid-dialog relative pointer-events-auto w-full max-w-md overflow-y-auto', floating ? 'max-h-[72vh] mb-16 md:mb-0' : 'max-h-[85vh]')}
        >
          <div className="ui-sheet-head">
            {editing ? <h3 className="ui-section-label">{t('editPin')}</h3> : <h3 className="ui-row-title">{pin.title}</h3>}
            <button type="button" onClick={onClose} aria-label={t('close')} className="ui-control">
              <X size={18} />
            </button>
          </div>

          {!editing ? (
            <div className="space-y-3 px-4 pb-4">
              <p className="ui-row-desc">{pinCategoryLabel(pin.category, t)} · {pinVisibilityLabel(pin.visibility, t)}</p>
              {pin.message && <p className="ui-row-title whitespace-pre-wrap">{pin.message}</p>}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => react('like')}
                  disabled={busy}
                  aria-pressed={pin.user_reaction === 'like'}
                  aria-label={t('like')}
                  className={cn('ui-chip disabled:opacity-60', pin.user_reaction === 'like' && 'ui-chip--on')}
                >
                  <ThumbsUp size={14} /> {pin.like_count}
                </button>
                <button
                  type="button"
                  onClick={() => react('dislike')}
                  disabled={busy}
                  aria-pressed={pin.user_reaction === 'dislike'}
                  aria-label={t('pinsDislike')}
                  className={cn('ui-chip disabled:opacity-60', pin.user_reaction === 'dislike' && 'ui-chip--on')}
                >
                  <ThumbsDown size={14} /> {pin.dislike_count}
                </button>
                {!isOwner && (
                  <button type="button" onClick={() => setShowReport(true)} className="ui-chip ml-auto">
                    {t('report')}
                  </button>
                )}
              </div>

              {canModerate && (
                <div className="ui-dialog-foot flex gap-2 border-t border-border pt-4">
                  <button type="button" onClick={() => setEditing(true)} className="ui-pill flex-1">{t('edit')}</button>
                  <button type="button" onClick={remove} disabled={busy} className="ui-pill flex-1 disabled:opacity-60">{t('delete')}</button>
                </div>
              )}

              <PinSpeechThread pinId={pin.id} onPosted={onChanged} />
            </div>
          ) : (
            <div className="space-y-4 px-4 pb-4">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label={t('pinTitleOptionalPlaceholder')}
                maxLength={80}
                className="ui-input"
              />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                aria-label={t('pinMessagePlaceholder')}
                maxLength={500}
                rows={3}
                className="ui-input"
              />
              <UiChips
                options={CATEGORY_CODES}
                selected={[category]}
                mode="single"
                label={t('pinCategory')}
                onToggle={(code) => {
                  const picked = PIN_CATEGORIES.find((c) => c.code === code);
                  if (picked) setCategory(picked.code);
                }}
                renderLabel={(code) => t(PIN_CATEGORIES.find((c) => c.code === code)?.translationKey ?? code)}
              />
              <UiSegmented<PinVisibility>
                options={VISIBILITY_CODES}
                value={visibility}
                onChange={setVisibility}
                renderLabel={(code) => pinVisibilityLabel(code, t)}
                semantics="radiogroup"
                label={t('pinVisibility')}
                className="ui-segmented--fill w-full"
              />
              <div className="ui-dialog-foot flex gap-2 pt-2">
                <button type="button" onClick={() => setEditing(false)} disabled={busy} className="ui-pill flex-1 disabled:opacity-60">
                  {t('cancel')}
                </button>
                <button type="button" onClick={saveEdit} disabled={busy || !title.trim()} className="ui-pill ui-pill--primary flex-1 disabled:opacity-60">
                  {t('save')}
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

/** Lightweight public speech on a pin — polled, appears as map bubbles. */
function PinSpeechThread({ pinId, onPosted }: { pinId: string; onPosted: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [comments, setComments] = useState<GeoPinComment[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void listGeoPinComments(pinId)
        .then((rows) => { if (alive) setComments(rows); })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 12_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [pinId]);

  const send = async () => {
    if (busy || !draft.trim()) return;
    setBusy(true);
    try {
      await postGeoPinComment(pinId, draft);
      setDraft('');
      const rows = await listGeoPinComments(pinId);
      setComments(rows);
      onPosted();
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('somethingWentWrong'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-border pt-3">
      <p className="ui-section-label mb-2">{t('pinsSpeech')}</p>
      <div className="mb-3 max-h-36 space-y-2 overflow-y-auto">
        {comments.length === 0 ? (
          <p className="ui-row-desc">{t('pinsSpeechEmpty')}</p>
        ) : comments.map((comment) => (
          <div key={comment.id} className="rounded-sm bg-background/60 px-2.5 py-2">
            <p className="text-[11px] font-bold text-muted-foreground">
              {comment.author_name || comment.author_username || '…'}
            </p>
            <p className="text-sm font-semibold text-foreground whitespace-pre-wrap">{comment.body}</p>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={280}
          placeholder={t('pinsSpeechPlaceholder')}
          aria-label={t('pinsSpeechPlaceholder')}
          className="ui-input flex-1"
          onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
        />
        <button type="button" onClick={() => void send()} disabled={busy || !draft.trim()} className="ui-pill ui-pill--primary disabled:opacity-60" aria-label={t('send')}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
        </button>
      </div>
    </div>
  );
}
