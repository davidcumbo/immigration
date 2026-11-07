import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { listProductTransfers, decideProductTransfer, type ProductTransfers } from '../lib/transferEvidenceClient';
import { matchesPaymentSearch } from '../lib/paymentReferences';
import { DashCard } from '../dashboard/DashKit';
import { AdminTransferEvidenceLegend, AdminTransferEvidenceRow, useAdminTransferEvidence } from './TransferEvidence';

/**
 * The bank-transfer queues of HIMMIH Business (plans, Panfilo.ai credits) and HIMMIH Ads (deposits) in the staff console,
 * beside HIMMIH TRIP's own (the owner, 2026-11-07: "os planos do business e ads devem aparecer todos aqui, aqui é seguro").
 * Each row is the console's compact row with the coloured reference and the transfer evidence (date, place, selfie); a
 * Business request is approved or refused here, an Ads deposit refused here and CONFIRMED in Ads Manager, which asks for the
 * amount that arrived. Every read and decision goes through the Worker with the staff member's own token, and each product's
 * own staff function decides who may — a staff member of only one product sees only that one.
 */

type Kind = 'business_plan' | 'business_credit' | 'ads_deposit';
interface Row { kind: Kind; id: string; reference: string; who: string; what: string; amount: string; at: string }

const money = (cents: number, currency = 'USD') => {
  try { return new Intl.NumberFormat('pt-PT', { style: 'currency', currency }).format(cents / 100); } catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
};
const day = (iso: string) => {
  try { return new Date(iso).toLocaleDateString('pt-PT'); } catch { return iso; }
};

export function AdminProductTransfers() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [data, setData] = useState<ProductTransfers | 'failed' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(() => {
    listProductTransfers().then(setData, () => setData('failed'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo<Row[]>(() => {
    if (!data || data === 'failed') return [];
    return [
      ...data.business_plans.map((r): Row => ({ kind: 'business_plan', id: r.id, reference: r.reference, who: r.organization_name, what: `${r.plan_name} · ${r.duration_months} m`, amount: money(r.amount_cents, r.currency), at: r.created_at })),
      ...data.business_credits.map((r): Row => ({ kind: 'business_credit', id: r.id, reference: r.reference, who: r.organization_name, what: `${r.pack_name} · ${r.credits.toLocaleString('pt-PT')}`, amount: money(r.amount_cents), at: r.created_at })),
      ...data.ads_deposits.map((r): Row => ({ kind: 'ads_deposit', id: r.id, reference: r.reference, who: r.account_name, what: r.requester_name || '', amount: money(r.amount_cents, r.currency), at: r.created_at })),
    ];
  }, [data]);
  const shown = rows.filter((row) => matchesPaymentSearch(search, row.reference, row.who, row.what));
  const evidence = useAdminTransferEvidence(shown.map((row) => row.reference));

  const decide = async (row: Row, approve: boolean) => {
    let note: string | undefined;
    if (approve) {
      if (!confirm(t('finProductConfirmApprove') || 'Aprovar este pedido? Confirma que a transferência chegou ao banco.')) return;
    } else {
      const reason = prompt(t('finProductRejectReason') || 'Motivo da recusa (quem pediu vai lê-lo):');
      if (!reason || !reason.trim()) return;
      note = reason.trim().slice(0, 500);
    }
    setBusy(row.id);
    try {
      await decideProductTransfer({ kind: row.kind, id: row.id, approve, note });
      addToast(t('finProductDecided') || 'Pedido atualizado.', 'success');
      load();
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao processar.', 'error');
    } finally { setBusy(null); }
  };

  const section = (kind: Kind, title: string, hint?: ReactNode) => {
    const mine = shown.filter((row) => row.kind === kind);
    return (
      <div key={kind}>
        <h4 className="dash-row-title">{title} ({rows.filter((row) => row.kind === kind).length})</h4>
        {hint && <p className="dash-card-desc">{hint}</p>}
        {mine.length === 0 ? <p className="dash-empty">{t('finProductNone') || 'Nenhum pedido pendente.'}</p> : (
          <ul className="dash-rows">
            {mine.map((row) => (
              <AdminTransferEvidenceRow
                key={row.id} reference={row.reference} state={evidence.stateOf(row.reference)} onChanged={evidence.reload}
                head={<>
                  <span className="dash-row-title">{row.who}</span>
                  {row.what && <span className="dash-row-desc">{row.what}</span>}
                  <span className="dash-row-value">{row.amount}</span>
                  <span className="dash-row-desc">{day(row.at)}</span>
                </>}
                actions={<>
                  <button type="button" onClick={() => void decide(row, false)} disabled={busy === row.id} className="dash-btn">
                    <XCircle size={14} aria-hidden="true" /> {t('finReject') || 'Rejeitar'}
                  </button>
                  {row.kind !== 'ads_deposit' && (
                    <button type="button" onClick={() => void decide(row, true)} disabled={busy === row.id} className="dash-btn dash-btn--ink">
                      {busy === row.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                      {t('finProductApprove') || 'Aprovar'}
                    </button>
                  )}
                </>}
              />
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <DashCard span={12} index={1} title={t('finProductTitle') || 'Planos e depósitos do Business e do Ads'}
      description={data === null ? '…' : data === 'failed' ? (t('finProductFailed') || 'Não foi possível carregar.') : `${rows.length} ${t('finPendingClaimsCount') || 'à espera de verificação'}`}>
      {data && data !== 'failed' && (
        <>
          <input type="search" className="dash-input" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={t('finSearchByReference')} aria-label={t('finSearchByReference')} />
          <AdminTransferEvidenceLegend />
          {section('business_plan', t('finProductBusinessPlans') || 'Planos do Business (HB-)')}
          {section('business_credit', t('finProductBusinessCredits') || 'Créditos Panfilo.ai do Business (HC-)')}
          {section('ads_deposit', t('finProductAdsDeposits') || 'Depósitos do Ads (HA-)',
            t('finProductAdsHint') || 'Para confirmar um depósito, abra o Ads Manager: pede o valor que chegou ao banco.')}
        </>
      )}
    </DashCard>
  );
}
