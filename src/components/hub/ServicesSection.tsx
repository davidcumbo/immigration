import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Edit3, Trash2, AlertCircle, X, Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { hubQueryKeys } from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import {
  SectionHeading, HubCard, EmptyState, RowSkeletons, StatusBadge, HubButton,
} from './HubPrimitives';

interface ServiceRow {
  id: string;
  title: string | null;
  description: string | null;
  price: number | null;
  currency: string | null;
  duration: string | null;
  status: string;
}

const CURRENCIES = ['Euro', 'Dollar', 'Real', 'Kwanza'];
const DURATION_UNITS = ['minutes', 'hours', 'days'];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

interface ServiceDraft {
  id: string | null;
  title: string;
  description: string;
  price: string;
  currency: string;
  durationValue: string;
  durationUnit: string;
  availableDays: string[];
}

const emptyDraft: ServiceDraft = {
  id: null,
  title: '',
  description: '',
  price: '',
  currency: 'Euro',
  durationValue: '45',
  durationUnit: 'minutes',
  availableDays: [],
};

function ServiceForm({
  draft,
  businessId,
  onClose,
}: {
  draft: ServiceDraft;
  businessId: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ServiceDraft>(draft);

  const save = useMutation({
    mutationFn: async () => {
      const price = form.price.trim() === '' ? null : Number(form.price);
      if (price !== null && Number.isNaN(price)) {
        throw new Error('invalid-price');
      }
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        price,
        currency: form.currency,
        duration: `${form.durationValue} ${form.durationUnit}`,
        available_days: form.availableDays,
      };

      if (form.id) {
        // RLS restricts services writes to the owning business, so a tampered
        // id cannot reach another professional's row.
        const { error } = await supabase.from('services').update(payload).eq('id', form.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('services')
          .insert({ ...payload, business_id: businessId });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['business-services', businessId] });
      queryClient.invalidateQueries({ queryKey: hubQueryKeys.overview(user?.id ?? '') });
      addToast(t('hubServiceSaved') || 'Serviço guardado.', 'success');
      onClose();
    },
    onError: (e: Error) =>
      addToast(
        e.message === 'invalid-price'
          ? t('hubInvalidPrice') || 'Preço inválido.'
          : t('hubServiceSaveError') || 'Não foi possível guardar o serviço.',
        'error',
      ),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true">
      <button type="button" aria-label={t('close') || 'Fechar'} className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-background border border-border rounded-sm">
        <div className="sticky top-0 bg-background border-b border-border px-3 sm:px-4 py-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-foreground min-w-0 break-words">
            {form.id ? t('hubEditService') || 'Editar serviço' : t('hubCreateService') || 'Criar serviço'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close') || 'Fechar'}
            className="p-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="p-3 sm:p-4 space-y-3"
        >
          <div>
            <label htmlFor="svc-title" className="text-xs font-bold text-muted-foreground mb-1 block">
              {t('hubServiceTitle') || 'Título'}
            </label>
            <input
              id="svc-title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50"
            />
          </div>

          <div>
            <label htmlFor="svc-desc" className="text-xs font-bold text-muted-foreground mb-1 block">
              {t('description') || 'Descrição'}
            </label>
            <textarea
              id="svc-desc"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50 resize-none h-20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="svc-price" className="text-xs font-bold text-muted-foreground mb-1 block">
                {t('price') || 'Preço'}
              </label>
              <input
                id="svc-price"
                inputMode="decimal"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="svc-cur" className="text-xs font-bold text-muted-foreground mb-1 block">
                {t('currency') || 'Moeda'}
              </label>
              <select
                id="svc-cur"
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="svc-dur" className="text-xs font-bold text-muted-foreground mb-1 block">
                {t('duration') || 'Duração'}
              </label>
              <input
                id="svc-dur"
                inputMode="numeric"
                value={form.durationValue}
                onChange={(e) => setForm({ ...form, durationValue: e.target.value })}
                className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="svc-unit" className="text-xs font-bold text-muted-foreground mb-1 block">
                {t('hubDurationUnit') || 'Unidade'}
              </label>
              <select
                id="svc-unit"
                value={form.durationUnit}
                onChange={(e) => setForm({ ...form, durationUnit: e.target.value })}
                className="w-full bg-surface border border-border rounded-sm p-2.5 text-sm font-semibold text-foreground focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/50"
              >
                {DURATION_UNITS.map((u) => (
                  <option key={u} value={u}>{t(u) || u}</option>
                ))}
              </select>
            </div>
          </div>

          <fieldset>
            <legend className="text-xs font-bold text-muted-foreground mb-1.5">
              {t('hubAvailableDays') || 'Dias disponíveis'}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = form.availableDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setForm({
                        ...form,
                        availableDays: on
                          ? form.availableDays.filter((x) => x !== d)
                          : [...form.availableDays, d],
                      })
                    }
                    className={
                      on
                        ? 'px-2.5 py-1 rounded-sm border border-accent/20 bg-accent/10 text-accent text-xs font-semibold'
                        : 'px-2.5 py-1 rounded-sm border border-border bg-surface text-muted-foreground text-xs font-semibold hover:text-foreground'
                    }
                  >
                    {t(`weekday_${d}`) || d}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2 pt-1">
            <HubButton type="submit" variant="primary" disabled={save.isPending} className="flex-1">
              {t('save') || 'Guardar'}
            </HubButton>
            <HubButton onClick={onClose} className="flex-1">
              {t('cancel') || 'Cancelar'}
            </HubButton>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ServicesSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ServiceDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<ServiceRow[]>({
    queryKey: ['business-services', business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('services')
        .select('id, title, description, price, currency, duration, status')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ServiceRow[];
    },
    enabled: !!business.id,
    staleTime: QUERY_TIMING.stableStaleTime,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('services').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['business-services', business.id] });
      queryClient.invalidateQueries({ queryKey: hubQueryKeys.overview(user?.id ?? '') });
      setConfirmDelete(null);
      addToast(t('hubServiceDeleted') || 'Serviço eliminado.', 'success');
    },
    onError: () => addToast(t('hubServiceDeleteError') || 'Não foi possível eliminar.', 'error'),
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
        title={t('hubNavServices') || 'Serviços'}
        description={t('hubServicesDesc') || 'O catálogo que aparece na sua página pública.'}
        right={
          <HubButton variant="primary" onClick={() => setEditing(emptyDraft)}>
            <Plus size={13} />
            {t('hubCreateService') || 'Criar serviço'}
          </HubButton>
        }
      />

      <HubCard>
        {isLoading ? (
          <RowSkeletons count={3} />
        ) : (data?.length ?? 0) === 0 ? (
          <div className="p-3">
            <EmptyState
              icon={<Package size={16} />}
              title={t('hubNoServices') || 'Ainda não criou serviços.'}
              action={
                <HubButton variant="primary" onClick={() => setEditing(emptyDraft)}>
                  {t('hubCreateService') || 'Criar serviço'}
                </HubButton>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data!.map((s) => (
              <li key={s.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {s.title || '—'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="tabular-nums">
                        {s.price ?? '—'} {s.currency || ''}
                      </span>
                      {s.duration && (
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} /> {s.duration}
                        </span>
                      )}
                    </p>
                    {s.description && (
                      <p className="text-xs font-semibold text-muted-foreground mt-1 line-clamp-2 break-words">
                        {s.description}
                      </p>
                    )}
                  </div>
                  <StatusBadge
                    tone={s.status === 'active' ? 'accent' : 'neutral'}
                    label={s.status === 'active' ? t('hubActive') || 'Ativo' : s.status}
                  />
                </div>

                <div className="flex flex-wrap gap-2 mt-2">
                  <HubButton
                    onClick={() =>
                      setEditing({
                        id: s.id,
                        title: s.title ?? '',
                        description: s.description ?? '',
                        price: s.price != null ? String(s.price) : '',
                        currency: s.currency ?? 'Euro',
                        durationValue: (s.duration ?? '').split(' ')[0] || '45',
                        durationUnit: (s.duration ?? '').split(' ')[1] || 'minutes',
                        availableDays: [],
                      })
                    }
                  >
                    <Edit3 size={13} />
                    {t('edit') || 'Editar'}
                  </HubButton>
                  {confirmDelete === s.id ? (
                    <>
                      <HubButton
                        variant="primary"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(s.id)}
                      >
                        {t('hubConfirmDelete') || 'Confirmar'}
                      </HubButton>
                      <HubButton onClick={() => setConfirmDelete(null)}>
                        {t('cancel') || 'Cancelar'}
                      </HubButton>
                    </>
                  ) : (
                    <HubButton onClick={() => setConfirmDelete(s.id)}>
                      <Trash2 size={13} />
                      {t('delete') || 'Eliminar'}
                    </HubButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </HubCard>

      {editing && (
        <ServiceForm draft={editing} businessId={business.id} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

export default ServicesSection;
