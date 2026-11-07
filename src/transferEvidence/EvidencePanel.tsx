import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { parseTransferReference } from '../lib/paymentReferences';
import { EvidenceLocationPanel, EvidencePhotoPanel } from './EvidencePanels';
import type { ReferenceWords } from './ReferenceParts';

/**
 * The bank-transfer evidence of one request, for the staff who verify the payment (all three apps' queues): the date and
 * time — read from the reference itself and from the record — where the member was, with how precise and a "Ver no
 * mapa" link, and the selfie (click to enlarge, "Eliminar selfie" with a confirmation). Clear states when a part is
 * missing: "Sem selfie", "Sem localização", "Selfie eliminada". Drawn with the same two blocks as the compliance GPS fix
 * and photo on the admin's user page (EvidencePanels.tsx). The data and the selfie come from each app's gateway; the
 * words from each app's dictionary. React and CSS only.
 */

/** One row of transfer_evidence_staff_list / ads_admin_transfer_evidence / business_admin_transfer_evidence. */
export interface TransferEvidenceItem {
  id: string;
  reference: string;
  created_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  located_at: string | null;
  has_photo: boolean;
  photo_taken_at: string | null;
  photo_deleted_at: string | null;
  photo_delete_reason: 'staff' | 'retention' | null;
  network_country: string | null;
  /** Whether the caller may delete the selfie (managing rights for that product, decided by the database). */
  can_delete: boolean;
}

export interface EvidenceWords {
  heading: string;
  when: string;
  where: string;
  /** "{m}" for the metres. */
  accuracy: string;
  openMap: string;
  noLocation: string;
  selfie: string;
  noSelfie: string;
  selfieDeleted: string;
  selfieExpired: string;
  openSelfie: string;
  deleteSelfie: string;
  confirmDelete: string;
  confirm: string;
  cancel: string;
  close: string;
  failed: string;
  loadFailed: string;
  /** "{country}" for the two letters. */
  network: string;
  /** The coloured reference's legend and titles (ReferenceParts.tsx): the row above the panel shows it, coloured. */
  ref: ReferenceWords;
}

export type EvidenceState = TransferEvidenceItem | 'none' | 'loading' | 'failed';

/**
 * The evidence of the references a queue shows, in one request per change of the list (the database records each
 * staff read). `load` is the app's gateway call; `reload` after a deletion.
 */
export function useTransferEvidence(
  references: ReadonlyArray<string | null | undefined>,
  load: (references: string[]) => Promise<TransferEvidenceItem[]>,
): { stateOf(reference: string | null | undefined): EvidenceState; reload(): void } {
  const key = useMemo(() => [...new Set(references.filter((ref): ref is string => Boolean(ref)).map((ref) => ref.toUpperCase()))].sort().join('|'), [references]);
  const loadRef = useRef(load);
  loadRef.current = load;
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<{ key: string; items: Map<string, TransferEvidenceItem> | null }>({ key: '', items: new Map() });
  useEffect(() => {
    if (!key) {
      setResult({ key, items: new Map() });
      return undefined;
    }
    let live = true;
    loadRef.current(key.split('|')).then(
      (items) => { if (live) setResult({ key, items: new Map(items.map((item) => [item.reference.toUpperCase(), item])) }); },
      () => { if (live) setResult({ key, items: null }); },
    );
    return () => { live = false; };
  }, [key, round]);
  const stateOf = useCallback((reference: string | null | undefined): EvidenceState => {
    if (!reference) return 'none';
    if (result.key !== key) return 'loading';
    if (!result.items) return 'failed';
    return result.items.get(reference.toUpperCase()) ?? 'none';
  }, [key, result]);
  return { stateOf, reload: useCallback(() => setRound((value) => value + 1), []) };
}

function formatMoment(value: Date | string, locale: string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(locale, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return date.toISOString();
  }
}

/** What a row's chips say: whether there is a selfie and a location (null while loading or unknown). */
export function evidenceFlags(evidence: EvidenceState, reference: string | null | undefined): { selfie: boolean | null; location: boolean | null } {
  if (evidence === 'loading') return { selfie: null, location: null };
  const item = typeof evidence === 'object' ? evidence : null;
  const parsed = parseTransferReference(reference);
  const location = item ? item.latitude !== null : parsed?.latitude != null;
  return { selfie: Boolean(item?.has_photo), location: evidence === 'failed' ? parsed?.latitude != null : location };
}

/** The two small chips of a collapsed row: "Selfie ✓ / —", "Localização ✓ / —". */
export function EvidenceChips({ evidence, reference, words }: { evidence: EvidenceState; reference: string | null | undefined; words: Pick<EvidenceWords, 'selfie' | 'where'> }) {
  const flags = evidenceFlags(evidence, reference);
  const glyph = (flag: boolean | null) => (flag === null ? '…' : flag ? '✓' : '—');
  return (
    <>
      <span className={`dash-chip${flags.selfie ? ' dash-chip--good' : ''}`} data-testid="chip-selfie">{words.selfie} {glyph(flags.selfie)}</span>
      <span className={`dash-chip${flags.location ? ' dash-chip--good' : ''}`} data-testid="chip-location">{words.where} {glyph(flags.location)}</span>
    </>
  );
}

export function TransferEvidencePanel({
  reference, evidence, words, locale, photoSrc, onDeletePhoto, onChanged, errorClassName,
}: {
  reference: string | null | undefined;
  evidence: EvidenceState;
  words: EvidenceWords;
  locale: string;
  /** The selfie's address: a same-origin route (Ads, Business) or an object URL fetched with the token (immitrip.com). */
  photoSrc(id: string): Promise<string>;
  onDeletePhoto(id: string): Promise<void>;
  /** After a deletion: the queue re-reads the evidence. */
  onChanged(): void;
  /** Each app's error colour (text-error / text-ads-danger / text-biz-danger). */
  errorClassName: string;
}) {
  const parsed = parseTransferReference(reference);
  const item = typeof evidence === 'object' ? evidence : null;
  const at = parsed?.at ?? (item ? new Date(item.created_at) : null);
  const latitude = item?.latitude ?? parsed?.latitude ?? null;
  const longitude = item?.longitude ?? parsed?.longitude ?? null;

  if (!reference) return null;
  const pending = evidence === 'loading' ? '…' : null;
  return (
    <div className="dash dash-people te-evidence" data-testid="transfer-evidence">
      <p className="people-panel-label">{words.heading} · {words.when}: {at ? formatMoment(at, locale) : '—'}</p>
      {evidence === 'failed' && <p className={errorClassName} role="alert">{words.loadFailed}</p>}
      <div className="people-panels">
        <EvidenceLocationPanel
          label={words.where}
          point={latitude !== null && longitude !== null ? { latitude, longitude } : null}
          details={[
            item?.accuracy_m != null ? words.accuracy.replace('{m}', String(Math.round(item.accuracy_m))) : null,
            item?.network_country ? words.network.replace('{country}', item.network_country) : null,
          ]}
          mapLabel={words.openMap}
          emptyText={pending ?? words.noLocation}
        />
        {item?.has_photo ? (
          <SelfiePanel item={item} words={words} locale={locale} photoSrc={photoSrc} onDeletePhoto={onDeletePhoto} onChanged={onChanged} errorClassName={errorClassName} />
        ) : (
          <EvidencePhotoPanel
            label={words.selfie} src={null} alt="" enlargeLabel={words.openSelfie} closeLabel={words.close}
            emptyText={pending ?? (item?.photo_deleted_at ? (item.photo_delete_reason === 'retention' ? words.selfieExpired : words.selfieDeleted) : words.noSelfie)}
          />
        )}
      </div>
    </div>
  );
}

function SelfiePanel({ item, words, locale, photoSrc, onDeletePhoto, onChanged, errorClassName }: {
  item: TransferEvidenceItem;
  words: EvidenceWords;
  locale: string;
  photoSrc(id: string): Promise<string>;
  onDeletePhoto(id: string): Promise<void>;
  onChanged(): void;
  errorClassName: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    photoSrc(item.id).then(
      (url) => { made = url; if (live) setSrc(url); else if (url.startsWith('blob:')) URL.revokeObjectURL(url); },
      () => { if (live) setFailed(true); },
    );
    return () => {
      live = false;
      if (made?.startsWith('blob:')) URL.revokeObjectURL(made);
    };
  }, [item.id, photoSrc]);

  async function remove() {
    setBusy(true);
    setFailed(false);
    try {
      await onDeletePhoto(item.id);
      setConfirming(false);
      onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <EvidencePhotoPanel
      label={words.selfie} src={src} alt={words.selfie} emptyText="…" enlargeLabel={words.openSelfie} closeLabel={words.close}
      details={[item.photo_taken_at ? formatMoment(item.photo_taken_at, locale) : null]}
      actions={item.can_delete && (
        <>
          {confirming ? (
            <span className="te-confirm" role="group" aria-label={words.confirmDelete}>
              <span className="dash-card-desc">{words.confirmDelete}</span>
              <button type="button" className="dash-btn" onClick={() => setConfirming(false)} disabled={busy}>{words.cancel}</button>
              <button type="button" className="dash-btn dash-btn--ink" onClick={() => void remove()} disabled={busy}>{words.confirm}</button>
            </span>
          ) : (
            <button type="button" className="dash-btn" onClick={() => setConfirming(true)}>
              <Trash2 size={13} aria-hidden="true" /> {words.deleteSelfie}
            </button>
          )}
          {failed && <span className={errorClassName} role="alert">{words.failed}</span>}
        </>
      )}
    />
  );
}
