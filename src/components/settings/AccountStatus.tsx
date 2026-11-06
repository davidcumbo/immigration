import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { UiCard, UiRow } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Estado da conta: what the platform holds about the account itself, read-only —
 * whether it is in good standing, whether the second factor is on, whether the e-mail is
 * confirmed, and since when the person is a member. Every value comes from what the session
 * already carries, plus one read of the enrolled factors.
 */
export function AccountStatus() {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const [twoFactor, setTwoFactor] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (cancelled) return;
      const factors = (data?.totp ?? []) as Array<{ status?: string }>;
      setTwoFactor(error ? null : factors.some((factor) => factor.status === 'verified'));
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

  const value = (text: string, on: boolean) => (
    <span className={cn('settings-status-value', on && 'settings-status-value--on')}>{text}</span>
  );

  return (
    <UiCard>
      <UiRow title={t('accountStatusTitle')} desc={t('accountStatusDesc')}>
        {value(t(restricted ? 'accountStatusRestricted' : 'accountStatusActive'), !restricted)}
      </UiRow>
      <UiRow title={t('mfaSectionTitle')}>
        {twoFactor === null ? value('', false) : value(t(twoFactor ? 'active' : 'inactive'), twoFactor)}
      </UiRow>
      <UiRow title={t('emailAddress')} desc={user?.email}>
        {value(t(emailConfirmed ? 'verified' : 'unverified'), emailConfirmed)}
      </UiRow>
      {sinceText && (
        <UiRow title={t('memberSince')}>
          {value(sinceText, true)}
        </UiRow>
      )}
    </UiCard>
  );
}
