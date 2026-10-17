import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { ServicePublic } from '../../lib/serviceCatalog';
import { ServiceCard } from './ServiceCard';
import { StepTitle } from './StepTitle';

/** The customer's choice of service. The caller offers only the services that can be booked now. */
export function ServiceStep({ titleRef, services, selectedId, videoOpen, onSelect }: {
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  services: readonly ServicePublic[];
  selectedId: string | null;
  videoOpen: boolean;
  onSelect: (service: ServicePublic) => void;
}) {
  const { t } = useLanguage();
  return (
    <section>
      <StepTitle titleRef={titleRef}>{t('bookingStepService')}</StepTitle>
      <div role="group" aria-label={t('bookingStepService')} className="grid gap-3">
        {services.map((service) => (
          <ServiceCard
            key={service.id}
            variant="select"
            service={service}
            selected={service.id === selectedId}
            videoOpen={videoOpen}
            onSelect={() => onSelect(service)}
          />
        ))}
      </div>
    </section>
  );
}
