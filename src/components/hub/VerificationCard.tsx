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
import { uploadToR2 } from '../../lib/storage';
import { cn } from '../../lib/utils';
import { DashCard } from '../../dashboard/DashKit';
import '../../dashboard/hub-panfilo.css';
import { CountrySelect, TextInput } from '../talentProfile/fields';
import { DeviceLocationCapture } from '../DeviceLocationCapture';
import { VerifiedBadge } from '../VerifiedBadge';

const STATUS_KEYS: Record<VerificationStatus, string> = {
  UNVERIFIED: 'verifyStatusUnverified',
  PENDING: 'verifyStatusPending',
  VERIFIED: 'verifyStatusVerified',
  REJECTED: 'verifyStatusRejected',
};

/** The state's chip: the seal's green once verified, the video's orange while the team reviews it. */
const STATUS_CHIPS: Record<VerificationStatus, string> = {
  UNVERIFIED: '',
  PENDING: 'dash-chip--accent',
  VERIFIED: 'dash-chip--good',
  REJECTED: '',
};

/**
 * The page's verification, as HIMMIH Business shows an organization its own: the state, the
 * dates, the reviewers' note when a request was not approved — and, while the page is not
 * verified, the request. See src/lib/specialistVerification.ts for the process.
 *
 * A dashboard card (src/dashboard) in the My Page grid. The request's fields are the platform's
 * shared ones (talentProfile/fields, DeviceLocationCapture), wrapped and shown in the kit's shapes
 * by hub-panfilo.css rather than copied.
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

  if (query.isLoading) return <div className="dash-skeleton dash-span-12" style={{ height: 150 }} aria-hidden="true" />;
  if (query.isError || !query.data) {
    return (
      <DashCard span={12} index={1}>
        <div role="alert" className="hubd-error-row">
          <CircleAlert size={16} className="shrink-0 text-error" aria-hidden="true" />
          <p className="text-sm font-semibold text-error">{t('verifyLoadError') || 'Não foi possível carregar a verificação.'}</p>
          <button type="button" className="dash-btn" onClick={() => void query.refetch()}>{t('retry') || 'Tentar novamente'}</button>
        </div>
      </DashCard>
    );
  }

  const state = query.data;
  const latest = state.latest;
  const revoked = state.status === 'UNVERIFIED' && latest?.status === 'REVOKED';
  const canAsk = (state.status === 'UNVERIFIED' || state.status === 'REJECTED') && state.page_status === 'active';

  return (
    <DashCard
      span={12}
      index={1}
      title={t('verifyTitle') || 'Verificação'}
      description={t('verifyDescription') || 'O HIMMIH TRIP confirma que é quem diz ser.'}
      action={(
        <span className={cn('dash-chip', STATUS_CHIPS[state.status])}>
          {state.status === 'VERIFIED' && <VerifiedBadge size={13} />}
          {t(STATUS_KEYS[state.status])}
        </span>
      )}
    >
      {state.status === 'VERIFIED' && (
        <p className="hubd-state hubd-state--good">
          <VerifiedBadge size={16} />
          <span>{(t('verifyVerifiedOn') || 'Verificada a {date}.').replace('{date}', date(latest?.reviewed_at))}</span>
        </p>
      )}
      {state.status === 'PENDING' && (
        <p className="hubd-state hubd-state--wait">
          <Clock size={16} aria-hidden="true" />
          <span>{(t('verifyPendingSince') || 'Pedido enviado a {date}. A equipa HIMMIH TRIP está a analisá-lo.').replace('{date}', date(latest?.created_at))}</span>
        </p>
      )}
      {state.status === 'REJECTED' && (
        <p role="alert" className="hubd-state text-error">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{latest?.review_note
            ? (t('verifyRejectedWithNote') || 'O último pedido não foi aprovado: {note}').replace('{note}', latest.review_note)
            : t('verifyRejected') || 'O último pedido não foi aprovado. Pode corrigir os dados e enviar outro.'}</span>
        </p>
      )}
      {revoked && (
        <p role="alert" className="hubd-state text-error">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{(t('verifyRevoked') || 'A verificação foi retirada a {date}: {reason}')
            .replace('{date}', date(latest?.revoked_at)).replace('{reason}', latest?.revoke_reason ?? '')}</span>
        </p>
      )}
      {(state.status === 'UNVERIFIED' || state.status === 'REJECTED') && state.page_status !== 'active' && (
        <p className="dash-card-desc">{t('verifyPageNotActive') || 'A página tem de estar aprovada pela equipa antes de pedir a verificação.'}</p>
      )}
      {canAsk && <VerificationRequestForm business={business} state={state} />}
    </DashCard>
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
  const [idDocument, setIdDocument] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [profession, setProfession] = useState<File | null>(null);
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
    if (!idDocument || !selfie || !profession) return 'verifyErrDocsRequired';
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
      const [idDoc, selfieDoc, professionDoc] = await Promise.all([
        uploadToR2('specialist-docs', idDocument!, { private: true }),
        uploadToR2('specialist-docs', selfie!, { private: true }),
        uploadToR2('specialist-docs', profession!, { private: true }),
      ]);
      await requestVerification({
        businessId: business.id,
        legalName,
        countryCode: country!,
        taxId,
        registrationNumber: registration,
        websiteUrl: website,
        location,
        idDocumentKey: idDoc.key,
        selfieKey: selfieDoc.key,
        professionKey: professionDoc.key,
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
    <form onSubmit={submit} noValidate className="hubd-request-form hubd-verify">
      <div>
        <p className="hubd-label">{t('verifyRequest') || 'Pedir verificação'}</p>
        <p className="dash-card-desc">{t('verifyRequestDescription') || 'Use os dados do registo oficial.'}</p>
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
            : t('verifyTaxIdHint') || 'O número fiscal da pessoa ou da empresa. Só os revisores do HIMMIH TRIP o veem.'}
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
      <label className="hubd-label">
        {t('verifyDocId') || 'Documento de identidade'}
        <input className="dash-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setIdDocument(event.target.files?.[0] ?? null)} />
      </label>
      <label className="hubd-label">
        {t('verifyDocSelfie') || 'Selfie'}
        <input className="dash-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setSelfie(event.target.files?.[0] ?? null)} />
      </label>
      <label className="hubd-label">
        {t('verifyDocProfession') || 'Prova da profissão'}
        <input className="dash-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setProfession(event.target.files?.[0] ?? null)} />
      </label>
      <DeviceLocationCapture
        required={policies.require_location}
        why={t('verifyLocationWhy') || 'Enviada uma única vez, com este pedido, para ajudar o HIMMIH TRIP a confirmar que é real. Só a equipa HIMMIH TRIP a vê.'}
        onChange={setLocation}
      />
      <p className="dash-card-desc">{t('verifyWhatWeCheck') || 'Comparamos o nome legal, o NIF e o registo profissional com registos públicos e podemos contactá-lo. O NIF só é visto pelos revisores do HIMMIH TRIP.'}</p>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-error">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
      <div className="hubd-form-foot">
        <button type="submit" className="dash-btn dash-btn--ink" disabled={busy}>
          {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {busy ? t('verifySending') || 'A enviar…' : t('verifySubmit') || 'Enviar pedido'}
        </button>
      </div>
    </form>
  );
}
