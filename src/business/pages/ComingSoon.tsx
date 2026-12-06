import { Briefcase, Compass, Handshake, Link2, Megaphone, Store } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '../ui';
import { useBusinessT } from '../i18n';

const ICONS = {
  talent: Briefcase,
  partners: Handshake,
  ads: Megaphone,
  market: Store,
  relocation: Compass,
  conexoes: Link2,
} as const;

/** A product area whose rollout flag is off (or not built yet): says so, offers nothing that acts. */
export function ComingSoon({ product }: { product: keyof typeof ICONS }) {
  const { t } = useBusinessT();
  const Icon = ICONS[product];
  return (
    <div className="flex flex-col gap-5" data-testid={`business-coming-soon-${product}`}>
      <PageHeader title={t(`product.${product}.title`)} description={t(`product.${product}.body`)} />
      <Card>
        <EmptyState icon={<Icon className="h-6 w-6" aria-hidden="true" />} title={t('product.comingSoon')} body={t(`product.${product}.soon`)} />
      </Card>
    </div>
  );
}
