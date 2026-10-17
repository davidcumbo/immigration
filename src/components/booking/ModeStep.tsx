import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { BookingMode } from '../../lib/bookings';
import { UiSegmented } from '../ui/Surface';
import { StepTitle } from './StepTitle';

const MODES: readonly BookingMode[] = ['video', 'standard'];

/** Face-to-face (the HIMMIH video call) or not. Asked only for a service that offers both. */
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
        renderLabel={(mode) => t(mode === 'video' ? 'bookingModeVideo' : 'bookingModeStandard')}
        className="w-full"
      />
    </section>
  );
}
