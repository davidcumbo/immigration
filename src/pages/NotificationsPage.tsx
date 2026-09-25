import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Bell, CalendarCheck, CheckCircle, ChevronRight, Clock, FileText, Trash2, UserPlus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog } from '../components/ui/PageFilters';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { queryKeys } from '../lib/queryKeys';
import { useReconnectEffect } from '../lib/networkStatus';

type Notification = { id: string; title: string | null; content: string | null; message?: string | null; type: string; created_at: string; is_read: boolean; link_path: string | null };
type Period = 'today' | 'recent' | 'older';
type FilterValue = 'all' | 'unread';

const copy = {
  en: { filter: 'Filter', all: 'All', unread: 'Unread', today: 'Today', recent: 'Last 7 days', older: 'Earlier', clear: 'Clear notifications', emptyFiltered: 'No unread notifications', back: 'Go back', remove: 'Delete notification' },
  pt: { filter: 'Filtro', all: 'Todas', unread: 'Não lidas', today: 'Hoje', recent: 'Últimos 7 dias', older: 'Anteriores', clear: 'Limpar notificações', emptyFiltered: 'Sem notificações não lidas', back: 'Voltar', remove: 'Eliminar notificação' },
  fr: { filter: 'Filtrer', all: 'Toutes', unread: 'Non lues', today: 'Aujourd’hui', recent: '7 derniers jours', older: 'Précédentes', clear: 'Effacer les notifications', emptyFiltered: 'Aucune notification non lue', back: 'Retour', remove: 'Supprimer la notification' },
  es: { filter: 'Filtro', all: 'Todas', unread: 'No leídas', today: 'Hoy', recent: 'Últimos 7 días', older: 'Anteriores', clear: 'Borrar notificaciones', emptyFiltered: 'No hay notificaciones sin leer', back: 'Volver', remove: 'Eliminar notificación' },
} as const;

function getPeriod(createdAt: string): Period {
  const now = new Date();
  const date = new Date(createdAt);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const notificationDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const difference = Math.floor((today - notificationDay) / 86_400_000);
  return difference <= 0 ? 'today' : difference < 7 ? 'recent' : 'older';
}

export function NotificationsPage() {
  const [filter, setFilter] = useState<FilterValue>('all');
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const queryClient = useQueryClient();
  const cachedNotifications = userId
    ? queryClient.getQueryData<Notification[]>(queryKeys.notifications.list(userId))
    : undefined;
  const [notifications, setNotifications] = useState<Notification[]>(() => cachedNotifications || []);
  const [loading, setLoading] = useState(() => !cachedNotifications);
  const navigate = useNavigate();
  const labels = copy[language] ?? copy.pt;

  useEffect(() => {
    if (queryClient.getQueryData(queryKeys.notifications.list(userId))) {
      setLoading(false);
    } else {
      void fetchNotifications();
    }
    if (!userId) return;
    const subscription = supabase.channel(`notifications_page_${userId}`).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}`,
    }, (payload) => {
      // Was `() => void fetchNotifications()` — a full re-select of every
      // notification this user has ever had, on every single new arrival. A
      // burst of a few notifications used to cost a few full-table refetches;
      // this inserts the one row Postgres already handed us in the payload.
      const incoming = payload.new as Notification;
      setNotifications((previous) =>
        previous.some((item) => item.id === incoming.id)
          ? previous
          // Marked read immediately: this mirrors fetchNotifications' own
          // "seen while the page is open" behaviour below, just scoped to the
          // one row that arrived instead of an UPDATE across every unread row.
          : [{ ...incoming, is_read: true }, ...previous]
      );
      void supabase.from('notifications').update({ is_read: true }).eq('id', incoming.id);
    }).subscribe();
    // removeChannel deregisters the channel as well as closing it.
    return () => { void supabase.removeChannel(subscription); };
  }, [queryClient, userId]);

  // Private viewer snapshot: memory-only, never on the persistence allowlist.
  useEffect(() => {
    if (!userId) return;
    queryClient.setQueryData(queryKeys.notifications.list(userId), notifications);
  }, [notifications, queryClient, userId]);

  // The Realtime channel above auto-reconnects its own socket after a drop,
  // but an INSERT that happened during the gap is simply missed — the
  // channel resubscribing does not replay it. Re-running the same fetch this
  // effect already does once on mount is what catches up on anything missed
  // while this device was offline.
  useReconnectEffect(() => { void fetchNotifications(); });

  const fetchNotifications = async () => {
    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (!currentSession) return;
      const { data, error } = await supabase.from('notifications').select('*').eq('user_id', currentSession.user.id).order('created_at', { ascending: false });
      if (error) throw error;
      setNotifications((data || []) as Notification[]);
      if (data?.some(item => !item.is_read)) {
        await supabase.from('notifications').update({ is_read: true }).eq('user_id', currentSession.user.id).eq('is_read', false);
      }
    } catch (error) { console.error('Error fetching notifications:', error); }
    finally { setLoading(false); }
  };

  const deleteNotification = async (id: string) => {
    try {
      const { error } = await supabase.from('notifications').delete().eq('id', id);
      if (error) throw error;
      setNotifications(previous => previous.filter(item => item.id !== id));
    } catch (error) { console.error('Error deleting notification:', error); }
  };

  const clearAll = async () => {
    if (!confirm(t('confirmClearAllNotifications') || 'Limpar todas as notificações?') || !userId) return;
    try {
      const { error } = await supabase.from('notifications').delete().eq('user_id', userId);
      if (error) throw error;
      setNotifications([]);
    } catch (error) { console.error('Error clearing notifications:', error); }
  };

  const grouped = useMemo(() => {
    const visible = filter === 'unread' ? notifications.filter(item => !item.is_read) : notifications;
    return visible.reduce<Record<Period, Notification[]>>((groups, item) => { groups[getPeriod(item.created_at)].push(item); return groups; }, { today: [], recent: [], older: [] });
  }, [filter, notifications]);
  const visibleCount = Object.values(grouped).flat().length;
  const locale = { en: 'en-US', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES' }[language];

  return (
    <main className="ui-page min-h-screen bg-background pb-24 md:pb-12">
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader
          onBack={() => navigate(-1)}
          icon={<Bell className="shrink-0 text-accent" size={28} />}
          title={t('notifications')}
          className="mx-4 sm:mx-6"
          suppressMobileRightContainer
          right={<FilterDialog title={labels.filter} triggerLabel={labels.filter} triggerClassName="ml-auto">
            {(['all', 'unread'] as const).map(value => <button key={value} type="button" onClick={() => setFilter(value)} className={cn('flex items-center justify-between rounded-sm border border-border bg-background px-4 py-3 text-left text-sm font-semibold transition-colors hover:border-accent/50', filter === value && 'border-accent text-accent')}>{labels[value]}{filter === value && <CheckCircle size={17} />}</button>)}
            {notifications.length > 0 && <button type="button" onClick={clearAll} className="flex items-center gap-2 rounded-sm border border-border bg-background px-4 py-3 text-left text-sm font-semibold text-muted-foreground transition-colors hover:border-accent/50 hover:text-foreground"><Trash2 size={17} />{labels.clear}</button>}
          </FilterDialog>}
        />
        {/* Same horizontal inset as the bar above — it's page content, not header chrome. */}
        <p className="mx-4 sm:mx-6 text-sm font-semibold text-muted-foreground mb-6">{t('notificationsSubtitle')}</p>

        {loading ? <div className="space-y-3 px-4 pt-7 sm:px-6" aria-busy="true"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div> : visibleCount === 0 ? <div className="px-6 py-24 text-center">
          <div className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-surface-2 text-muted-foreground"><Bell size={30} /></div>
          <h2 className="mb-2 text-lg font-bold text-foreground">{filter === 'unread' ? labels.emptyFiltered : (t('noNotifications') || 'Sem notificações')}</h2>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">{t('noNotificationsDesc')}</p>
        </div> : <div className="px-4 sm:px-6">
          {(['today', 'recent', 'older'] as Period[]).map(period => grouped[period].length > 0 && <section key={period} className="pt-7" aria-labelledby={`notifications-${period}`}>
            <h2 id={`notifications-${period}`} className="mb-2 text-lg font-bold text-foreground">{labels[period]}</h2>
            <div className="divide-y divide-border/70"><AnimatePresence initial={false} mode="popLayout">
              {grouped[period].map(item => <NotificationRow key={item.id} notification={item} locale={locale} removeLabel={labels.remove} onOpen={() => item.link_path && navigate(item.link_path)} onDelete={() => void deleteNotification(item.id)} />)}
            </AnimatePresence></div>
          </section>)}
        </div>}
      </div>
    </main>
  );
}

function NotificationRow({ notification, locale, removeLabel, onOpen, onDelete }: { notification: Notification; locale: string; removeLabel: string; onOpen: () => void; onDelete: () => void }) {
  const type = typeof notification.type === 'string' ? notification.type : '';
  const Icon = type.includes('document') ? FileText : type.includes('reminder') ? Clock : type.includes('rejected') ? AlertCircle : type.includes('confirmed') || type.includes('approved') ? CheckCircle : type.includes('booking') || type.includes('appointment') ? CalendarCheck : type.includes('companion') ? UserPlus : Bell;
  const createdAt = new Date(notification.created_at);
  const hasValidDate = !Number.isNaN(createdAt.getTime());
  const time = hasValidDate
    ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(createdAt)
    : '';
  return <motion.article layout exit={{ opacity: 0, x: 20 }} className={cn('group relative flex min-h-24 gap-3 py-4 sm:gap-4', notification.link_path && 'cursor-pointer')} onClick={onOpen}>
    <div className={cn('relative grid size-12 shrink-0 place-items-center rounded-full border border-border bg-surface-2 text-foreground sm:size-14', !notification.is_read && 'border-accent/50')}><Icon size={24} strokeWidth={1.8} />{!notification.is_read && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-background bg-accent" />}</div>
    <div className="min-w-0 flex-1 self-center pr-12"><p className="mb-1 text-[15px] leading-snug text-foreground sm:text-base">{notification.title && <strong className="font-bold">{notification.title}. </strong>}<span className="text-muted-foreground">{notification.content || notification.message || ''}</span></p>{hasValidDate && <time className="text-sm font-medium text-muted-foreground" dateTime={notification.created_at}>{time}</time>}</div>
    <div className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center"><button type="button" aria-label={removeLabel} onClick={event => { event.stopPropagation(); onDelete(); }} className="grid size-9 place-items-center rounded-full text-muted-foreground opacity-70 transition-all hover:bg-surface-2 hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100"><Trash2 size={17} /></button>{notification.link_path && <ChevronRight size={18} className="text-muted-foreground sm:hidden" />}</div>
  </motion.article>;
}
