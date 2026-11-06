import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ChevronDown, Loader2, CheckCircle2, Copy } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { localeTag } from '../lib/i18n/language';
import * as fin from '../lib/financeClient';
import type { BankAccount, PaymentReference } from '../lib/financeClient';
import { formatReferenceAmount } from '../lib/paymentReferences';
import { captureTransferEvidence } from '../lib/transferEvidenceClient';
import './ui/listRows.css';

/**
 * The user-facing "Pay" flow (§17-19). Opened from the chat header once an
 * admin has activated payment assistance for the conversation. Shows every
 * active HIMMIH bank account as a collapsed row; expanding one logs a
 * "payment instructions shown" audit event and reveals the transfer details.
 * Submitting a claim never touches the ledger by itself — it only tells staff
 * "this user says they paid", exactly per §19.
 *
 * Above the banks, the reference to write on the transfer (20261106170000): the member's waiting plan
 * (HP-), waiting credit pack (HK-) or the payment HIMMIH asked for here (HT-) — one to choose when there
 * are several. The claim carries the chosen one, so staff find the money on the bank statement. With a
 * database from before references there are none, and the sheet works as it always did.
 *
 * The payment asked for here takes its HT- reference when the member opens the sheet (20261106170400): first HIMMIH
 * TRIP records the bank-transfer evidence — the location and a selfie after a visible countdown, each only if the
 * member allows it — and the reference then carries the moment and the place.
 */
export const PaymentModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [references, setReferences] = useState<PaymentReference[]>([]);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [claimForm, setClaimForm] = useState<{ bankId: string; amount: string; note: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const locale = localeTag(language);

  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    setExpandedId(null);
    setClaimForm(null);
    setLoading(true);
    // The payment asked for here, once: its reference is claimed after the evidence (a reopened sheet already has it).
    const openReferences = async () => {
      const refs = await fin.getMyPaymentReferences();
      if (refs.some((ref) => ref.kind === 'payment')) return refs;
      await captureTransferEvidence('HT');
      return fin.getMyPaymentReferences({ claimPayment: true });
    };
    Promise.all([fin.getBankAccounts(), openReferences()])
      .then(([b, refs]) => {
        setBanks(b.filter((x) => x.is_active));
        setReferences(refs);
        setSelectedRef(refs[0]?.reference ?? null);
      })
      .finally(() => setLoading(false));
  }, [open]);

  const selected = references.find((r) => r.reference === selectedRef) ?? null;

  /** What a reference pays for, in a few words: the plan, the pack, or the payment asked for here. */
  const describe = (ref: PaymentReference): string => {
    const what = ref.kind === 'plan'
      ? t('finReferencePlan').replace('{name}', ref.name ?? '')
      : ref.kind === 'credits'
        ? `${ref.credits ?? ''} ${t('creditsUnit')}`.trim()
        : t('finReferencePayment');
    return ref.amount != null && ref.currency ? `${what} · ${formatReferenceAmount(ref.amount, ref.currency, locale)}` : what;
  };

  /** The amount to suggest for this bank: the chosen reference's, when it is in the bank's currency. */
  const suggestedAmount = (bank: BankAccount): string =>
    selected?.amount != null && selected.currency?.toUpperCase() === bank.currency.toUpperCase() ? String(selected.amount) : '';

  const expand = async (bank: BankAccount) => {
    const next = expandedId === bank.id ? null : bank.id;
    setExpandedId(next);
    if (next) {
      fin.logPaymentInstructionsShown(bank.id).catch(() => {});
      setClaimForm({ bankId: bank.id, amount: suggestedAmount(bank), note: '' });
    }
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => addToast(t('finCopied'), 'success')).catch(() => {});
  };

  const submitClaim = async () => {
    if (!claimForm) return;
    const bank = banks.find((b) => b.id === claimForm.bankId);
    if (!bank) return;
    const amount = Number(claimForm.amount);
    if (!amount || amount <= 0) {
      addToast(t('finEnterAmount'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      await fin.createPaymentClaim({ bankAccountId: bank.id, amount, currency: bank.currency, note: claimForm.note, reference: selectedRef });
      setSubmitted(true);
      addToast(t('finClaimSubmitted'), 'success');
    } catch (err: any) {
      addToast(err?.message || t('finClaimFailed'), 'error');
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
              <h2 className="ui-section-label">{t('finPayTitle')}</h2>
              <button type="button" onClick={onClose} className="ui-control" aria-label={t('close')}>
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 pb-[env(safe-area-inset-bottom)]">
              {loading ? (
                <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent" size={22} /></div>
              ) : submitted ? (
                <div className="py-10 px-4 text-center space-y-3">
                  <CheckCircle2 className="mx-auto text-accent" size={36} />
                  <p className="ui-row-title">{t('finClaimSubmittedTitle')}</p>
                  <p className="ui-row-desc max-w-xs mx-auto">{t('finClaimSubmittedDesc')}</p>
                </div>
              ) : (
                <>
                  {selected && (
                    <section className="px-4 pt-3 pb-3 space-y-2 border-b border-border" aria-labelledby="pay-reference-title" data-testid="pay-reference">
                      <p id="pay-reference-title" className="ui-field-label ui-field-label--inline">{t('finReferenceTitle')}</p>
                      {references.length > 1 && (
                        <div role="radiogroup" aria-label={t('finReferenceWhich')} className="space-y-1">
                          <p className="ui-row-desc">{t('finReferenceWhich')}</p>
                          {references.map((ref) => (
                            <label key={ref.reference} className="flex items-center gap-2 text-sm cursor-pointer">
                              <input
                                type="radio"
                                name="pay-reference"
                                value={ref.reference}
                                checked={selectedRef === ref.reference}
                                onChange={() => setSelectedRef(ref.reference)}
                              />
                              <span>{describe(ref)}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      {references.length === 1 && <p className="ui-row-desc">{describe(selected)}</p>}
                      <div className="flex items-center justify-between gap-3 rounded-sm border border-border px-3 py-2">
                        <span className="font-mono text-lg font-bold tracking-wider break-all">{selected.reference}</span>
                        <button type="button" onClick={() => copy(selected.reference)} className="ui-control" title={t('copyText')} aria-label={t('copyText')}>
                          <Copy size={16} />
                        </button>
                      </div>
                      <p className="ui-row-desc">{t('finReferenceHint')}</p>
                    </section>
                  )}
                  <p className="ui-row-desc px-4 pt-3 pb-1">{t('finPaySubtitle')}</p>
                  {banks.length === 0 ? (
                    <p className="ui-row-desc text-center py-10 px-4">{t('finNoBanksAvailable')}</p>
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
                                <Field label={t('finIban')} value={bank.account_number} onCopy={() => copy(bank.account_number)} copyLabel={t('copyText')} />
                                <Field label={t('finAccountHolder')} value={bank.account_holder} />
                                <Field label={t('finCurrency')} value={bank.currency} />
                                {selected && <Field label={t('finReferenceTitle')} value={selected.reference} onCopy={() => copy(selected.reference)} copyLabel={t('copyText')} />}
                                {bank.instructions && (
                                  <div className="mx-4 my-3 border border-error rounded-sm p-3 text-xs text-error font-semibold">
                                    {bank.instructions}
                                  </div>
                                )}

                                <div className="border-t border-border px-4 py-4 space-y-3">
                                  <p className="ui-field-label ui-field-label--inline">{t('finAlreadyPaid')}</p>
                                  <input
                                    type="number" min="0" step="0.01"
                                    value={claimForm?.bankId === bank.id ? claimForm.amount : ''}
                                    onChange={(e) => setClaimForm({ bankId: bank.id, amount: e.target.value, note: claimForm?.note || '' })}
                                    placeholder={t('finAmountPaid').replace('{currency}', bank.currency)}
                                    aria-label={t('finAmountPaid').replace('{currency}', bank.currency)}
                                    className="ui-input"
                                  />
                                  <textarea
                                    value={claimForm?.bankId === bank.id ? claimForm.note : ''}
                                    onChange={(e) => setClaimForm({ bankId: bank.id, amount: claimForm?.amount || '', note: e.target.value })}
                                    placeholder={t('finClaimNote')}
                                    aria-label={t('finClaimNote')}
                                    rows={2}
                                    className="ui-input resize-none"
                                  />
                                  {selected && <p className="ui-row-desc">{t('finClaimReference').replace('{reference}', selected.reference)}</p>}
                                  <button
                                    type="button"
                                    onClick={submitClaim}
                                    disabled={submitting || claimForm?.bankId !== bank.id}
                                    className="ui-pill ui-pill--primary ui-pill--keep-label w-full disabled:opacity-50"
                                  >
                                    {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                    {t('finReportPayment')}
                                  </button>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ))}
                    </div>
                  )}
                </>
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
