import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Clock, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import {
  VERIFICATION_WEBSITE_RE,
  fetchVerificationState,
  requestVerification,
  verificationErrorKey,
  type DeviceLocation,
  type OwnerVerificationState,
  type VerificationStatus,
} from '../../lib/specialistVerification';
import type { HubBusinessProfile } from '../../lib/professionalHub';
import { CountrySelect, TextInput } from '../talentProfile/fields';
import { DeviceLocationCapture } from '../DeviceLocationCapture';
import { VerifiedBadge } from '../VerifiedBadge';
import { Skeleton } from '../ui/Skeleton';
import { HubButton, HubCard, StatusBadge } from './HubPrimitives';

const STATUS_KEYS: Record<VerificationStatus, string> = {
  UNVERIFIED: 'verifyStatusUnverified',
  PENDING: 'verifyStatusPending',
  VERIFIED: 'verifyStatusVerified',
  REJECTED: 'verifyStatusRejected',
};

/**
 * The page's verification, as HIMMIH Business shows an organization its own: the state, the
 * dates, the reviewers' note when a request was not approved — and, while the page is not
 * verified, the request. See src/lib/specialistVerification.ts for the process.
 */
export function VerificationCard({ business }: { business: HubBusinessProfile }) {
  const { t, language } = useLanguage();
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.business.verification(business.id),
    queryFn: () => fetchVerificationState(business.id),
  });
  const locale = language === 'pt' ? 'pt-PT' : language;
  const date = (value: string | null | undefined) =>
    value ? new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(value)) : '';

  if (query.isLoading) return <VerificationCardSkeleton />;
  if (query.isError || !query.data) {
    return (
      <HubCard className="p-3 sm:p-4">
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <CircleAlert size={16} className="shrink-0 text-error" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-semibold text-error">{t('verifyLoadError') || 'Não foi possível carregar a verificação.'}</p>
          <HubButton onClick={() => void query.refetch()}>{t('retry') || 'Tentar novamente'}</HubButton>
        </div>
      </HubCard>
    );
  }

  const state = query.data;
  const latest = state.latest;
  const revoked = state.status === 'UNVERIFIED' && latest?.status === 'REVOKED';
  const canAsk = (state.status === 'UNVERIFIED' || state.status === 'REJECTED') && state.page_status === 'active';

  return (
    <HubCard className="p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="ui-row-title">{t('verifyTitle') || 'Verificação'}</h3>
          <p className="ui-row-desc">{t('verifyDescription') || 'O HIMMIH confirma que é quem diz ser.'}</p>
        </div>
        <StatusBadge
          tone={state.status === 'VERIFIED' ? 'accent' : 'neutral'}
          icon={state.status === 'VERIFIED' ? <VerifiedBadge size={13} /> : undefined}
          label={t(STATUS_KEYS[state.status])}
        />
      </div>

      <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
        {state.status === 'VERIFIED' && (
          <p className="flex items-start gap-2 text-sm font-semibold text-foreground">
            <VerifiedBadge size={16} className="mt-0.5" />
            <span>{(t('verifyVerifiedOn') || 'Verificada a {date}.').replace('{date}', date(latest?.reviewed_at))}</span>
          </p>
        )}
        {state.status === 'PENDING' && (
          <p className="flex items-start gap-2 text-sm font-semibold text-foreground">
            <Clock size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{(t('verifyPendingSince') || 'Pedido enviado a {date}. A equipa HIMMIH está a analisá-lo.').replace('{date}', date(latest?.created_at))}</span>
          </p>
        )}
        {state.status === 'REJECTED' && (
          <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
            <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{latest?.review_note
              ? (t('verifyRejectedWithNote') || 'O último pedido não foi aprovado: {note}').replace('{note}', latest.review_note)
              : t('verifyRejected') || 'O último pedido não foi aprovado. Pode corrigir os dados e enviar outro.'}</span>
          </p>
        )}
        {revoked && (
          <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
            <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{(t('verifyRevoked') || 'A verificação foi retirada a {date}: {reason}')
              .replace('{date}', date(latest?.revoked_at)).replace('{reason}', latest?.revoke_reason ?? '')}</span>
          </p>
        )}
        {(state.status === 'UNVERIFIED' || state.status === 'REJECTED') && state.page_status !== 'active' && (
          <p className="ui-row-desc">{t('verifyPageNotActive') || 'A página tem de estar aprovada pela equipa antes de pedir a verificação.'}</p>
        )}
        {canAsk && <VerificationRequestForm business={business} state={state} />}
      </div>
    </HubCard>
  );
}

function VerificationRequestForm({ business, state }: { business: HubBusinessProfile; state: OwnerVerificationState }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const previous = state.latest;
  const [legalName, setLegalName] = useState(previous?.legal_name ?? '');
  const [country, setCountry] = useState<string | null>(previous?.country_code ?? null);
  const [taxId, setTaxId] = useState('');
  const [registration, setRegistration] = useState(previous?.registration_number ?? '');
  const [website, setWebsite] = useState(previous?.website_url ?? '');
  const [location, setLocation] = useState<DeviceLocation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { policies } = state;

  // The database applies every rule again; this only says it before the round trip.
  function firstProblem(): string | null {
    if (legalName.trim().length < 2) return 'verifyErrLegalName';
    if (!country) return 'verifyErrCountry';
    if (taxId.trim().length < 4) return 'verifyErrTaxId';
    if (policies.require_registration && !registration.trim()) return 'verifyErrRegistrationRequired';
    if (website.trim() && !VERIFICATION_WEBSITE_RE.test(website.trim())) return 'verifyErrWebsite';
    if (policies.require_website && !website.trim()) return 'verifyErrWebsiteRequired';
    if (policies.require_location && !location) return 'verifyErrLocationRequired';
    return null;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = firstProblem();
    if (problem) {
      setError(t(problem));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestVerification({
        businessId: business.id,
        legalName,
        countryCode: country!,
        taxId,
        registrationNumber: registration,
        websiteUrl: website,
        location,
      });
      addToast(t('verifyRequestSent') || 'Pedido de verificação enviado.', 'success');
      await queryClient.invalidateQueries({ queryKey: queryKeys.business.verification(business.id) });
    } catch (err) {
      setError(t(verificationErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div>
        <p className="ui-row-title">{t('verifyRequest') || 'Pedir verificação'}</p>
        <p className="ui-row-desc">{t('verifyRequestDescription') || 'Use os dados do registo oficial.'}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label={t('verifyLegalName') || 'Nome legal'} value={legalName} onChange={setLegalName} max={200} autoComplete="name" />
        <CountrySelect label={t('verifyCountry') || 'País do NIF'} value={country} onChange={setCountry} />
        <TextInput
          label={t('verifyTaxId') || 'NIF'}
          value={taxId}
          onChange={setTaxId}
          max={40}
          hint={previous?.tax_id_masked
            ? (t('verifyTaxIdPrevious') || 'O último pedido usou {masked}. Escreva-o de novo.').replace('{masked}', previous.tax_id_masked)
            : t('verifyTaxIdHint') || 'O número fiscal da pessoa ou da empresa. Só os revisores do HIMMIH o veem.'}
        />
        <TextInput
          label={policies.require_registration ? (t('verifyRegistrationRequiredLabel') || 'Registo profissional (obrigatório)') : (t('verifyRegistration') || 'Registo profissional')}
          value={registration}
          onChange={setRegistration}
          max={80}
          hint={t('verifyRegistrationHint') || 'Cédula ou número de inscrição na ordem profissional, se existir.'}
        />
        <TextInput
          label={policies.require_website ? (t('verifyWebsiteRequiredLabel') || 'Site (obrigatório)') : (t('verifyWebsite') || 'Site')}
          value={website}
          onChange={setWebsite}
          max={300}
          type="url"
          inputMode="url"
          placeholder="https://"
          className="sm:col-span-2"
        />
      </div>
      <DeviceLocationCapture
        required={policies.require_location}
        why={t('verifyLocationWhy') || 'Enviada uma única vez, com este pedido, para ajudar o HIMMIH a confirmar que é real. Só a equipa HIMMIH a vê.'}
        onChange={setLocation}
      />
      <p className="ui-row-desc">{t('verifyWhatWeCheck') || 'Comparamos o nome legal, o NIF e o registo profissional com registos públicos e podemos contactá-lo. O NIF só é visto pelos revisores do HIMMIH.'}</p>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
      <div className="flex justify-end">
        <HubButton type="submit" variant="primary" disabled={busy}>
          {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {busy ? t('verifySending') || 'A enviar…' : t('verifySubmit') || 'Enviar pedido'}
        </HubButton>
      </div>
    </form>
  );
}

/** The card while the state loads: the title row and the status line, each the loaded height. */
function VerificationCardSkeleton() {
  return (
    <HubCard className="p-3 sm:p-4">
      <div aria-hidden="true" className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-56 max-w-full" />
        </div>
        <Skeleton className="h-7 w-24 rounded-full" />
      </div>
      <div aria-hidden="true" className="mt-3 border-t border-border pt-3">
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
    </HubCard>
  );
}
