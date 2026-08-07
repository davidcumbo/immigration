import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, MapPin, Loader2, PlusCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { cn } from '../../lib/utils';
import { createPin } from '../../lib/geoPinsClient';
import { PIN_CATEGORIES, PIN_VISIBILITIES, type PinCategory, type PinTrackingMode, type PinVisibility } from '../../types/geoPin';
import { PIN_CATEGORY_ICON } from './PinCard';
import type { Pose } from '../../spatial-engine/types';

interface CreatePinModalProps {
  /**
   * Where the pin will be anchored. From the camera this is the point the user
   * aimed at; from the Pins page it is simply their current position. Null
   * means the position is still being acquired. There is deliberately no way
   * to type coordinates by hand.
   */
  placedPose: Pose | null;
  trackingMode: PinTrackingMode;
  /** Drives the location banner while the caller's spatial session warms up. */
  status?: 'idle' | 'detecting' | 'starting' | 'active' | 'error';
  error?: string | null;
  onClose: () => void;
  onCreated?: () => void;
}

export function CreatePinModal({ placedPose, trackingMode, status = 'active', error, onClose, onCreated }: CreatePinModalProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<PinCategory>('information');
  const [visibility, setVisibility] = useState<PinVisibility>('all');
  const [submitting, setSubmitting] = useState(false);

  const ready = !!placedPose && status !== 'error';
  // The note is the point of a pin; the title is optional (as in the design).
  const canSubmit = ready && message.trim().length > 0 && !submitting;

  const handleSubmit = async () => {
    if (!placedPose) return;
    setSubmitting(true);
    try {
      await createPin(placedPose, trackingMode, {
        title: title.trim() || message.trim().slice(0, 60),
        message,
        category,
        visibility,
      });
      addToast(t('pinCreatedSuccess'), 'success');
      onCreated?.();
      onClose();
    } catch (err: any) {
      addToast(err?.message || t('somethingWentWrong'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
          className="relative w-full sm:max-w-lg bg-surface border border-border rounded-sm p-6 md:p-8 max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-base font-semibold text-foreground">{t('pinsCreate')}</h3>
            <button onClick={onClose} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
              <X size={18} />
            </button>
          </div>

          <div className="mb-6 p-4 bg-surface-2 border border-border rounded-sm flex items-center gap-3 min-h-[52px]">
            {status === 'error' ? (
              <p className="text-xs font-bold text-red-500">{error === 'orientation_permission_denied' ? t('pinsOrientationDenied') : t('pinsLocationError')}</p>
            ) : ready ? (
              <>
                <MapPin size={16} className="text-accent shrink-0" />
                <p className="text-xs font-bold text-muted-foreground">
                  {placedPose!.latitude.toFixed(5)}, {placedPose!.longitude.toFixed(5)}
                  {placedPose!.accuracy != null && <> · ±{Math.round(placedPose!.accuracy)}m</>}
                </p>
              </>
            ) : (
              <>
                <Loader2 size={16} className="animate-spin text-accent shrink-0" />
                <p className="text-xs font-bold text-muted-foreground">{t('pinsCapturingLocation')}</p>
              </>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-xs font-bold text-muted-foreground mb-2">{t('pinCategory')}</p>
              <div className="grid grid-cols-2 gap-2">
                {PIN_CATEGORIES.map((c) => {
                  const Icon = PIN_CATEGORY_ICON[c.code];
                  return (
                    <button
                      key={c.code}
                      onClick={() => setCategory(c.code)}
                      className={cn(
                        'px-3 py-2 rounded-sm border text-xs font-semibold text-left flex items-center gap-2',
                        category === c.code ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-surface-2 border-border text-muted-foreground'
                      )}
                    >
                      <span className={cn('w-5 h-5 rounded-full flex items-center justify-center shrink-0', c.bg, c.fg)}>
                        <Icon size={11} />
                      </span>
                      {t(c.translationKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('pinTitleOptionalPlaceholder')}
              maxLength={80}
              className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('pinMessagePlaceholder')}
              maxLength={500}
              rows={3}
              autoFocus
              className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 resize-none"
            />

            <div>
              <p className="text-xs font-bold text-muted-foreground mb-2">{t('pinVisibility')}</p>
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
            </div>
          </div>

          <div className="flex gap-3 mt-8">
            <button onClick={onClose} className="flex-1 py-3 bg-surface-2 border border-border text-xs font-semibold text-foreground rounded-sm">
              {t('cancel')}
            </button>
            <button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="flex-1 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? <Loader2 className="animate-spin" size={14} /> : <PlusCircle size={14} />}
              {t('pinsPublish')}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
