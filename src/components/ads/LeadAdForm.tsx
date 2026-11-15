import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../lib/LanguageContext';
import type { AdPlacement } from '../../lib/ads/types';

interface LeadAdFormProps {
  unitId: string;
  placement: AdPlacement;
}

export function LeadAdForm({ unitId, placement }: LeadAdFormProps) {
  const { t } = useLanguage();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!consent || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('ads_submit_lead', {
        p_unit_id: unitId,
        p_full_name: fullName.trim(),
        p_email: email.trim(),
        p_phone: phone.trim() || null,
        p_placement: placement,
      });
      if (rpcError) throw rpcError;
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('adsLeadSubmitFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <p className="ui-row-desc text-foreground">{t('adsLeadThanks')}</p>;
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      <p className="ui-row-title">{t('adsLeadTitle')}</p>
      <div>
        <label className="ui-field-label ml-1" htmlFor={`lead-name-${unitId}`}>{t('adsLeadName')}</label>
        <input
          id={`lead-name-${unitId}`}
          className="ui-input mt-1 w-full"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          maxLength={120}
          required
          autoComplete="name"
        />
      </div>
      <div>
        <label className="ui-field-label ml-1" htmlFor={`lead-email-${unitId}`}>{t('adsLeadEmail')}</label>
        <input
          id={`lead-email-${unitId}`}
          className="ui-input mt-1 w-full"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
          required
          autoComplete="email"
        />
      </div>
      <div>
        <label className="ui-field-label ml-1" htmlFor={`lead-phone-${unitId}`}>{t('adsLeadPhoneOptional')}</label>
        <input
          id={`lead-phone-${unitId}`}
          className="ui-input mt-1 w-full"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          maxLength={40}
          autoComplete="tel"
        />
      </div>
      <label className="flex items-start gap-2 text-sm font-semibold text-muted-foreground">
        <input
          type="checkbox"
          className="mt-1 shrink-0"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          required
        />
        <span>{t('adsLeadConsent')}</span>
      </label>
      {error ? <p className="text-sm font-semibold text-error" role="alert">{error}</p> : null}
      <button
        type="submit"
        className="ui-pill ui-pill--primary ui-pill--keep-label w-full disabled:opacity-50"
        disabled={busy || !consent || !fullName.trim() || !email.trim()}
      >
        {busy ? t('adsLeadSending') : t('adsLeadSubmit')}
      </button>
    </form>
  );
}