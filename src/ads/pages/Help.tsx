import { Link } from 'react-router-dom';
import { useCrumb } from '../AdsManagerShell';
import { Card, PageHeader } from '../ui';
import { useAdsT } from '../i18n';

// Title, body and link label are read through t(): help.<key>.title|body|link.
const TOPICS: Array<{ key: string; to?: string }> = [
  { key: 'goLive', to: '/campaigns/new' },
  { key: 'delivery' },
  { key: 'billing', to: '/billing' },
  { key: 'audiences', to: '/audiences' },
  { key: 'policy' },
  { key: 'verification', to: '/verification' },
];

export function Help() {
  useCrumb(null);
  const { t } = useAdsT();
  return (
    <>
      <PageHeader title={t('nav.help')} description={t('help.description')} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TOPICS.map((topic) => (
          <Card key={topic.key} title={t(`help.${topic.key}.title`)}>
            <p className="text-sm text-ads-text-2">{t(`help.${topic.key}.body`)}</p>
            {topic.to && <Link to={topic.to} className="mt-3 inline-block text-sm font-semibold text-ads-accent-text hover:underline">{t(`help.${topic.key}.link`)}</Link>}
          </Card>
        ))}
      </div>
    </>
  );
}
