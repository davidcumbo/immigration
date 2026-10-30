import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { panfiloErrorKey } from '../../lib/panfiloHints';
import { PANFILO_REPORT_REASONS, reportPanfiloRequest } from '../../lib/panfiloHub';
import { reportReasonLabel } from '../../lib/reportReasons';
import { Modal } from '../ui/Modal';
import { UiChips } from '../ui/Surface';
import { FormError } from './FormError';
import { HubButton } from './HubPrimitives';

/**
 * Reporting a Panfilo.ai request to staff: one of the platform's reason codes, nothing typed. The
 * server writes the report against the member's account and the request, so staff see who and
 * what; the specialist never learns who the member is, and nothing on the card changes.
 */
export function PanfiloReportDialog({ recipientId, onClose }: { recipientId: string; onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [reason, setReason] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const report = useMutation({
    mutationFn: (code: string) => reportPanfiloRequest(recipientId, code),
    onMutate: () => setRefusal(null),
    onSuccess: () => {
      addToast(t('panfiloReportSent'), 'success');
      onClose();
    },
    onError: (error) => setRefusal(panfiloErrorKey(error)),
  });

  return (
    <Modal
      title={t('panfiloReportTitle')}
      onClose={onClose}
      footer={
        <>
          <HubButton onClick={onClose} disabled={report.isPending}>{t('cancel')}</HubButton>
          <HubButton
            variant="primary"
            disabled={reason === null || report.isPending}
            onClick={() => { if (reason) report.mutate(reason); }}
          >
            {t('panfiloRequestReport')}
          </HubButton>
        </>
      }
    >
      <div className="space-y-4">
        <UiChips
          mode="single"
          label={t('panfiloReportTitle')}
          options={PANFILO_REPORT_REASONS.map((option) => option.code)}
          selected={reason ? [reason] : []}
          renderLabel={(code) => reportReasonLabel(code, t)}
          onToggle={(code) => { setRefusal(null); setReason(code); }}
        />
        <FormError message={refusal ? t(refusal) : null} />
      </div>
    </Modal>
  );
}
