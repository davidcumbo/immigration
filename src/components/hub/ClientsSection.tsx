import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Users, Search, AlertCircle, X, MessageSquare, Lock, Trash2, Calendar,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import {
  CLIENT_STAGES, addHubClientNote, deleteHubClientNote, fetchHubClientDetail,
  fetchHubClients, formatBookingSlot, hubQueryKeys, hubStageLabelKey,
  setHubClientStage, type ClientStage,
} from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { cn } from '../../lib/utils';
import { openMessages } from '../../lib/desktopMessages';
import { Avatar } from '../Avatar';
import {
  SectionHeading, HubCard, EmptyState, RowSkeletons, StatusBadge, HubButton,
} from './HubPrimitives';

function ClientDetail({
  clientId,
  businessId,
  onClose,
}: {
  clientId: string;
  businessId: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [noteDraft, setNoteDraft] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: hubQueryKeys.clientDetail(user?.id ?? '', clientId),
    queryFn: () => fetchHubClientDetail(clientId),
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label={t('close') || 'Fechar'}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="ui-liquid-dialog ui-liquid-dialog--drawer relative w-full sm:max-w-md h-full overflow-y-auto">
        <div className="sticky top-0 backdrop-blur-xl border-b border-border px-3 sm:px-4 py-3 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full overflow-hidden border border-border shrink-0">
            <Avatar src={data?.client?.avatar_url ?? ''} className="w-full h-full" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-foreground break-words">
              {data?.client?.full_name || t('hubUnknownClient') || 'Cliente'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close') || 'Fechar'}
            className="p-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-3 sm:p-4 space-y-5">
          {isLoading ? (
            <RowSkeletons count={3} />
          ) : (
            <>
              <section>
                <h3 className="text-xs font-bold text-muted-foreground mb-2">
                  {t('hubStage') || 'Estado'}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {CLIENT_STAGES.map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      disabled={stageMutation.isPending}
                      onClick={() => stageMutation.mutate(stage)}
                      className={cn(
                        'px-2 py-1 rounded-sm border text-xs font-semibold transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                        data?.stage === stage
                          ? 'bg-accent/10 border-accent/20 text-accent'
                          : 'bg-surface border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t(hubStageLabelKey(stage)) || stage}
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <HubButton
                  className="w-full"
                  onClick={() =>
                    openMessages(navigate, `/messages?type=user&id=${clientId}&businessId=${businessId}`)
                  }
                >
                  <MessageSquare size={13} />
                  {t('hubOpenConversation') || 'Abrir conversa'}
                </HubButton>
              </section>

              <section>
                <h3 className="text-xs font-bold text-muted-foreground mb-2">
                  {t('hubAppointmentsAndServices') || 'Marcações e serviços'}
                </h3>
                {(data?.bookings?.length ?? 0) === 0 ? (
                  <EmptyState
                    icon={<Calendar size={15} />}
                    title={t('hubNoBookingsForClient') || 'Sem marcações.'}
                  />
                ) : (
                  <HubCard className="divide-y divide-border">
                    {data!.bookings.map((b) => (
                      <div key={b.id} className="p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground min-w-0 break-words">
                            {b.service_title || t('hubNoService') || 'Sem serviço'}
                          </p>
                          <StatusBadge
                            tone={b.status === 'approved' ? 'accent' : 'neutral'}
                            label={b.status || '—'}
                          />
                        </div>
                        <p className="text-xs font-bold text-muted-foreground mt-0.5 break-words">
                          {formatBookingSlot(b.booking_date, b.booking_time)}
                          {b.service_price ? ` · ${b.service_price} ${b.service_currency ?? ''}` : ''}
                        </p>
                      </div>
                    ))}
                  </HubCard>
                )}
              </section>

              <section>
                <h3 className="text-xs font-bold text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Lock size={11} />
                  {t('hubPrivateNotes') || 'Notas privadas'}
                </h3>
                <p className="text-xs font-semibold text-muted-foreground mb-2">
                  {t('hubPrivateNotesHint') ||
                    'Só você vê estas notas. Nunca aparecem na página pública nem para o cliente.'}
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const body = noteDraft.trim();
                    if (body) noteMutation.mutate(body);
                  }}
                  className="space-y-2"
                >
                  <label htmlFor="hub-note" className="sr-only">
                    {t('hubPrivateNotes') || 'Notas privadas'}
                  </label>
                  <textarea
                    id="hub-note"
                    value={noteDraft}
                    maxLength={4000}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder={t('hubNotePlaceholder') || 'Escreva uma nota...'}
                    className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50 resize-none h-20 placeholder-muted-foreground"
                  />
                  <HubButton
                    type="submit"
                    variant="primary"
                    disabled={!noteDraft.trim() || noteMutation.isPending}
                  >
                    {t('hubAddNote') || 'Guardar nota'}
                  </HubButton>
                </form>

                {(data?.notes?.length ?? 0) > 0 && (
                  <ul className="mt-3 space-y-2">
                    {data!.notes.map((n) => (
                      <li key={n.id} className="rounded-sm border border-border bg-surface p-2.5">
                        <p className="text-sm font-semibold text-foreground whitespace-pre-wrap break-words">
                          {n.body}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <span className="text-xs font-bold text-muted-foreground">
                            {new Date(n.created_at).toLocaleDateString()}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteNote.mutate(n.id)}
                            aria-label={t('delete') || 'Apagar'}
                            className="p-1 rounded-sm text-muted-foreground hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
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

export function ClientsSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [stage, setStage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [openClient, setOpenClient] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.clients(user?.id ?? '', stage, search),
    queryFn: () => fetchHubClients(stage, search),
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeading
        title={t('hubNavClients') || 'Clientes'}
        description={
          t('hubClientsDesc') ||
          'A mesma identidade HIMMIH do cliente, com a sua camada de acompanhamento profissional.'
        }
      />

      <div className="relative">
        <Search
          size={15}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
        />
        <label htmlFor="hub-client-search" className="sr-only">
          {t('hubSearchClients') || 'Procurar clientes'}
        </label>
        <input
          id="hub-client-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('hubSearchClients') || 'Procurar clientes'}
          className="w-full bg-surface border border-border rounded-sm py-2 pl-8 pr-3 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50 placeholder-muted-foreground"
        />
      </div>

      <div className="flex gap-1 overflow-x-auto -mx-1 px-1">
        <button
          type="button"
          onClick={() => setStage(null)}
          className={cn(
            'shrink-0 px-3 py-1.5 rounded-sm border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            stage === null
              ? 'bg-accent/10 border-accent/20 text-accent'
              : 'bg-surface border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {t('hubAllStages') || 'Todos'}
        </button>
        {CLIENT_STAGES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStage(s)}
            className={cn(
              'shrink-0 px-3 py-1.5 rounded-sm border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              stage === s
                ? 'bg-accent/10 border-accent/20 text-accent'
                : 'bg-surface border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {t(hubStageLabelKey(s)) || s}
          </button>
        ))}
      </div>

      <HubCard>
        {isLoading ? (
          <RowSkeletons count={4} />
        ) : (data?.length ?? 0) === 0 ? (
          <div className="p-3">
            <EmptyState
              icon={<Users size={16} />}
              title={t('hubNoClients') || 'Ainda não há clientes neste estado.'}
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data!.map((c) => (
              <li key={c.client_id}>
                <button
                  type="button"
                  onClick={() => setOpenClient(c.client_id)}
                  className="w-full text-left p-3 flex items-start gap-3 hover:bg-surface-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
                >
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                    <Avatar src={c.avatar_url ?? ''} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {c.full_name || t('hubUnknownClient') || 'Cliente'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground break-words">
                      {c.bookings_total} {t('hubBookingsShort') || 'marcações'}
                      {c.next_appointment_at
                        ? ` · ${t('hubNext') || 'próxima'} ${c.next_appointment_at.slice(0, 10)}`
                        : ''}
                      {c.note_count > 0 ? ` · ${c.note_count} ${t('hubNotesShort') || 'notas'}` : ''}
                    </p>
                  </div>
                  <StatusBadge
                    tone={c.bookings_pending > 0 ? 'accent' : 'neutral'}
                    label={t(hubStageLabelKey(c.stage)) || c.stage}
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </HubCard>

      {openClient && (
        <ClientDetail
          clientId={openClient}
          businessId={business.id}
          onClose={() => setOpenClient(null)}
        />
      )}
    </div>
  );
}

export default ClientsSection;
