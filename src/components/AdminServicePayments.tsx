/**
 * Admin › Service Payment — Pedidos / Confirmados / Concluídos / Não Concluídos.
 * Manual bank/crypto approvals land in Pedidos with the same HS- transfer evidence
 * (date/time, full name, location, selfie) as Créditos; card settles only after HandyPay.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Ban, Wallet } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { formatReferenceAmount, matchesPaymentSearch } from '../lib/paymentReferences';
import { localeTag } from '../lib/i18n/language';
import {
  adminApproveServiceBookingPayment,
  adminMarkRefund95,
  adminRefuseServiceBookingPayment,
} from '../lib/serviceBookingPayments';
import { DashCard, DashTabs } from '../dashboard/DashKit';
import { BookingReasonDialog } from './booking/BookingReasonDialog';
import { AdminTransferEvidenceLegend, AdminTransferEvidenceRow, useAdminTransferEvidence } from './TransferEvidence';

type Tab = 'pedidos' | 'confirmados' | 'concluidos' | 'nao_concluidos';
type PayFilter = 'all' | 'card' | 'bank' | 'crypto';

interface BookingPayRow {
  id: string;
  status: string;
  starts_at: string;
  ends_at: string;
  price: number | null;
  currency: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  not_completed_reason: string | null;
  refund_95_status: string;
  user_id: string;
  business_id: string;
  service_title: string | null;
  user_name: string | null;
  specialist_name: string | null;
  specialist_profile_id: string | null;
  request_id: string | null;
  crypto_hash: string | null;
  proof_note: string | null;
}

const REASON_LABEL: Record<string, string> = {
  expired: 'Expirado',
  admin_refused: 'Recusado pelo Admin',
  specialist_no_show: 'Falta do Especialista - Reembolso 95% Solicitado',
  customer_cancelled: 'Cancelado pelo cliente',
  other: 'Não concluído',
};

export function AdminServicePayments() {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const [tab, setTab] = useState<Tab>('pedidos');
  const [filter, setFilter] = useState<PayFilter>('all');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<BookingPayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refuseId, setRefuseId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: bookings, error: bErr } = await supabase
        .from('bookings')
        .select(`
          id, status, starts_at, ends_at, price, currency,
          payment_method, payment_reference, not_completed_reason, refund_95_status,
          user_id, business_id,
          service:services(title),
          user:profiles!bookings_user_id_fkey(full_name),
          business:business_profiles!bookings_business_id_fkey(owner_id, name)
        `)
        .in('status', ['pending_approval', 'approved', 'completed', 'not_completed'])
        .order('starts_at', { ascending: false })
        .limit(200);
      if (bErr) throw bErr;

      const bookingIds = (bookings ?? []).map((b) => (b as { id: string }).id);
      const { data: payReqs } = bookingIds.length
        ? await supabase
          .from('service_booking_payment_requests')
          .select('id, booking_id, crypto_hash, proof_note, reference, status')
          .in('booking_id', bookingIds)
        : { data: [] as Array<Record<string, unknown>> };

      const reqByBooking = new Map<string, Record<string, unknown>>();
      for (const r of payReqs ?? []) {
        const bookingId = r.booking_id as string;
        const prev = reqByBooking.get(bookingId);
        // Prefer the open pending request; otherwise keep the newest row we saw.
        if (!prev || r.status === 'pending') reqByBooking.set(bookingId, r);
      }

      const mapped: BookingPayRow[] = (bookings ?? []).map((raw) => {
        const b = raw as Record<string, unknown>;
        const service = b.service as { title?: string } | null;
        const user = b.user as { full_name?: string } | null;
        const business = b.business as { owner_id?: string; name?: string } | null;
        const req = reqByBooking.get(b.id as string);
        const reference = (req?.reference as string | null)
          ?? (b.payment_reference as string | null)
          ?? null;
        return {
          id: b.id as string,
          status: b.status as string,
          starts_at: b.starts_at as string,
          ends_at: b.ends_at as string,
          price: b.price as number | null,
          currency: b.currency as string | null,
          payment_method: b.payment_method as string | null,
          payment_reference: reference,
          not_completed_reason: b.not_completed_reason as string | null,
          refund_95_status: (b.refund_95_status as string) || 'none',
          user_id: b.user_id as string,
          business_id: b.business_id as string,
          service_title: service?.title ?? null,
          user_name: user?.full_name ?? null,
          specialist_name: business?.name ?? null,
          specialist_profile_id: business?.owner_id ?? null,
          request_id: req?.status === 'pending' ? (req.id as string) : null,
          crypto_hash: (req?.crypto_hash as string | null) ?? null,
          proof_note: (req?.proof_note as string | null) ?? null,
        };
      });
      setRows(mapped);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'load_failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const pedidos = useMemo(() => rows.filter((r) => r.status === 'pending_approval'), [rows]);
  const confirmados = useMemo(() => rows.filter((r) => r.status === 'approved'), [rows]);
  const concluidos = useMemo(() => rows.filter((r) => r.status === 'completed'), [rows]);
  const nao = useMemo(() => rows.filter((r) => r.status === 'not_completed'), [rows]);

  const visible = useMemo(() => {
    const base = tab === 'pedidos' ? pedidos
      : tab === 'confirmados' ? confirmados
        : tab === 'concluidos' ? concluidos
          : nao;
    return base.filter((r) => {
      if (filter !== 'all' && r.payment_method !== filter) return false;
      return matchesPaymentSearch(search, r.payment_reference, r.user_name, r.specialist_name, r.service_title);
    });
  }, [tab, pedidos, confirmados, concluidos, nao, filter, search]);

  const transferEvidence = useAdminTransferEvidence(visible.map((r) => r.payment_reference));

  const approve = async (requestId: string, startsAt: string) => {
    const past = Date.parse(startsAt) <= Date.now();
    if (past && !window.confirm('A hora da consulta já passou. Confirmar aprovação mesmo assim?')) return;
    setBusyId(requestId);
    try {
      await adminApproveServiceBookingPayment(requestId);
      await load();
      setTab('confirmados');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'approve_failed');
    } finally {
      setBusyId(null);
    }
  };

  const refuse = async (requestId: string, reason: string | null) => {
    if (!reason) return;
    setBusyId(requestId);
    try {
      await adminRefuseServiceBookingPayment(requestId, reason);
      setRefuseId(null);
      await load();
      setTab('nao_concluidos');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'refuse_failed');
    } finally {
      setBusyId(null);
    }
  };

  const markRefund = async (bookingId: string) => {
    setBusyId(bookingId);
    try {
      await adminMarkRefund95(bookingId, true);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'refund_failed');
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { id: 'pedidos' as const, label: 'Pedidos', icon: Clock, count: pedidos.length },
    { id: 'confirmados' as const, label: 'Confirmados', icon: CheckCircle2, count: confirmados.length },
    { id: 'concluidos' as const, label: 'Concluídos', icon: Wallet, count: concluidos.length },
    { id: 'nao_concluidos' as const, label: 'Não Concluídos', icon: Ban, count: nao.length },
  ];

  return (
    <div className="dash-span-12 space-y-4">
      <DashCard span={12} title="Service Payment" description="Pagamentos de mentorias e serviços de especialistas.">
        <DashTabs label="Service Payment" role="tablist">
          {tabs.map((section) => (
            <button
              key={section.id}
              type="button"
              role="tab"
              className="dash-tab"
              aria-selected={tab === section.id}
              onClick={() => setTab(section.id)}
            >
              <section.icon size={14} aria-hidden />
              {section.label}
              <span className="dash-nav-count">{section.count}</span>
            </button>
          ))}
        </DashTabs>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('finSearchByReference') || t('search') || 'Pesquisar'}
            className="ui-input max-w-xs"
            aria-label={t('finSearchByReference') || 'Pesquisar por referência'}
          />
          {tab === 'confirmados' && (
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as PayFilter)}
              className="ui-input max-w-[12rem]"
              aria-label="Método de pagamento"
            >
              <option value="all">Todos</option>
              <option value="card">Cartão</option>
              <option value="bank">Transferência</option>
              <option value="crypto">Cripto</option>
            </select>
          )}
        </div>

        {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
        {loading ? (
          <div className="dash-skeleton mt-4" style={{ height: 180 }} aria-busy="true" />
        ) : visible.length === 0 ? (
          <p className="dash-empty mt-4">Nenhum pedido nesta aba.</p>
        ) : (
          <>
            <AdminTransferEvidenceLegend />
            <ul className="dash-rows mt-4">
              {visible.map((row) => (
                <AdminTransferEvidenceRow
                  key={row.id}
                  reference={row.payment_reference}
                  state={transferEvidence.stateOf(row.payment_reference)}
                  onChanged={transferEvidence.reload}
                  head={(
                    <>
                      <span className="dash-row-title">
                        {row.service_title || 'Serviço'} · {new Date(row.starts_at).toLocaleString(locale)}
                      </span>
                      <span className="dash-row-desc">
                        Especialista:{' '}
                        {row.specialist_profile_id ? (
                          <Link className="text-accent underline" to={`/profile/${row.specialist_profile_id}`}>
                            {row.specialist_name || '—'}
                          </Link>
                        ) : (row.specialist_name || '—')}
                        {' · '}
                        Utilizador:{' '}
                        <Link className="text-accent underline" to={`/profile/${row.user_id}`}>
                          {row.user_name || '—'}
                        </Link>
                      </span>
                      <span className="dash-row-value">
                        {row.price != null && row.currency
                          ? formatReferenceAmount(Number(row.price), row.currency, locale)
                          : '—'}
                        {row.payment_method ? ` · ${row.payment_method}` : ''}
                      </span>
                      {tab === 'nao_concluidos' && row.not_completed_reason && (
                        <span className="dash-row-desc text-error font-semibold">
                          {REASON_LABEL[row.not_completed_reason] || row.not_completed_reason}
                        </span>
                      )}
                      {row.crypto_hash && (
                        <span className="dash-row-desc break-all">Hash: {row.crypto_hash}</span>
                      )}
                      {row.proof_note && <span className="dash-row-desc">{row.proof_note}</span>}
                    </>
                  )}
                  actions={(
                    <>
                      {tab === 'pedidos' && row.request_id && (
                        <>
                          <button
                            type="button"
                            className="dash-btn dash-btn--ink"
                            disabled={busyId === row.request_id}
                            onClick={() => void approve(row.request_id!, row.starts_at)}
                          >
                            Aprovar
                          </button>
                          <button
                            type="button"
                            className="dash-btn"
                            disabled={busyId === row.request_id}
                            onClick={() => setRefuseId(row.request_id)}
                          >
                            Recusar
                          </button>
                        </>
                      )}
                      {tab === 'nao_concluidos'
                        && row.not_completed_reason === 'specialist_no_show'
                        && row.refund_95_status === 'pending' && (
                        <button
                          type="button"
                          className="dash-btn dash-btn--ink"
                          disabled={busyId === row.id}
                          onClick={() => void markRefund(row.id)}
                        >
                          Reembolso 95% processado
                        </button>
                      )}
                    </>
                  )}
                />
              ))}
            </ul>
          </>
        )}
      </DashCard>

      {refuseId && (
        <BookingReasonDialog
          kind="reject"
          pending={busyId === refuseId}
          error={null}
          tone="dash"
          onClose={() => setRefuseId(null)}
          onConfirm={(reason) => void refuse(refuseId, reason)}
        />
      )}
    </div>
  );
}
