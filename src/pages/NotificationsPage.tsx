import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Bell, CalendarCheck, CheckCircle, ChevronRight, Clock, FileText, Filter, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { CardSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';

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
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterValue>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const navigate = useNavigate();
  const labels = copy[language] ?? copy.pt;

  useEffect(() => {
    const close = (event: MouseEvent) => { if (!filterRef.current?.contains(event.target as Node)) setFilterOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    void fetchNotifications();
    if (!userId) return;
    const subscription = supabase.channel(`notifications_page_${userId}`).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}`,
    }, () => void fetchNotifications()).subscribe();
    return () => { void subscription.unsubscribe(); };
  }, [userId]);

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
      setNotifications([]); setFilterOpen(false);
    } catch (error) { console.error('Error clearing notifications:', error); }
  };

  const grouped = useMemo(() => {
    const visible = filter === 'unread' ? notifications.filter(item => !item.is_read) : notifications;
    return visible.reduce<Record<Period, Notification[]>>((groups, item) => { groups[getPeriod(item.created_at)].push(item); return groups; }, { today: [], recent: [], older: [] });
  }, [filter, notifications]);
  const visibleCount = Object.values(grouped).flat().length;
  const locale = { en: 'en-US', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES' }[language];

  if (loading) return <div className="min-h-screen bg-background pt-20 pb-32"><div className="mx-auto max-w-2xl space-y-3 px-4"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div></div>;

  return (
    <main className="min-h-screen bg-background pb-24 md:pb-12">
      <div className="mx-auto w-full max-w-3xl">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-md sm:px-6 md:static md:mt-6 md:rounded-t-sm">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => navigate(-1)} aria-label={labels.back} className="-ml-2 grid size-10 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-surface-2"><ArrowLeft size={24} /></button>
            <h1 className="m-0 truncate text-xl font-bold leading-none text-foreground sm:text-2xl">{t('notifications')}</h1>
          </div>
          <div ref={filterRef} className="relative">
            <button type="button" onClick={() => setFilterOpen(open => !open)} aria-expanded={filterOpen} className="flex items-center gap-2 rounded-full px-3 py-2 font-semibold text-accent transition-colors hover:bg-accent/10"><Filter size={17} /><span>{labels.filter}</span></button>
            {filterOpen && <div className="absolute right-0 top-12 w-52 overflow-hidden rounded-sm border border-border bg-surface p-1 shadow-xl">
              {(['all', 'unread'] as const).map(value => <button key={value} type="button" onClick={() => { setFilter(value); setFilterOpen(false); }} className={cn('flex w-full items-center justify-between rounded-sm px-3 py-2.5 text-left text-sm font-semibold transition-colors hover:bg-surface-2', filter === value && 'text-accent')}>{labels[value]}{filter === value && <CheckCircle size={16} />}</button>)}
              {notifications.length > 0 && <><div className="my-1 border-t border-border" /><button type="button" onClick={clearAll} className="flex w-full items-center gap-2 rounded-sm px-3 py-2.5 text-left text-sm font-semibold text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"><Trash2 size={16} />{labels.clear}</button></>}
            </div>}
          </div>
        </header>

        {visibleCount === 0 ? <div className="px-6 py-24 text-center">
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
  const Icon = type.includes('document') ? FileText : type.includes('reminder') ? Clock : type.includes('rejected') ? AlertCircle : type.includes('confirmed') || type.includes('approved') ? CheckCircle : type.includes('booking') || type.includes('appointment') ? CalendarCheck : Bell;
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
