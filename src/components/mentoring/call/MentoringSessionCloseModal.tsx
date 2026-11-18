import React, { useState } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { confirmBookingCompletion } from '../../../lib/serviceBookingPayments';
import { Modal } from '../../ui/Modal';

/**
 * After a paid mentoring window ends: either confirm the session (specialist present)
 * or show the 95% refund path (specialist absent).
 */
export function MentoringSessionCloseModal({
  bookingId,
  presenceOk,
  onDone,
}: {
  bookingId: string;
  presenceOk: boolean;
  onDone: () => void;
}) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [rating, setRating] = useState(5);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await confirmBookingCompletion(bookingId);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'confirm_failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('mentoringSessionTitle')} onClose={onDone}>
      <div className="space-y-4 text-sm">
        {presenceOk ? (
          <>
            <p className="font-semibold text-foreground">
              Confirmo que tive a consultoria
            </p>
            <label className="block space-y-1">
              <span className="text-muted-foreground">Avaliação do especialista</span>
              <select
                className="ui-input w-full"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            {error && <p role="alert" className="text-error">{error}</p>}
            <button
              type="button"
              className="ui-pill ui-pill--primary ui-pill--keep-label"
              disabled={busy}
              onClick={() => void confirm()}
            >
              Confirmo que tive a consultoria
            </button>
          </>
        ) : (
          <>
            <p className="font-semibold text-error">
              O especialista não cumpriu a presença mínima. Pode reclamar o reembolso de 95% do valor pago.
            </p>
            <p className="text-muted-foreground">
              O pedido fica em Não Concluídos no painel admin com reembolso pendente. Contacte o suporte
              com o ID da reserva se precisar de acompanhamento.
            </p>
            <label className="block space-y-1">
              <span className="text-muted-foreground">Avaliação do especialista</span>
              <select
                className="ui-input w-full"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={onDone}>
              {t('close')}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
