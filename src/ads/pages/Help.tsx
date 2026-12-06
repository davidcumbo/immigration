import { Link } from 'react-router-dom';
import { useAds } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import type { AdsPermission } from '../permissions';
import { Card, PageHeader } from '../ui';
import { useAdsT } from '../i18n';

// Title, body and link label are read through t(): help.<key>.title|body|link.
// The text is for everyone; the link only for a role that can open where it goes.
const TOPICS: Array<{ key: string; to?: string; needs?: AdsPermission }> = [
  { key: 'education', to: '/formacao' },
  { key: 'goLive', to: '/campaigns/new', needs: 'campaigns.write' },
  { key: 'delivery' },
  { key: 'billing', to: '/billing', needs: 'billing.read' },
  { key: 'audiences', to: '/audiences', needs: 'reports.read' },
  { key: 'policy' },
  { key: 'verification', to: '/verification', needs: 'account.manage' },
];

export function Help() {
  useCrumb(null);
  const { t } = useAdsT();
  const { can } = useAds();
  return (
    <>
      <PageHeader title={t('nav.help')} description={t('help.description')} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TOPICS.map((topic) => (
          <Card key={topic.key} title={t(`help.${topic.key}.title`)}>
            <p className="text-sm text-ads-text-2">{t(`help.${topic.key}.body`)}</p>
            {topic.to && (!topic.needs || can(topic.needs)) && <Link to={topic.to} className="mt-3 inline-block text-sm font-semibold text-ads-accent-text hover:underline">{t(`help.${topic.key}.link`)}</Link>}
          </Card>
        ))}
      </div>
    </>
  );
}
