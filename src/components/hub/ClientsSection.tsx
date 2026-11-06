import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Lock, MessageSquare, Trash2, Users, X } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { localeTag } from '../../lib/i18n/language';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import {
  CLIENT_STAGES, addHubClientNote, deleteHubClientNote, fetchHubClientDetail,
  fetchHubClients, hubQueryKeys, hubStageLabelKey,
  setHubClientStage, type ClientStage,
} from '../../lib/professionalHub';
import { openMessages } from '../../lib/desktopMessages';
import { DashAvatar, DashCard, DashGrid, DashPage, DashSearch, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { HubLoadError } from './HubLoadError';

/** What a stage says at a glance: orange asks the specialist for a move, green is going well, grey is quiet. */
const STAGE_CHIP: Record<string, string> = {
  new_lead: 'dash-chip dash-chip--accent',
  waiting_documents: 'dash-chip dash-chip--accent',
  active: 'dash-chip dash-chip--good',
  in_progress: 'dash-chip dash-chip--good',
  completed: 'dash-chip dash-chip--good',
};

/** The word and the colour of a booking's status in a client's history. */
const BOOKING_STATUS: Record<string, { key: string; chip: string }> = {
  pending: { key: 'bookingStatusPending', chip: 'dash-chip dash-chip--accent' },
  approved: { key: 'bookingStatusApproved', chip: 'dash-chip dash-chip--good' },
  completed: { key: 'bookingStatusCompleted', chip: 'dash-chip' },
  rejected: { key: 'bookingStatusRejected', chip: 'dash-chip dash-chip--bad' },
  cancelled: { key: 'bookingStatusCancelled', chip: 'dash-chip dash-chip--bad' },
};

/** One client's page, as a drawer: the stage, the bookings with them and the private notes. */
function ClientDetail({
  clientId,
  onClose,
}: {
  clientId: string;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const titleId = useId();
  const [noteDraft, setNoteDraft] = useState('');
  const locale = localeTag(language);

  const { data, isLoading, isError, refetch } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.clientDetail(user?.id ?? '', clientId),
    queryFn: () => fetchHubClientDetail(clientId),
    enabled: !!user?.id,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: hubQueryKeys.clientDetail(user?.id ?? '', clientId) });
    queryClient.invalidateQueries({ queryKey: ['professional-hub', 'clients', user?.id ?? ''] });
  };

  const stageMutation = useMutation({
    mutationFn: (stage: ClientStage) => setHubClientStage(clientId, stage),
    onSuccess: () => {
      invalidate();
      addToast(t('hubStageUpdated') || 'Estado atualizado.', 'success');
    },
    onError: () => addToast(t('hubStageUpdateError') || 'Não foi possível atualizar o estado.', 'error'),
  });

  const noteMutation = useMutation({
    mutationFn: (body: string) => addHubClientNote(clientId, body),
    onSuccess: () => {
      setNoteDraft('');
      invalidate();
    },
    onError: () => addToast(t('hubNoteError') || 'Não foi possível guardar a nota.', 'error'),
  });

  const deleteNote = useMutation({
    mutationFn: (noteId: string) => deleteHubClientNote(noteId),
    onSuccess: invalidate,
    onError: () => addToast(t('hubNoteError') || 'Não foi possível apagar a nota.', 'error'),
  });

  const name = data?.client?.fullName || t('hubUnknownClient');
  const bookings = data?.bookings ?? [];
  const notes = data?.notes ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button
        type="button"
        aria-label={t('close') || 'Fechar'}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="dash-dialog ui-liquid-dialog ui-liquid-dialog--drawer hubd-drawer relative h-full w-full sm:max-w-md">
        <div className="dash-dialog-head">
          <DashAvatar name={name} />
          <h2 id={titleId} className="dash-dialog-title min-w-0 flex-1 break-words">{name}</h2>
          <button type="button" className="dash-icon-btn" onClick={onClose} aria-label={t('close') || 'Fechar'}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="hubd-drawer-body">
          {isLoading ? (
            <div className="dash-skeleton" style={{ height: 220 }} />
          ) : isError ? (
            <HubLoadError onRetry={() => void refetch()} />
          ) : (
            <>
              <section>
                <h3 className="hubd-label">{t('hubStage') || 'Estado'}</h3>
                <div className="dash-actions">
                  {CLIENT_STAGES.map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      aria-pressed={data?.stage === stage}
                      disabled={stageMutation.isPending}
                      onClick={() => stageMutation.mutate(stage)}
                      className={data?.stage === stage ? 'dash-btn dash-btn--ink' : 'dash-btn'}
                    >
                      {t(hubStageLabelKey(stage)) || stage}
                    </button>
                  ))}
                </div>
              </section>

              <button
                type="button"
                className="dash-btn hubd-wide"
                onClick={() => openMessages(navigate, `/messages?type=user&id=${clientId}`)}
              >
                <MessageSquare size={14} aria-hidden="true" />
                {t('hubOpenConversation') || 'Abrir conversa'}
              </button>

              <section>
                <h3 className="hubd-label">{t('hubAppointmentsAndServices') || 'Marcações e serviços'}</h3>
                {bookings.length === 0 ? (
                  <p className="dash-empty">
                    <Calendar className="mr-2 inline h-4 w-4" aria-hidden="true" />
                    {t('hubNoBookingsForClient') || 'Sem marcações.'}
                  </p>
                ) : (
                  <ul className="dash-rows">
                    {bookings.map((b) => {
                      const status = BOOKING_STATUS[b.status];
                      return (
                        <li key={b.id} className="dash-row">
                          <span className="dash-row-main">
                            <span className="dash-row-title dash-row-title--wrap">{b.serviceTitle || t('hubNoService')}</span>
                            <span className="dash-row-desc hubd-wrap">
                              {formatBookingWhen(b, 'specialist', viewerTimeZone(), locale, t)}
                            </span>
                          </span>
                          <span className={status?.chip ?? 'dash-chip'}>{status ? t(status.key) : b.status || '—'}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="hubd-label">
                  <Lock size={12} aria-hidden="true" />
                  {t('hubPrivateNotes') || 'Notas privadas'}
                </h3>
                <form
                  className="hubd-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const body = noteDraft.trim();
                    if (body) noteMutation.mutate(body);
                  }}
                >
                  <p className="hubd-hint">
                    {t('hubPrivateNotesHint') ||
                      'Só você vê estas notas. Nunca aparecem na página pública nem para o cliente.'}
                  </p>
                  <label htmlFor="hub-note" className="dash-sr-only">
                    {t('hubPrivateNotes') || 'Notas privadas'}
                  </label>
                  <textarea
                    id="hub-note"
                    className="dash-textarea"
                    value={noteDraft}
                    maxLength={4000}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder={t('hubNotePlaceholder') || 'Escreva uma nota...'}
                  />
                  <button
                    type="submit"
                    className="dash-btn dash-btn--ink"
                    disabled={!noteDraft.trim() || noteMutation.isPending}
                  >
                    {t('hubAddNote') || 'Guardar nota'}
                  </button>
                </form>

                {notes.length > 0 && (
                  <ul className="dash-rows">
                    {notes.map((n) => (
                      <li key={n.id} className="dash-row hubd-note">
                        <span className="dash-row-main">
                          <span className="hubd-note-text">{n.body}</span>
                          <span className="hubd-note-meta">
                            {new Date(n.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="dash-icon-btn"
                          onClick={() => deleteNote.mutate(n.id)}
                          aria-label={t('delete') || 'Apagar'}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ClientsSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const [stage, setStage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [openClient, setOpenClient] = useState<string | null>(null);
  const locale = localeTag(language);

  const { data, isLoading, isError, refetch } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.clients(user?.id ?? '', stage, search),
    queryFn: () => fetchHubClients(stage, search),
    enabled: !!user?.id,
  });
  const clients = data ?? [];

  const stages: Array<{ id: string | null; label: string }> = [
    { id: null, label: t('hubAllStages') || 'Todos' },
    ...CLIENT_STAGES.map((s) => ({ id: s, label: t(hubStageLabelKey(s)) || s })),
  ];

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        <DashCard
          span={12}
          title={t('hubNavClients') || 'Clientes'}
          description={
            t('hubClientsDesc') ||
            'A mesma identidade HIMMIH TRIP do cliente, com a sua camada de acompanhamento profissional.'
          }
        >
          <div className="dash-toolbar">
            <DashSearch value={search} onChange={setSearch} label={t('hubSearchClients') || 'Procurar clientes'} />
          </div>

          <div className="hubd-tabs">
            <DashTabs label={t('hubStage') || 'Estado'} role="tablist">
              {stages.map((s) => (
                <button
                  key={s.id ?? 'all'}
                  type="button"
                  role="tab"
                  aria-selected={stage === s.id}
                  className="dash-tab"
                  onClick={() => setStage(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </DashTabs>
          </div>

          {isLoading ? (
            <div className="dash-skeleton" style={{ height: 240 }} />
          ) : isError ? (
            <HubLoadError onRetry={() => void refetch()} />
          ) : clients.length === 0 ? (
            <p className="dash-empty">
              <Users className="mr-2 inline h-4 w-4" aria-hidden="true" />
              {t('hubNoClients') || 'Ainda não há clientes neste estado.'}
            </p>
          ) : (
            <ul className="dash-rows">
              {clients.map((c) => {
                const name = c.full_name || t('hubUnknownClient') || 'Cliente';
                const next = c.next_appointment_at
                  ? new Date(c.next_appointment_at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
                  : null;
                return (
                  <li key={c.client_id}>
                    <button type="button" className="dash-row" onClick={() => setOpenClient(c.client_id)}>
                      <DashAvatar name={name} />
                      <span className="dash-row-main">
                        <span className="dash-row-title dash-row-title--wrap">{name}</span>
                        <span className="dash-row-desc hubd-wrap">
                          {c.bookings_total} {t('hubBookingsShort') || 'marcações'}
                          {next ? ` · ${t('hubNext') || 'próxima'} ${next}` : ''}
                          {c.note_count > 0 ? ` · ${c.note_count} ${t('hubNotesShort') || 'notas'}` : ''}
                        </span>
                      </span>
                      <span className={c.bookings_pending > 0 ? 'dash-chip dash-chip--accent' : STAGE_CHIP[c.stage] ?? 'dash-chip'}>
                        {t(hubStageLabelKey(c.stage)) || c.stage}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </DashCard>
      </DashGrid>

      {openClient && (
        <ClientDetail clientId={openClient} onClose={() => setOpenClient(null)} />
      )}
    </DashPage>
  );
}

export default ClientsSection;
