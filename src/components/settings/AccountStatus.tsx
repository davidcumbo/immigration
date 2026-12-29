import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { fetchAccountStanding, submitAccountAppeal, type AccountStanding } from '../../lib/accountStandingClient';
import { useHubBusinessProfile } from '../../lib/professionalHub';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Estado da conta: the picture with a mark, one headline that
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
  const [appealReason, setAppealReason] = useState('');
  const [appealNote, setAppealNote] = useState<string | null>(null);
  const [appealUsed, setAppealUsed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (cancelled) return;
      const factors = (data?.totp ?? []) as Array<{ status?: string }>;
      setTwoFactor(error ? null : factors.some((factor) => factor.status === 'verified'));
    });
    void fetchAccountStanding().then((outcome) => {
      if (cancelled) return;
      if (outcome.status === 'ok') {
        setStanding(outcome.standing);
        setAppealUsed(outcome.standing.appealUsed);
      } else {
        setStanding('failed');
      }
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

  const trustVerdict = (() => {
    if (standing === null) return { value: '…', mark: 'none' as Mark, strikes: null as string | null, restrictions: null as string | null };
    if (standing === 'failed' || !standing.trust) {
      return { value: t('accountStatusUnknown'), mark: 'none' as Mark, strikes: null, restrictions: null };
    }
    const { level, strikes, restrictions, restrictedDm } = standing.trust;
    const levelLabel = fill(t('accountStatusTrustLevel'), { level: String(level) });
    const strikesLabel = strikes === 0
      ? t('accountStatusNoStrikes')
      : fill(t(strikes === 1 ? 'accountStatusStrikesOne' : 'accountStatusStrikesCount'), { count: String(strikes) });
    const restrictionLabel = restrictedDm || restrictions.length > 0
      ? fill(t('accountStatusActiveRestrictions'), { count: String(Math.max(restrictions.length, restrictedDm ? 1 : 0)) })
      : t('accountStatusNoFeatureLocks');
    return {
      value: levelLabel,
      mark: (strikes > 0 || restrictedDm || restrictions.length > 0 ? 'warn' : 'ok') as Mark,
      strikes: strikesLabel,
      restrictions: restrictionLabel,
    };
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
          <span className="settings-hero-avatar-picture"><Avatar src={profile?.avatar_url ?? ''} userId={profile?.id} className="w-full h-full" /></span>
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
        <VerdictRow title={t('accountStatusTrust')} desc={t('accountStatusTrustDesc')} value={trustVerdict.value} mark={trustVerdict.mark} />
        {trustVerdict.strikes && (
          <VerdictRow title={t('accountStatusStrikes')} value={trustVerdict.strikes} mark={trustVerdict.mark === 'warn' ? 'warn' : 'ok'} />
        )}
        {trustVerdict.restrictions && (
          <VerdictRow title={t('accountStatusRestrictions')} value={trustVerdict.restrictions} mark={trustVerdict.mark === 'warn' ? 'warn' : 'ok'} />
        )}
        {standing && standing !== 'failed' && standing.trust?.restrictions.map((lock) => (
          <VerdictRow
            key={`${lock.feature}:${lock.until}`}
            title={lock.feature}
            desc={lock.reason}
            value={fill(t('accountStatusRestrictionUntil'), {
              when: new Date(lock.until).toLocaleString(localeTag(language)),
            })}
            mark="warn"
          />
        ))}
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
        {standing === null || standing === 'failed' ? null : appealUsed ? (
          <p className="settings-hero-lead">{t('accountStatusAppealUsed')}</p>
        ) : (
          <>
            <label className="settings-hero-lead">
              {t('accountStatusAppeal')}
              <textarea
                className="ui-input"
                rows={3}
                maxLength={500}
                value={appealReason}
                onChange={(event) => setAppealReason(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="ui-pill ui-pill--keep-label"
              onClick={() => {
                void submitAccountAppeal(appealReason).then((outcome) => {
                  if (outcome === 'ok' || outcome === 'used') setAppealUsed(true);
                  setAppealNote(outcome === 'ok' ? t('accountStatusAppealSent') : outcome === 'used' ? t('accountStatusAppealUsed') : t('accountStatusAppealFailed'));
                });
              }}
            >
              {t('accountStatusAppealSend')}
            </button>
            {appealNote && <p className="settings-hero-lead">{appealNote}</p>}
          </>
        )}
        <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => navigate('/settings?section=help')}>
          {t('accountStatusGetSupport')}
        </button>
      </div>
    </>
  );
}
