import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLanguage } from '../lib/LanguageContext';
import {
  deleteTransferEvidencePhoto, listMemberTransferEvidence, listTransferEvidence, transferEvidencePhotoUrl,
} from '../lib/transferEvidenceClient';
import {
  EvidenceChips, TransferEvidencePanel, useTransferEvidence, type EvidenceState, type EvidenceWords, type TransferEvidenceItem,
} from '../transferEvidence/EvidencePanel';
import { EvidenceRow } from '../transferEvidence/EvidenceRow';
import { ReferenceLegend, ReferenceParts } from '../transferEvidence/ReferenceParts';

/**
 * immitrip.com's words and gateway for the shared bank-transfer evidence panel (src/transferEvidence/): in the staff
 * queues of plans, packs and "Já paguei", and on the admin's user page beside the compliance photos. The member's side is
 * TransferSelfieHost.tsx.
 */

const LOCALES: Record<string, string> = { pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' };

function useEvidenceWords(): { words: EvidenceWords; locale: string } {
  const { t, language } = useLanguage();
  return {
    locale: LOCALES[language] ?? 'pt-PT',
    words: {
      heading: t('evidenceHeading'), when: t('evidenceWhen'), where: t('evidenceWhere'), accuracy: t('evidenceAccuracy'),
      openMap: t('evidenceOpenMap'), noLocation: t('evidenceNoLocation'), selfie: t('evidenceSelfie'), noSelfie: t('evidenceNoSelfie'),
      selfieDeleted: t('evidenceSelfieDeleted'), selfieExpired: t('evidenceSelfieExpired'), openSelfie: t('evidenceOpenSelfie'),
      deleteSelfie: t('evidenceDeleteSelfie'), confirmDelete: t('evidenceConfirmDelete'), confirm: t('evidenceConfirm'),
      cancel: t('evidenceCancel'), close: t('evidenceClose'), failed: t('evidenceFailed'), loadFailed: t('evidenceLoadFailed'),
      network: t('evidenceNetwork'),
      ref: {
        prefix: t('evidenceRefPrefix'), code: t('evidenceRefCode'), name: t('evidenceRefName'), time: t('evidenceRefTime'), place: t('evidenceRefPlace'),
        prefixTitle: t('evidenceRefPrefixTitle'), codeTitle: t('evidenceRefCodeTitle'), nameTitle: t('evidenceRefNameTitle'),
        timeTitle: t('evidenceRefTimeTitle'), placeTitle: t('evidenceRefPlaceTitle'),
      },
    },
  };
}

/** The evidence of the references a queue shows. */
export function useAdminTransferEvidence(references: ReadonlyArray<string | null | undefined>) {
  return useTransferEvidence(references, listTransferEvidence);
}

export function AdminTransferEvidence({ reference, state, onChanged }: {
  reference: string | null | undefined;
  state: EvidenceState;
  onChanged(): void;
}) {
  const { words, locale } = useEvidenceWords();
  return (
    <TransferEvidencePanel
      reference={reference}
      evidence={state}
      words={words}
      locale={locale}
      photoSrc={transferEvidencePhotoUrl}
      onDeletePhoto={deleteTransferEvidencePhoto}
      onChanged={onChanged}
      errorClassName="text-error text-xs font-semibold"
    />
  );
}

/**
 * One request of a staff queue as a compact row (name, e-mail, what, date, reference, the selfie and location chips) with
 * the primary actions beside it; opened, it shows the evidence panel. Used by Admin › Créditos (plans, packs), Finanças
 * (claims) and the admin's user page.
 */
export function AdminTransferEvidenceRow({ reference, state, onChanged, head, mark, actions, children, testId }: {
  reference: string | null | undefined;
  state: EvidenceState;
  onChanged(): void;
  head: ReactNode;
  mark?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  testId?: string;
}) {
  const { words } = useEvidenceWords();
  return (
    <EvidenceRow label={words.heading} head={head} mark={mark} actions={actions} testId={testId}
      reference={<ReferenceParts reference={reference} words={words.ref} />}
      chips={<EvidenceChips evidence={state} reference={reference} words={words} />}>
      <AdminTransferEvidence reference={reference} state={state} onChanged={onChanged} />
      {children}
    </EvidenceRow>
  );
}

/** The legend of the coloured reference, once per queue. */
export function AdminTransferEvidenceLegend() {
  const { words } = useEvidenceWords();
  return <ReferenceLegend words={words.ref} />;
}

/** The admin's user page: every bank-transfer payment of the member that has evidence, newest first. */
export function AdminMemberTransferEvidence({ userId }: { userId: string }) {
  const { t } = useLanguage();
  const [items, setItems] = useState<TransferEvidenceItem[] | 'failed' | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    listMemberTransferEvidence(userId).then(
      (found) => { if (live) setItems(found); },
      () => { if (live) setItems('failed'); },
    );
    return () => { live = false; };
  }, [userId, round]);
  const reload = useCallback(() => setRound((value) => value + 1), []);
  if (items === null || (Array.isArray(items) && !items.length)) return null;
  return (
    <div className="dash-people" data-testid="member-transfer-evidence">
      <p className="people-panel-label">{t('evidenceMemberTitle')}</p>
      {items === 'failed'
        ? <p className="text-error text-xs font-semibold" role="alert">{t('evidenceLoadFailed')}</p>
        : (
          <>
            <AdminTransferEvidenceLegend />
            <ul className="dash-rows">
              {items.map((item) => (
                <AdminTransferEvidenceRow key={item.id} reference={item.reference} state={item} onChanged={reload}
                  head={<span className="dash-row-desc">{new Date(item.created_at).toLocaleString()}</span>} />
              ))}
            </ul>
          </>
        )}
    </div>
  );
}
