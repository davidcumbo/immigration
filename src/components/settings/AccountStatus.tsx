import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { fetchAccountStanding, type AccountStanding } from '../../lib/accountStandingClient';
import { useHubBusinessProfile } from '../../lib/professionalHub';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Estado da conta, after Instagram's own: the picture with a mark, one headline that
 * says whether the account is in good standing, then a verdict per area. Every value is something
 * the platform holds: the account's status, the posts moderation refused (worker/account/standing.ts,
 * read as the member), the professional page's state, the e-mail, the second factor, since when.
 * Nothing here is a promise about the future; the marks say what is true now.
 */

type Mark = 'ok' | 'warn' | 'none';

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

function VerdictRow({ title, desc, value, mark }: { title: string; desc?: string; value: string; mark: Mark }) {
  return (
    <UiRow title={title} desc={desc}>
      <span className="settings-status-right">
        <span className={cn('settings-status-value', mark === 'ok' && 'settings-status-value--on')}>{value}</span>
        {mark === 'ok' && <CheckCircle2 className="settings-status-icon settings-status-icon--ok" aria-hidden />}
        {mark === 'warn' && <AlertCircle className="settings-status-icon settings-status-icon--warn" aria-hidden />}
      </span>
    </UiRow>
  );
}

export function AccountStatus() {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const { data: page } = useHubBusinessProfile();
  const [twoFactor, setTwoFactor] = useState<boolean | null>(null);
  const [standing, setStanding] = useState<AccountStanding | null | 'failed'>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (cancelled) return;
      const factors = (data?.totp ?? []) as Array<{ status?: string }>;
      setTwoFactor(error ? null : factors.some((factor) => factor.status === 'verified'));
    });
    void fetchAccountStanding().then((outcome) => {
      if (!cancelled) setStanding(outcome.status === 'ok' ? outcome.standing : 'failed');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const restricted = Boolean(profile?.is_banned) || (typeof profile?.status === 'string' && profile.status !== 'active');
  const since = profile?.created_at ? new Date(profile.created_at) : null;
  const sinceText = since && !Number.isNaN(since.getTime())
    ? new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }).format(since)
    : '';
  const emailConfirmed = Boolean(user?.email_confirmed_at);

  const removals = (() => {
    if (standing === null) return { value: '…', mark: 'none' as Mark };
    if (standing === 'failed') return { value: t('accountStatusUnknown'), mark: 'none' as Mark };
    if (standing.removedPosts === 0) return { value: t('accountStatusNoRemovals'), mark: 'ok' as Mark };
    const count = standing.removedPostsCapped ? `${standing.removedPosts}+` : String(standing.removedPosts);
    return { value: fill(t(standing.removedPosts === 1 ? 'accountStatusRemovalsOne' : 'accountStatusRemovalsCount'), { count }), mark: 'warn' as Mark };
  })();

  const pageVerdict = (() => {
    if (!page) return null;
    switch (page.status) {
      case 'active':
        return { value: t(page.is_verified ? 'accountStatusPageVerified' : 'accountStatusPageActive'), mark: 'ok' as Mark };
      case 'pending':
        return { value: t('accountStatusPagePending'), mark: 'none' as Mark };
      case 'rejected':
        return { value: t('accountStatusPageRejected'), mark: 'warn' as Mark };
      case 'deactivated':
        return { value: t('accountStatusPageDeactivated'), mark: 'warn' as Mark };
      default:
        return { value: page.status ?? '', mark: 'none' as Mark };
    }
  })();

  return (
    <>
      <div className="settings-hero">
        <div className="settings-hero-avatar">
          <span className="settings-hero-avatar-picture"><Avatar src={profile?.avatar_url ?? ''} className="w-full h-full" /></span>
          <span className={cn('settings-hero-badge', restricted && 'settings-hero-badge--warn')} aria-hidden="true">
            {restricted ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
          </span>
        </div>
        <h2 className="settings-hero-title">{t(restricted ? 'accountStatusHeadlineRestricted' : 'accountStatusHeadlineOk')}</h2>
        <p className="settings-hero-lead">
          {t(restricted ? 'accountStatusLeadRestricted' : 'accountStatusLeadOk')}{' '}
          <button type="button" className="settings-hero-link" onClick={() => navigate('/terms')}>{t('accountStatusLearnMore')}</button>
        </p>
      </div>

      <UiCard>
        <VerdictRow
          title={t('accountStatusFeatures')}
          value={t(restricted ? 'accountStatusRestricted' : 'accountStatusActive')}
          mark={restricted ? 'warn' : 'ok'}
        />
        <VerdictRow title={t('accountStatusRemovals')} desc={t('accountStatusRemovalsDesc')} value={removals.value} mark={removals.mark} />
        {pageVerdict && <VerdictRow title={t('accountStatusPage')} value={pageVerdict.value} mark={pageVerdict.mark} />}
        <VerdictRow title={t('emailAddress')} desc={user?.email} value={t(emailConfirmed ? 'verified' : 'unverified')} mark={emailConfirmed ? 'ok' : 'warn'} />
        <VerdictRow
          title={t('mfaSectionTitle')}
          value={twoFactor === null ? '' : t(twoFactor ? 'active' : 'inactive')}
          mark={twoFactor === null ? 'none' : twoFactor ? 'ok' : 'none'}
        />
        {sinceText && <VerdictRow title={t('memberSince')} value={sinceText} mark="none" />}
      </UiCard>

      <div className="settings-actions-end">
        <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => navigate('/settings?section=help')}>
          {t('accountStatusGetSupport')}
        </button>
      </div>
    </>
  );
}
