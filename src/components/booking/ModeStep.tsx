import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingMode } from '../../lib/bookings';
import { UiSegmented } from '../ui/Surface';
import { StepTitle } from './StepTitle';

const MODES: readonly BookingMode[] = ['video', 'standard'];

const LABEL: Record<BookingMode, 'bookingModeVideo' | 'bookingModeStandard'> = { video: 'bookingModeVideo', standard: 'bookingModeStandard' };
const HINT: Record<BookingMode, 'bookingModeVideoHint' | 'bookingModeStandardHint'> = { video: 'bookingModeVideoHint', standard: 'bookingModeStandardHint' };

/**
 * Face-to-Face (the HIMMIH video call) or Chat. Asked only for a service that offers both. The
 * owner, 2026-10-17: the labels short enough to fit ("deve ser Face-to-Face e Chat"), and each
 * explained in a few words, in small letters, right under its own button.
 */
export function ModeStep({ titleRef, value, onChange }: {
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  value: BookingMode;
  onChange: (mode: BookingMode) => void;
}) {
  const { t } = useLanguage();
  return (
    <section>
      <StepTitle titleRef={titleRef}>{t('bookingStepMode')}</StepTitle>
      <UiSegmented
        semantics="radiogroup"
        label={t('bookingStepMode')}
        options={MODES}
        value={value}
        onChange={onChange}
        renderLabel={(mode) => t(LABEL[mode])}
        className="ui-segmented--fill w-full"
      />
      {/* Two columns over the segmented control's own: its 4px padding and gap, each line under its option. */}
      <div className="mt-1.5 grid grid-cols-2 gap-1 px-1">
        {MODES.map((mode) => (
          <p key={mode} className="text-center text-[11px] font-semibold leading-snug text-muted-foreground">
            {t(HINT[mode])}
          </p>
        ))}
      </div>
    </section>
  );
}
