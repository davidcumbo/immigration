import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ThumbsUp, ThumbsDown, Flag, Pencil, Trash2, Loader2, AlertCircle, Check } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { cn } from '../../lib/utils';
import { REPORT_REASONS } from '../../lib/reportReasons';
import { setReaction, reportPin, updatePin, deletePin } from '../../lib/geoPinsClient';
import {
  PIN_CATEGORIES, PIN_VISIBILITIES, pinCategoryLabel, pinVisibilityLabel,
  type NearbyGeoPin, type PinCategory, type PinVisibility,
} from '../../types/geoPin';

interface PinDetailSheetProps {
  pin: NearbyGeoPin;
  currentUserId: string | null;
  isAdmin: boolean;
  onClose: () => void;
  onChanged: () => void;
  floating?: boolean;
}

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
            className="relative w-full max-w-sm bg-surface rounded-sm border border-border overflow-hidden max-h-[85vh] flex flex-col"
          >
            <div className="p-6 pb-4 text-center shrink-0">
              <div className="w-16 h-16 bg-accent/10 rounded-sm border border-accent/20 flex items-center justify-center mx-auto mb-4">
                <AlertCircle className="text-accent" size={32} />
              </div>
              <h3 className="text-base font-semibold text-foreground mb-2">{t('report')}</h3>
              <p className="text-muted-foreground text-sm leading-relaxed font-semibold">{t('selectReportReason')}</p>
            </div>
            <div className="px-6 overflow-y-auto flex-1 min-h-0 space-y-2">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r.code}
                  onClick={() => setReportReason(r.code)}
                  disabled={busy}
                  className={cn(
                    'w-full text-left px-4 py-2.5 rounded-sm border text-sm font-semibold transition-all disabled:opacity-50',
                    reportReason === r.code ? 'bg-accent/10 border-accent text-accent' : 'bg-surface-2 border-border text-foreground hover:border-accent/30'
                  )}
                >
                  {t(r.translationKey)}
                </button>
              ))}
              {reportReason === 'other' && (
                <textarea
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder={t('reportReasonOtherPlaceholder')}
                  rows={3}
                  autoFocus
                  className="w-full bg-surface border border-border rounded-sm px-4 py-3 text-sm focus:outline-none focus:border-accent/50 transition-all text-foreground placeholder-muted-foreground/60 font-semibold resize-none"
                />
              )}
            </div>
            <div className="p-6 pt-4 flex gap-3 shrink-0 border-t border-border mt-4">
              <button onClick={() => setShowReport(false)} disabled={busy} className="flex-1 py-3 bg-surface-2 text-foreground font-semibold text-sm rounded-sm border border-border disabled:opacity-50">
                {t('cancel')}
              </button>
              <button onClick={submitReport} disabled={busy || !canSubmitReport} className="flex-1 py-3 bg-accent text-accent-foreground font-semibold text-sm rounded-sm border border-accent disabled:opacity-50 flex items-center justify-center gap-2">
                {busy ? <Loader2 size={16} className="animate-spin" /> : t('report')}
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
          className={cn('relative pointer-events-auto w-full max-w-md bg-surface border border-border p-6 overflow-y-auto', floating ? 'rounded-2xl max-h-[72vh] mb-16 md:mb-0 shadow-[0_18px_50px_rgba(0,0,0,0.55)]' : 'rounded-sm max-h-[85vh]')}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-foreground">{editing ? t('editPin') : pin.title}</h3>
            <button onClick={onClose} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
              <X size={18} />
            </button>
          </div>

          {!editing ? (
            <>
              <p className="text-xs font-bold text-muted-foreground mb-3">{pinCategoryLabel(pin.category, t)} · {pinVisibilityLabel(pin.visibility, t)}</p>
              {pin.message && <p className="text-sm font-semibold text-foreground mb-6 leading-relaxed whitespace-pre-wrap">{pin.message}</p>}

              <div className="flex items-center gap-2 mb-6">
                <button
                  onClick={() => react('like')}
                  disabled={busy}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-2 rounded-sm border text-xs font-semibold transition-all disabled:opacity-50',
                    pin.user_reaction === 'like' ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface-2 border-border text-muted-foreground'
                  )}
                >
                  <ThumbsUp size={14} /> {pin.like_count}
                </button>
                <button
                  onClick={() => react('dislike')}
                  disabled={busy}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-2 rounded-sm border text-xs font-semibold transition-all disabled:opacity-50',
                    pin.user_reaction === 'dislike' ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface-2 border-border text-muted-foreground'
                  )}
                >
                  <ThumbsDown size={14} /> {pin.dislike_count}
                </button>
                {!isOwner && (
                  <button onClick={() => setShowReport(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-sm border border-border bg-surface-2 text-muted-foreground text-xs font-semibold ml-auto">
                    <Flag size={14} /> {t('report')}
                  </button>
                )}
              </div>

              {canModerate && (
                <div className="flex gap-3 pt-4 border-t border-border">
                  <button onClick={() => setEditing(true)} className="flex-1 py-3 bg-surface-2 border border-border text-xs font-semibold text-foreground rounded-sm flex items-center justify-center gap-2">
                    <Pencil size={14} /> {t('edit')}
                  </button>
                  <button onClick={remove} disabled={busy} className="flex-1 py-3 bg-surface-2 border border-border text-xs font-semibold text-foreground rounded-sm flex items-center justify-center gap-2 disabled:opacity-50">
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {t('delete')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50"
              />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={500}
                rows={3}
                className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 resize-none"
              />
              <div className="grid grid-cols-2 gap-2">
                {PIN_CATEGORIES.map((c) => (
                  <button
                    key={c.code}
                    onClick={() => setCategory(c.code)}
                    className={cn(
                      'px-3 py-2 rounded-sm border text-xs font-semibold text-left',
                      category === c.code ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface-2 border-border text-muted-foreground'
                    )}
                  >
                    {t(c.translationKey)}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {PIN_VISIBILITIES.map((v) => (
                  <button
                    key={v.code}
                    onClick={() => setVisibility(v.code)}
                    className={cn(
                      'flex-1 px-3 py-2 rounded-sm border text-xs font-semibold',
                      visibility === v.code ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface-2 border-border text-muted-foreground'
                    )}
                  >
                    {t(v.translationKey)}
                  </button>
                ))}
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setEditing(false)} disabled={busy} className="flex-1 py-3 bg-surface-2 border border-border text-xs font-semibold text-foreground rounded-sm disabled:opacity-50">
                  {t('cancel')}
                </button>
                <button onClick={saveEdit} disabled={busy || !title.trim()} className="flex-1 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm disabled:opacity-50 flex items-center justify-center gap-2">
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {t('save')}
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
