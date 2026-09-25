import { Link } from 'react-router-dom';
import { useCrumb } from '../AdsManagerShell';
import { Card, PageHeader } from '../ui';

const TOPICS: Array<{ title: string; body: string; link?: { to: string; label: string } }> = [
  { title: 'How a campaign goes live', body: 'Build a draft, submit it, and its full budget is reserved from your prepaid balance. HIMMIH reviews every campaign by hand; paying never approves an ad. Approved campaigns start on their start date.', link: { to: '/campaigns/new', label: 'Create a campaign' } },
  { title: 'Ad delivery status', body: 'Ad delivery to HIMMIH members launches in a later phase. Until then you can prepare, fund and get campaigns approved; nothing is shown to members and nothing is spent.' },
  { title: 'Prepaid billing', body: 'Add funds by card on Stripe’s secure page. Unspent reservations return to your available balance when a campaign ends, is withdrawn or is not approved. History is append-only.', link: { to: '/billing', label: 'Open billing' } },
  { title: 'Audiences', body: 'Target by destination, where viewers are, language and context. Sensitive attributes are never available.', link: { to: '/audiences', label: 'See audiences' } },
  { title: 'Advertising policy', body: 'No fake documents, illegal border crossing, trafficking, impersonation of authorities or phishing. Claims such as "guaranteed visa" need senior review.' },
  { title: 'Verification', body: 'Immigration, education, insurance, financial and housing advertisers must be business-verified before their ads go live.', link: { to: '/verification', label: 'Verification' } },
];

export function Help() {
  useCrumb(null);
  return (
    <>
      <PageHeader title="Help" description="How HIMMIH Ads works." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TOPICS.map((topic) => (
          <Card key={topic.title} title={topic.title}>
            <p className="text-sm text-ads-text-2">{topic.body}</p>
            {topic.link && <Link to={topic.link.to} className="mt-3 inline-block text-sm font-semibold text-ads-accent-text hover:underline">{topic.link.label}</Link>}
          </Card>
        ))}
      </div>
    </>
  );
}
