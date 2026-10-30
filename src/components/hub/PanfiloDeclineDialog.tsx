import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { panfiloErrorKey } from '../../lib/panfiloHints';
import { PANFILO_DECLINE_REASONS, declinePanfiloRequest, type PanfiloDeclineReason } from '../../lib/panfiloHub';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';
import { UiChips, UiRow } from '../ui/Surface';
import { FormError } from './FormError';
import { HubButton } from './HubPrimitives';

/**
 * Declining a Panfilo.ai request: one reason from a closed list and, if the specialist wants, no
 * more requests from this member. No free text — the member reads only that the specialist cannot
 * take the request, and the server keeps the reason. Blocking is written on the server without
 * revealing who the member is; declining is never gated.
 */

const REASON_KEYS: Readonly<Record<PanfiloDeclineReason, string>> = {
  not_my_area: 'panfiloDeclineNotMyArea',
  no_availability: 'panfiloDeclineNoAvailability',
  need_more_info: 'panfiloDeclineNeedMoreInfo',
  inappropriate: 'panfiloDeclineInappropriate',
  other: 'panfiloDeclineOther',
};

export function PanfiloDeclineDialog({ recipientId, onClose }: { recipientId: string; onClose: () => void }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<PanfiloDeclineReason | null>(null);
  const [block, setBlock] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const decline = useMutation({
    mutationFn: (chosen: PanfiloDeclineReason) => declinePanfiloRequest(recipientId, chosen, block),
    onMutate: () => setRefusal(null),
    onSuccess: () => {
      void invalidateScheduling(queryClient, user?.id ?? '');
      addToast(t('panfiloDeclined'), 'success');
      onClose();
    },
    onError: (error) => setRefusal(panfiloErrorKey(error)),
  });

  const labelOf = (value: string) => {
    const known = PANFILO_DECLINE_REASONS.find((option) => option === value);
    return known ? t(REASON_KEYS[known]) : value;
  };

  return (
    <Modal
      title={t('panfiloDeclineTitle')}
      onClose={onClose}
      footer={
        <>
          <HubButton onClick={onClose} disabled={decline.isPending}>{t('cancel')}</HubButton>
          <HubButton
            variant="primary"
            disabled={reason === null || decline.isPending}
            onClick={() => { if (reason) decline.mutate(reason); }}
          >
            {t('panfiloDeclineConfirm')}
          </HubButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="ui-row-desc">{t('panfiloDeclineConsequence')}</p>
        <UiChips
          mode="single"
          label={t('panfiloDeclineTitle')}
          options={[...PANFILO_DECLINE_REASONS]}
          selected={reason ? [reason] : []}
          renderLabel={labelOf}
          onToggle={(value) => {
            const picked = PANFILO_DECLINE_REASONS.find((option) => option === value);
            if (picked) { setRefusal(null); setReason(picked); }
          }}
        />
        <UiRow title={t('panfiloDeclineBlockMember')}>
          <Switch checked={block} label={t('panfiloDeclineBlockMember')} disabled={decline.isPending} onChange={setBlock} />
        </UiRow>
        <FormError message={refusal ? t(refusal) : null} />
      </div>
    </Modal>
  );
}
