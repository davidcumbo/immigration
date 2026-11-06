import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, ChevronRight, Gem, Handshake, ScrollText, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { PartnerReview } from '../partners/PartnerReview';
import { AdminPlans } from '../plans/AdminPlans';
import { AdminPanfilo } from '../panfilo/AdminPanfilo';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner } from '../ui';
import { countryName, formatDateTime, orgTypeLabel } from '../format';
import { useBusinessT } from '../i18n';

interface QueueItem {
  id: string;
  organization_id: string;
  organization_name: string;
  org_type: string;
  country_code: string;
  created_at: string;
  submitted_by: string | null;
}

interface Setting { key: string; value: unknown; description: string | null }

interface Queue {
  verifications: QueueItem[];
  settings: Setting[];
}

const SECTIONS = [
  { id: 'verifications', icon: BadgeCheck },
  { id: 'partners', icon: Handshake },
  { id: 'plans', icon: Gem },
  { id: 'panfilo', icon: Sparkles },
  { id: 'policies', icon: ScrollText },
  { id: 'settings', icon: SlidersHorizontal },
] as const;
type Section = typeof SECTIONS[number]['id'];

/** Policies staff can adjust; everything else in business_settings is a product switch. */
const POLICY_KEYS = [
  'business.organizations.requireLocation',
  'business.organizations.maxPerAccount',
  'business.verification.requireRegistrationNumber',
  'business.verification.requireWebsite',
];
const POLICY_TEXTS = ['verification', 'location', 'talent', 'partners', 'privacy', 'conduct'] as const;

/** One setting: a switch for true/false, a number field for numbers. Only Business administrators change it. */
function SettingRow({ setting, canChange, onChanged }: { setting: Setting; canChange: boolean; onChanged(): void }) {
  const { t } = useBusinessT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(typeof setting.value === 'number' ? String(setting.value) : '');
  const label = t(`settings.${setting.key}`);
  const translated = label !== `settings.${setting.key}`;
  const name = translated ? label : setting.key;

  async function save(value: unknown) {
    setBusy(true);
    setError(null);
    try {
      await rpc('business_admin_update_setting', { p_key: setting.key, p_value: value });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-biz-text">{name}</span>
          {!translated && setting.description && <span className="block text-xs text-biz-muted">{setting.description}</span>}
          <span className="block font-mono text-[11px] text-biz-muted">{setting.key}</span>
        </span>
        {typeof setting.value === 'boolean' ? (
          <button type="button" role="switch" aria-checked={setting.value} aria-label={name} disabled={!canChange || busy}
            onClick={() => void save(!setting.value)}
            className={setting.value ? 'biz-btn-primary min-w-[88px] justify-center' : 'biz-btn min-w-[88px] justify-center'}>
            {setting.value ? t('admin.on') : t('admin.off')}
          </button>
        ) : typeof setting.value === 'number' ? (
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const next = Number(draft); if (Number.isInteger(next) && next !== setting.value) void save(next); }}>
            <input className="biz-input w-24" type="number" inputMode="numeric" min={1} max={50} step={1} value={draft} disabled={!canChange || busy}
              aria-label={name} onChange={(e) => setDraft(e.target.value)} />
            {canChange && <button type="submit" className="biz-btn" disabled={busy || Number(draft) === setting.value}>{t('common.save')}</button>}
          </form>
        ) : (
          <span className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{JSON.stringify(setting.value)}</span>
        )}
      </div>
      <ErrorNote message={error} />
    </li>
  );
}

function SettingsList({ settings, canChange, onChanged }: { settings: Setting[]; canChange: boolean; onChanged(): void }) {
  return (
    <ul className="divide-y divide-biz-border">
      {settings.map((setting) => <SettingRow key={`${setting.key}:${JSON.stringify(setting.value)}`} setting={setting} canChange={canChange} onChanged={onChanged} />)}
    </ul>
  );
}

export function Admin() {
  const { bootstrap, refresh } = useBusiness();
  const { t } = useBusinessT();
  const [params, setParams] = useSearchParams();
  const section = (SECTIONS.some((s) => s.id === params.get('s')) ? params.get('s') : 'verifications') as Section;
  const queue = useRpc<Queue>('business_admin_queue', {});
  const isAdmin = Boolean(bootstrap?.access.is_business_admin);
  const settings = queue.data?.settings ?? [];
  const policies = POLICY_KEYS.map((key) => settings.find((s) => s.key === key)).filter((s): s is Setting => Boolean(s));
  const switches = settings.filter((s) => !POLICY_KEYS.includes(s.key));
  // A changed setting can change what the app shows (flags reach it through bootstrap).
  const changed = () => { queue.reload(); void refresh(); };

  return (
    <div className="flex flex-col gap-5" data-testid="business-admin">
      <PageHeader eyebrow={t('nav.section.staff')} title={t('admin.title')} description={t('admin.description')} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('admin.title')}>
        {SECTIONS.map(({ id, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={section === id}
            className={section === id ? 'biz-btn-primary' : 'biz-btn'}
            onClick={() => setParams(id === 'verifications' ? {} : { s: id }, { replace: true })}>
            <Icon className="h-4 w-4" aria-hidden="true" />{t(`admin.tab.${id}`)}
            {id === 'verifications' && queue.data && queue.data.verifications.length > 0 && (
              <span className="rounded-full bg-biz-surface-2 px-1.5 text-xs font-bold text-biz-text">{queue.data.verifications.length}</span>
            )}
          </button>
        ))}
      </div>
      <ErrorNote message={queue.error} onRetry={queue.reload} />
      {section === 'partners' ? <PartnerReview /> : section === 'plans' ? <AdminPlans /> : section === 'panfilo' ? <AdminPanfilo /> : !queue.data && !queue.error ? <Spinner /> : queue.data && (
        <>
          {section === 'verifications' && (
            <Card title={t('admin.queue', { count: queue.data.verifications.length })} flush>
              {queue.data.verifications.length === 0 ? <EmptyState title={t('admin.queueEmpty')} /> : (
                <ul className="divide-y divide-biz-border">
                  {queue.data.verifications.map((item) => (
                    <li key={item.id}>
                      <Link to={`/admin/verifications/${item.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-biz-surface-2">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold text-biz-text">{item.organization_name}</span>
                          <span className="block text-xs text-biz-muted">
                            {orgTypeLabel(item.org_type)} · {countryName(item.country_code)} · {formatDateTime(item.created_at)}{item.submitted_by ? ` · ${item.submitted_by}` : ''}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-biz-accent-text">{t('admin.review')}<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {section === 'policies' && (
            <>
              <Card title={t('admin.policies')} description={t('admin.policiesDescription')}>
                <ul className="flex flex-col gap-3 text-sm text-biz-text-2">
                  {POLICY_TEXTS.map((key) => (
                    <li key={key}><span className="font-bold text-biz-text">{t(`admin.policy.${key}.title`)}</span> {t(`admin.policy.${key}.body`)}</li>
                  ))}
                </ul>
              </Card>
              <Card title={t('admin.rules')} description={t('admin.rulesDescription')} flush>
                <SettingsList settings={policies} canChange={isAdmin} onChanged={changed} />
              </Card>
              {!isAdmin && <Notice>{t('admin.flagsChangeReviewer')}</Notice>}
            </>
          )}
          {section === 'settings' && (
            <>
              <Card title={t('admin.flags')} description={t('admin.flagsDescription')} flush>
                <SettingsList settings={switches} canChange={isAdmin} onChanged={changed} />
              </Card>
              <Notice>{isAdmin ? t('admin.flagsChangeAdmin') : t('admin.flagsChangeReviewer')}</Notice>
            </>
          )}
        </>
      )}
    </div>
  );
}
