import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ChevronDown, Loader2, CheckCircle2, Copy } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { BankAccount } from '../lib/financeClient';
import './ui/listRows.css';

/**
 * The user-facing "Pay" flow (§17-19). Opened from the chat header once an
 * admin has activated payment assistance for the conversation. Shows every
 * active HIMMIH bank account as a collapsed row; expanding one logs a
 * "payment instructions shown" audit event and reveals the transfer details.
 * Submitting a claim never touches the ledger by itself — it only tells staff
 * "this user says they paid", exactly per §19.
 */
export const PaymentModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [claimForm, setClaimForm] = useState<{ bankId: string; amount: string; note: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    setExpandedId(null);
    setClaimForm(null);
    setLoading(true);
    fin.getBankAccounts().then((b) => setBanks(b.filter((x) => x.is_active))).finally(() => setLoading(false));
  }, [open]);

  const expand = async (bank: BankAccount) => {
    const next = expandedId === bank.id ? null : bank.id;
    setExpandedId(next);
    if (next) {
      fin.logPaymentInstructionsShown(bank.id).catch(() => {});
      setClaimForm({ bankId: bank.id, amount: '', note: '' });
    }
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => addToast(t('finCopied') || 'Copiado.', 'success')).catch(() => {});
  };

  const submitClaim = async () => {
    if (!claimForm) return;
    const bank = banks.find((b) => b.id === claimForm.bankId);
    if (!bank) return;
    const amount = Number(claimForm.amount);
    if (!amount || amount <= 0) {
      addToast(t('finEnterAmount') || 'Introduz o valor que pagaste.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await fin.createPaymentClaim({ bankAccountId: bank.id, amount, currency: bank.currency, note: claimForm.note });
      setSubmitted(true);
      addToast(t('finClaimSubmitted') || 'Pagamento reportado. A nossa equipa vai confirmar em breve.', 'success');
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao reportar o pagamento.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
            className="ui-liquid-dialog ui-liquid-dialog--sheet w-full sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ui-sheet-head">
              <h2 className="ui-section-label">{t('finPayTitle') || 'Efetuar Pagamento'}</h2>
              <button type="button" onClick={onClose} className="ui-control" aria-label={t('close')}>
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 pb-[env(safe-area-inset-bottom)]">
              <p className="ui-row-desc px-4 pt-3 pb-1">{t('finPaySubtitle') || 'Escolhe um banco para veres os dados de transferência.'}</p>
              {loading ? (
                <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent" size={22} /></div>
              ) : submitted ? (
                <div className="py-10 px-4 text-center space-y-3">
                  <CheckCircle2 className="mx-auto text-accent" size={36} />
                  <p className="ui-row-title">{t('finClaimSubmittedTitle') || 'Pagamento reportado com sucesso'}</p>
                  <p className="ui-row-desc max-w-xs mx-auto">{t('finClaimSubmittedDesc') || 'A nossa equipa vai confirmar a receção do pagamento e atualizar-te.'}</p>
                </div>
              ) : banks.length === 0 ? (
                <p className="ui-row-desc text-center py-10 px-4">{t('finNoBanksAvailable') || 'Nenhuma conta bancária disponível de momento.'}</p>
              ) : (
                <div className="divide-y divide-border">
                  {banks.map((bank) => (
                    <div key={bank.id}>
                      <button
                        type="button"
                        onClick={() => expand(bank)}
                        aria-expanded={expandedId === bank.id}
                        className="ui-list-row"
                      >
                        <span className="ui-list-main">
                          <span className="ui-list-title">{bank.bank_name}</span>
                          <span className="ui-list-desc">{bank.currency}{bank.country ? ` · ${bank.country}` : ''}</span>
                        </span>
                        <ChevronDown className={cn('ui-list-chevron transition-transform', expandedId === bank.id && 'rotate-180')} aria-hidden="true" />
                      </button>
                      <AnimatePresence>
                        {expandedId === bank.id && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <Field label={t('finIban') || 'IBAN / Número de conta'} value={bank.account_number} onCopy={() => copy(bank.account_number)} copyLabel={t('copyText')} />
                            <Field label={t('finAccountHolder') || 'Titular da conta'} value={bank.account_holder} />
                            <Field label={t('finCurrency') || 'Moeda'} value={bank.currency} />
                            {bank.instructions && (
                              <div className="mx-4 my-3 border border-error rounded-sm p-3 text-xs text-error font-semibold">
                                {bank.instructions}
                              </div>
                            )}

                            <div className="border-t border-border px-4 py-4 space-y-3">
                              <p className="ui-field-label ui-field-label--inline">{t('finAlreadyPaid') || 'Já efetuaste este pagamento?'}</p>
                              <input
                                type="number" min="0" step="0.01"
                                value={claimForm?.bankId === bank.id ? claimForm.amount : ''}
                                onChange={(e) => setClaimForm({ bankId: bank.id, amount: e.target.value, note: claimForm?.note || '' })}
                                placeholder={t('finAmountPaid') || `Valor pago (${bank.currency})`}
                                aria-label={t('finAmountPaid') || `Valor pago (${bank.currency})`}
                                className="ui-input"
                              />
                              <textarea
                                value={claimForm?.bankId === bank.id ? claimForm.note : ''}
                                onChange={(e) => setClaimForm({ bankId: bank.id, amount: claimForm?.amount || '', note: e.target.value })}
                                placeholder={t('finClaimNote') || 'Nota (opcional): referência, data, etc.'}
                                aria-label={t('finClaimNote') || 'Nota (opcional): referência, data, etc.'}
                                rows={2}
                                className="ui-input resize-none"
                              />
                              <button
                                type="button"
                                onClick={submitClaim}
                                disabled={submitting || claimForm?.bankId !== bank.id}
                                className="ui-pill ui-pill--primary ui-pill--keep-label w-full disabled:opacity-50"
                              >
                                {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                {t('finReportPayment') || 'Reportar pagamento efetuado'}
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** One transfer detail, as a row of the sheet: what it is, then its value (breaking anywhere: an IBAN has no spaces to give way at). */
const Field: React.FC<{ label: string; value: string; onCopy?: () => void; copyLabel?: string }> = ({ label, value, onCopy, copyLabel }) => (
  <div className="ui-list-row">
    <span className="ui-list-main">
      <span className="ui-list-desc">{label}</span>
      <span className="ui-list-title break-all">{value}</span>
    </span>
    {onCopy && (
      <button type="button" onClick={onCopy} className="ui-control" title={copyLabel} aria-label={copyLabel}>
        <Copy size={16} />
      </button>
    )}
  </div>
);
