import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { createPin } from '../../lib/geoPinsClient';
import {
  PIN_CATEGORIES, PIN_VISIBILITIES, pinVisibilityLabel,
  type PinCategory, type PinTrackingMode, type PinVisibility,
} from '../../types/geoPin';
import { UiChips, UiSegmented } from '../ui/Surface';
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

const CATEGORY_CODES = PIN_CATEGORIES.map((c) => c.code);
const VISIBILITY_CODES = PIN_VISIBILITIES.map((v) => v.code);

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
          role="dialog"
          aria-modal="true"
          aria-label={t('pinsCreate')}
          className="ui-liquid-dialog ui-liquid-dialog--sheet relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto"
        >
          <div className="ui-sheet-head">
            <h3 className="ui-section-label">{t('pinsCreate')}</h3>
            <button type="button" onClick={onClose} aria-label={t('close')} className="ui-control">
              <X size={18} />
            </button>
          </div>

          <div className="space-y-4 px-4 pb-4">
            {/* Where the note will be left: the position, or why there is none yet. */}
            {status === 'error' ? (
              <p role="alert" className="text-sm font-semibold text-error">
                {error === 'orientation_permission_denied' ? t('pinsOrientationDenied') : t('pinsLocationError')}
              </p>
            ) : (
              <p className="ui-row-desc">
                {ready
                  ? <>
                      {placedPose!.latitude.toFixed(5)}, {placedPose!.longitude.toFixed(5)}
                      {placedPose!.accuracy != null && <> · ±{Math.round(placedPose!.accuracy)}m</>}
                    </>
                  : t('pinsCapturingLocation')}
              </p>
            )}

            <div>
              <p className="ui-field-label ui-field-label--inline mb-2">{t('pinCategory')}</p>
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
            </div>

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('pinTitleOptionalPlaceholder')}
              aria-label={t('pinTitleOptionalPlaceholder')}
              maxLength={80}
              className="ui-input"
            />
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('pinMessagePlaceholder')}
              aria-label={t('pinMessagePlaceholder')}
              maxLength={500}
              rows={3}
              autoFocus
              className="ui-input"
            />

            <div>
              <p className="ui-field-label ui-field-label--inline mb-2">{t('pinVisibility')}</p>
              <UiSegmented<PinVisibility>
                options={VISIBILITY_CODES}
                value={visibility}
                onChange={setVisibility}
                renderLabel={(code) => pinVisibilityLabel(code, t)}
                semantics="radiogroup"
                label={t('pinVisibility')}
                className="ui-segmented--fill w-full"
              />
            </div>

            <div className="ui-dialog-foot flex gap-2 pt-2">
              <button type="button" onClick={onClose} className="ui-pill flex-1">{t('cancel')}</button>
              <button type="button" onClick={handleSubmit} disabled={!canSubmit} className="ui-pill ui-pill--primary flex-1 disabled:opacity-60">
                {t('pinsPublish')}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
