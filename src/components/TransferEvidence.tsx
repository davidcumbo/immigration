import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../lib/LanguageContext';
import {
  deleteTransferEvidencePhoto, listMemberTransferEvidence, listTransferEvidence, transferEvidencePhotoUrl,
} from '../lib/transferEvidenceClient';
import {
  TransferEvidencePanel, useTransferEvidence, type EvidenceState, type EvidenceWords, type TransferEvidenceItem,
} from '../transferEvidence/EvidencePanel';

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
        : items.map((item) => (
          <div key={item.id}>
            <p className="dash-card-desc people-mono">{item.reference}</p>
            <AdminTransferEvidence reference={item.reference} state={item} onChanged={reload} />
          </div>
        ))}
    </div>
  );
}
