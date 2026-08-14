import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ChevronDown, Landmark, Loader2, CheckCircle2, Copy } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { BankAccount } from '../lib/financeClient';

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
            className="bg-background border border-border rounded-t-sm sm:rounded-sm w-full sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-border flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-sm bg-accent/10 text-accent border border-accent/20 flex items-center justify-center">
                  <Landmark size={16} />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-foreground">{t('finPayTitle') || 'Efetuar Pagamento'}</h2>
                  <p className="text-xs text-muted-foreground">{t('finPaySubtitle') || 'Escolhe um banco para veres os dados de transferência.'}</p>
                </div>
              </div>
              <button onClick={onClose} className="p-2 hover:bg-surface-2 rounded-sm text-muted-foreground transition-colors">
                <X size={16} />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-3 flex-1">
              {loading ? (
                <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent" size={22} /></div>
              ) : submitted ? (
                <div className="py-10 text-center space-y-3">
                  <CheckCircle2 className="mx-auto text-accent" size={36} />
                  <p className="text-sm font-semibold text-foreground">{t('finClaimSubmittedTitle') || 'Pagamento reportado com sucesso'}</p>
                  <p className="text-xs text-muted-foreground max-w-xs mx-auto">{t('finClaimSubmittedDesc') || 'A nossa equipa vai confirmar a receção do pagamento e atualizar-te.'}</p>
                </div>
              ) : banks.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-10">{t('finNoBanksAvailable') || 'Nenhuma conta bancária disponível de momento.'}</p>
              ) : (
                banks.map((bank) => (
                  <div key={bank.id} className="border border-border rounded-sm overflow-hidden">
                    <button
                      onClick={() => expand(bank)}
                      className="w-full p-4 flex items-center justify-between gap-3 hover:bg-surface-2 transition-colors text-left"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{bank.bank_name}</p>
                        <p className="text-xs text-muted-foreground">{bank.currency}{bank.country ? ` · ${bank.country}` : ''}</p>
                      </div>
                      <ChevronDown size={16} className={cn("shrink-0 text-muted-foreground transition-transform", expandedId === bank.id && "rotate-180")} />
                    </button>
                    <AnimatePresence>
                      {expandedId === bank.id && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="p-4 pt-0 space-y-3 border-t border-border">
                            <div className="grid grid-cols-1 gap-2 text-xs">
                              <Field label={t('finIban') || 'IBAN / Número de conta'} value={bank.account_number} onCopy={() => copy(bank.account_number)} />
                              <Field label={t('finAccountHolder') || 'Titular da conta'} value={bank.account_holder} />
                              <Field label={t('finCurrency') || 'Moeda'} value={bank.currency} />
                            </div>
                            {bank.instructions && (
                              <div className="bg-amber-500/10 border border-amber-500/20 rounded-sm p-3 text-xs text-amber-500 font-semibold">
                                {bank.instructions}
                              </div>
                            )}

                            <div className="pt-2 border-t border-border space-y-2">
                              <p className="text-xs font-semibold text-foreground">{t('finAlreadyPaid') || 'Já efetuaste este pagamento?'}</p>
                              <input
                                type="number" min="0" step="0.01"
                                value={claimForm?.bankId === bank.id ? claimForm.amount : ''}
                                onChange={(e) => setClaimForm({ bankId: bank.id, amount: e.target.value, note: claimForm?.note || '' })}
                                placeholder={t('finAmountPaid') || `Valor pago (${bank.currency})`}
                                className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent"
                              />
                              <textarea
                                value={claimForm?.bankId === bank.id ? claimForm.note : ''}
                                onChange={(e) => setClaimForm({ bankId: bank.id, amount: claimForm?.amount || '', note: e.target.value })}
                                placeholder={t('finClaimNote') || 'Nota (opcional): referência, data, etc.'}
                                rows={2}
                                className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent resize-none"
                              />
                              <button
                                onClick={submitClaim}
                                disabled={submitting || claimForm?.bankId !== bank.id}
                                className="w-full py-2.5 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                              >
                                {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                {t('finReportPayment') || 'Reportar pagamento efetuado'}
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

const Field: React.FC<{ label: string; value: string; onCopy?: () => void }> = ({ label, value, onCopy }) => (
  <div className="bg-surface-2 border border-border rounded-sm p-2.5 flex items-center justify-between gap-2">
    <div className="min-w-0">
      <p className="text-muted-foreground font-semibold">{label}</p>
      <p className="text-foreground font-bold break-all">{value}</p>
    </div>
    {onCopy && (
      <button onClick={onCopy} className="shrink-0 p-1.5 hover:bg-border rounded-sm text-muted-foreground hover:text-accent transition-colors">
        <Copy size={13} />
      </button>
    )}
  </div>
);
