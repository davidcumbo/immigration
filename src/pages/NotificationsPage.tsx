import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bell, CalendarCheck, CalendarClock, CalendarX, CheckCircle, Clock, FileText, Heart, MessageCircle, MessagesSquare, RotateCw, Sparkles, Trash2, UserPlus, UsersRound } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { Skeleton } from '../components/ui/Skeleton';
import '../components/ui/listRows.css';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog } from '../components/ui/PageFilters';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { mediaSrc } from '../lib/platform';
import { queryKeys } from '../lib/queryKeys';
import { useReconnectEffect } from '../lib/networkStatus';
import { formatNotificationTime } from '../lib/notificationTime';
import { subscribeNotificationArrivals } from '../lib/notificationBroadcast';
import { patchSessionPulse, useSessionPulse } from '../lib/sessionPulse';
import {
  NOTIFICATIONS_PAGE_SIZE,
  NOTIFICATION_COLUMNS_ACTIVITY,
  NOTIFICATION_COLUMNS_BASE,
  appendNotificationPage,
  isActivityNotificationType,
  mergeNotificationHead,
  nextNotificationCursor,
  olderThanFilter,
  unreadIdsInPage,
  type NotificationItem,
} from '../lib/notificationsList';
import { CompactAdCard } from '../components/ads/CompactAdCard';
import { useNotificationAds } from '../lib/notificationAds';
import { fetchAccompanyStatus, followUser } from '../lib/recommendations/accompany';
import { sensitiveQueryOptions } from '../lib/queryOptions';

type Notification = NotificationItem;
/** Featured = unread social/discovery; then Yesterday / Last 7 days / Earlier. */
type Period = 'featured' | 'yesterday' | 'recent' | 'older';
type FilterValue = 'all' | 'unread';

/** Older notifications start loading this far before the reader reaches the end of the list. */
const LOAD_MORE_MARGIN = '0px 0px 400px 0px';

const copy = {
  en: { filter: 'Filter', all: 'All', unread: 'Unread', featured: 'Featured', yesterday: 'Yesterday', recent: 'Last 7 days', older: 'Earlier', clear: 'Clear notifications', emptyFiltered: 'No unread notifications', back: 'Go back', remove: 'Delete notification', loadOlderFailed: 'Older notifications could not be loaded.', retry: 'Try again', expand: 'Expand', collapse: 'Collapse', joinGroup: 'Open' },
  pt: { filter: 'Filtro', all: 'Todas', unread: 'Não lidas', featured: 'Em destaque', yesterday: 'Ontem', recent: 'Últimos 7 dias', older: 'Anteriores', clear: 'Limpar notificações', emptyFiltered: 'Sem notificações não lidas', back: 'Voltar', remove: 'Eliminar notificação', loadOlderFailed: 'Não foi possível carregar notificações anteriores.', retry: 'Tentar novamente', expand: 'Expandir', collapse: 'Recolher', joinGroup: 'Abrir' },
  fr: { filter: 'Filtrer', all: 'Toutes', unread: 'Non lues', featured: 'À la une', yesterday: 'Hier', recent: '7 derniers jours', older: 'Précédentes', clear: 'Effacer les notifications', emptyFiltered: 'Aucune notification non lue', back: 'Retour', remove: 'Supprimer la notification', loadOlderFailed: 'Impossible de charger les notifications précédentes.', retry: 'Réessayer', expand: 'Développer', collapse: 'Réduire', joinGroup: 'Ouvrir' },
  es: { filter: 'Filtro', all: 'Todas', unread: 'No leídas', featured: 'Destacadas', yesterday: 'Ayer', recent: 'Últimos 7 días', older: 'Anteriores', clear: 'Borrar notificaciones', emptyFiltered: 'No hay notificaciones sin leer', back: 'Volver', remove: 'Eliminar notificación', loadOlderFailed: 'No se pudieron cargar las notificaciones anteriores.', retry: 'Reintentar', expand: 'Expandir', collapse: 'Contraer', joinGroup: 'Abrir' },
} as const;

function dayOffset(createdAt: string): number {
  const now = new Date();
  const date = new Date(createdAt);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const notificationDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.floor((today - notificationDay) / 86_400_000);
}

function getPeriod(item: Notification): Period {
  if (!item.is_read && isActivityNotificationType(item.type)) return 'featured';
  const difference = dayOffset(item.created_at);
  if (difference === 1) return 'yesterday';
  if (difference < 7) return 'recent';
  return 'older';
}

export function NotificationsPage() {
  const [filter, setFilter] = useState<FilterValue>('all');
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const queryClient = useQueryClient();
  const { unreadNotifications } = useSessionPulse();
  const cachedNotifications = userId
    ? queryClient.getQueryData<Notification[]>(queryKeys.notifications.list(userId))
    : undefined;
  const [notifications, setNotifications] = useState<Notification[]>(() => cachedNotifications || []);
  const [loading, setLoading] = useState(() => !cachedNotifications);
  // Whether older notifications may exist beyond the ones listed. A list kept from earlier in
  // this session is assumed to go on if it filled a page; the next scroll finds out.
  const [hasMore, setHasMore] = useState(() => (cachedNotifications?.length ?? 0) >= NOTIFICATIONS_PAGE_SIZE);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const loaderRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const labels = copy[language] ?? copy.pt;

  // The latest list for the async readers below, which outlive the render that started them.
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadingOlderRef = useRef(false);

  /** One page of this account's notifications, newest first, strictly older than `after`. */
  const readPage = async (after: ReturnType<typeof nextNotificationCursor>) => {
    const run = async (columns: string) => {
      let query = supabase
        .from('notifications')
        .select(columns)
        .eq('user_id', userId!);
      if (after) query = query.or(olderThanFilter(after));
      return query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(NOTIFICATIONS_PAGE_SIZE);
    };
    // Prefer activity columns; fall back when 20261206070000 is not live yet.
    let { data, error } = await run(NOTIFICATION_COLUMNS_ACTIVITY);
    if (error && /actor_avatar|preview_media|actor_id|column/i.test(error.message || '')) {
      ({ data, error } = await run(NOTIFICATION_COLUMNS_BASE));
    }
    if (error) throw error;
    return (data ?? []) as unknown as Notification[];
  };

  /** Mark only the unread rows in a loaded page — never every unread for the account. */
  const markPageRead = async (page: readonly Notification[]) => {
    const ids = unreadIdsInPage(page);
    if (!userId || ids.length === 0) return;
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .in('id', ids);
    if (error) throw error;
  };

  /**
   * The newest page: on opening, when the pulse says something arrived, and back online. It
   * becomes the top of the list; what is listed below it stays (lib/notificationsList.ts).
   */
  const fetchHead = async () => {
    if (!userId) return;
    try {
      const head = await readPage(null);
      const merged = mergeNotificationHead(notificationsRef.current, head);
      setNotifications(merged.map((item) => (
        head.some((row) => row.id === item.id && !row.is_read)
          ? { ...item, is_read: true }
          : item
      )));
      // A full head with nothing kept below it may go on; a short one is everything there is.
      setHasMore(head.length >= NOTIFICATIONS_PAGE_SIZE && (merged.length === head.length || hasMoreRef.current));
      await markPageRead(head);
      // The reader opened the tray: clear the bell without waiting for the next pulse.
      patchSessionPulse({ unreadNotifications: false });
    } catch (error) { console.error('Error fetching notifications:', error); }
    finally { setLoading(false); }
  };

  /** The next older page, as the reader nears the end of the list. */
  const fetchOlder = async () => {
    const cursor = nextNotificationCursor(notificationsRef.current);
    if (!userId || !cursor || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await readPage(cursor);
      setNotifications(current => appendNotificationPage(current, page).map((item) => (
        page.some((row) => row.id === item.id && !row.is_read)
          ? { ...item, is_read: true }
          : item
      )));
      setHasMore(page.length >= NOTIFICATIONS_PAGE_SIZE);
      setOlderFailed(false);
      await markPageRead(page);
    } catch (error) {
      // Stops the automatic loading — the observer below would otherwise ask again at once,
      // and again — and offers a retry instead.
      console.error('Error fetching older notifications:', error);
      setOlderFailed(true);
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };
  const fetchOlderRef = useRef(fetchOlder);
  fetchOlderRef.current = fetchOlder;

  // This page does not open a channel. The shell listens on
  // user:<id>:notifications and the event is only the row id. Opening, a
  // reconnect, and that announcement all read the newest page from the table.
  // The pulse still covers an arrival this socket missed.
  const loadedForRef = useRef<string | null>(null);
  const fetchHeadRef = useRef(fetchHead);
  fetchHeadRef.current = fetchHead;
  useEffect(() => {
    if (!userId) return;
    if (loadedForRef.current !== userId) {
      loadedForRef.current = userId;
      if (queryClient.getQueryData(queryKeys.notifications.list(userId))) setLoading(false);
      void fetchHead();
      return;
    }
    if (unreadNotifications) void fetchHead();
  }, [queryClient, userId, unreadNotifications]);

  // The shell's private topic said a row was inserted. Read it from the table.
  useEffect(() => {
    if (!userId) return;
    return subscribeNotificationArrivals(() => { void fetchHeadRef.current(); });
  }, [userId]);

  // Private viewer snapshot: memory-only, never on the persistence allowlist.
  useEffect(() => {
    if (!userId) return;
    queryClient.setQueryData(queryKeys.notifications.list(userId), notifications);
  }, [notifications, queryClient, userId]);

  // Whatever arrived while this device was offline: the newest page again, rather than
  // waiting for the next pulse to point at it.
  useReconnectEffect(() => { void fetchHead(); });

  // Older pages, well before the reader reaches the end. Re-created after every page, and
  // `observe()` reports the current state at once, so a short page that leaves the end of
  // the list in range asks again by itself. Not in the "unread" view: opening this page marks
  // everything read, so older pages hold nothing that view would show.
  useEffect(() => {
    const node = loaderRef.current;
    if (!node || loading || !hasMore || olderFailed || filter !== 'all' || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) void fetchOlderRef.current(); },
      { rootMargin: LOAD_MORE_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [filter, hasMore, loading, olderFailed, notifications.length]);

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
      setHasMore(false);
    } catch (error) { console.error('Error clearing notifications:', error); }
  };

  const grouped = useMemo(() => {
    const visible = filter === 'unread' ? notifications.filter(item => !item.is_read) : notifications;
    return visible.reduce<Record<Period, Notification[]>>(
      (groups, item) => {
        groups[getPeriod(item)].push(item);
        return groups;
      },
      { featured: [], yesterday: [], recent: [], older: [] },
    );
  }, [filter, notifications]);
  const visibleCount = Object.values(grouped).flat().length;
  const locale = { en: 'en-US', pt: 'pt-PT', fr: 'fr-FR', es: 'es-ES', sw: 'sw' }[language];
  const notificationAd = useNotificationAds({
    enabled: Boolean(userId) && !loading && visibleCount > 0,
    itemCount: visibleCount,
  });

  return (
    <main className="ui-page min-h-screen bg-background pb-24 md:pb-12">
      {/* On a computer the platform's column with its 16px gutter (index.css `.platform-column`): the bar, the
          subtitle and the lists then share the very edges of every other page. pl/pr, not px: the phones' gutter
          rule (index.css) reads any "px-" in a centred container's classes, and the phone must stay as it was. */}
      <div className="mx-auto w-full max-w-2xl md:pl-4 md:pr-4">
        <PageHeader
          backTo="/"
          title={t('notifications')}
          className="mx-4 sm:mx-6"
          suppressMobileRightContainer
          right={<FilterDialog title={labels.filter} triggerLabel={labels.filter} triggerClassName="ml-auto">
            {/* The chosen option is its blue frame and the check; its words stay the ink. Each option is a
                disc on the dialog's glass, where blue words fell under 3:1 in Escuro and Preto e branco. */}
            {(['all', 'unread'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={cn('flex items-center justify-between rounded-sm border border-border bg-background px-4 py-3 text-left text-sm font-semibold transition-colors hover:border-accent/50', filter === value && 'border-accent')}>{labels[value]}{filter === value && <CheckCircle size={17} aria-hidden="true" />}</button>)}
            {notifications.length > 0 && <button type="button" onClick={clearAll} className="flex items-center gap-2 rounded-sm border border-border bg-background px-4 py-3 text-left text-sm font-semibold text-muted-foreground transition-colors hover:border-accent/50 hover:text-foreground"><Trash2 size={17} />{labels.clear}</button>}
          </FilterDialog>}
        />
        {/* Same horizontal inset as the bar above — it's page content, not header chrome. */}
        <p className="mx-4 sm:mx-6 md:mx-0 text-sm font-semibold text-muted-foreground mb-6">{t('notificationsSubtitle')}</p>

        {loading ? <NotificationsSkeleton /> : visibleCount === 0 ? <div className="px-6 py-24 text-center">
          <div className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-surface-2 text-muted-foreground"><Bell size={30} /></div>
          <h2 className="mb-2 text-lg font-bold text-foreground">{filter === 'unread' ? labels.emptyFiltered : (t('noNotifications') || 'Sem notificações')}</h2>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">{t('noNotificationsDesc')}</p>
        </div> : <div className="px-1 sm:px-4 md:px-0">
          {/* Sponsored IMAGE card from the delivery engine (placement NOTIFICATIONS). */}
          {notificationAd && (
            <div className="pt-5">
              <CompactAdCard choice={notificationAd} viewerId={userId ?? null} />
            </div>
          )}
          {/* Each period one list, like the platform's other lists (the owner, 2026-10-24). */}
          {(['featured', 'yesterday', 'recent', 'older'] as Period[]).map(period => grouped[period].length > 0 && <section key={period} className="pt-5" aria-labelledby={`notifications-${period}`}>
            <h2 id={`notifications-${period}`} className="ui-list-heading">{labels[period]}</h2>
            <div className="ui-card divide-y divide-border"><AnimatePresence initial={false} mode="popLayout">
              {grouped[period].map(item => (
                <NotificationRow
                  key={item.id}
                  notification={item}
                  locale={locale}
                  removeLabel={labels.remove}
                  expandLabel={labels.expand}
                  collapseLabel={labels.collapse}
                  joinGroupLabel={labels.joinGroup}
                  onOpen={() => item.link_path && navigate(item.link_path)}
                  onDelete={() => void deleteNotification(item.id)}
                />
              ))}
            </AnimatePresence></div>
          </section>)}
          {/* The end of the list: older pages load from here. While one is on its way, a row
              in the row's own shape stands where the first of them will be. */}
          <div ref={loaderRef} className="pb-6">
            {loadingOlder && <div className="divide-y divide-border/70" aria-hidden="true"><NotificationRowSkeleton /></div>}
            {olderFailed && !loadingOlder && <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="flex items-center gap-2 text-sm font-semibold text-error"><AlertCircle size={16} className="shrink-0" />{labels.loadOlderFailed}</p>
              <button type="button" onClick={() => { setOlderFailed(false); void fetchOlderRef.current(); }} className="ui-pill ui-pill--keep-label"><RotateCw size={14} className="shrink-0" />{labels.retry}</button>
            </div>}
          </div>
        </div>}
      </div>
    </main>
  );
}

/** One row while it loads: the round icon, two lines of text and the time, in the row's own box. */
function NotificationRowSkeleton() {
  return <div className="flex min-h-24 gap-3 py-4 sm:gap-4">
    <Skeleton className="size-12 shrink-0 rounded-full sm:size-14" />
    <div className="min-w-0 flex-1 space-y-2 self-center">
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="h-3.5 w-12" />
    </div>
  </div>;
}

/** The list before its first page: a section heading and rows, where the loaded ones will be. */
function NotificationsSkeleton() {
  return <div className="px-4 sm:px-6 md:px-0" aria-busy="true">
    <section className="pt-7" aria-hidden="true">
      <div className="mb-2 flex h-7 items-center"><Skeleton className="h-5 w-24" /></div>
      <div className="divide-y divide-border/70">
        {Array.from({ length: 6 }, (_, index) => <NotificationRowSkeleton key={index} />)}
      </div>
    </section>
  </div>;
}

function companionIdFromPath(linkPath: string | null | undefined): string | null {
  if (!linkPath) return null;
  const match = /^\/profile\/([0-9a-f-]{36})$/i.exec(linkPath);
  return match?.[1] ?? null;
}

function NotificationRow({ notification, locale, removeLabel, expandLabel, collapseLabel, joinGroupLabel, onOpen, onDelete }: {
  notification: Notification;
  locale: string;
  removeLabel: string;
  expandLabel: string;
  collapseLabel: string;
  joinGroupLabel: string;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const viewerId = session?.user?.id;
  const type = typeof notification.type === 'string' ? notification.type : '';
  const profileTargetId =
    type === 'new_companion' || type === 'people_suggestion'
      ? (notification.actor_id || companionIdFromPath(notification.link_path))
      : null;
  const accompanyKey = queryKeys.accompany.status(viewerId, profileTargetId ?? '');
  const accompanyQuery = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: accompanyKey,
    queryFn: () => fetchAccompanyStatus(profileTargetId as string),
    enabled: Boolean(viewerId && profileTargetId),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const [accompanyBusy, setAccompanyBusy] = useState(false);
  const showAccompany =
    Boolean(profileTargetId)
    && accompanyQuery.isSuccess
    && !accompanyQuery.data?.following;
  const showOpenGroup = type === 'community_suggestion' && Boolean(notification.link_path);
  const isLike = type === 'post_like' || type === 'short_like' || type === 'dating_solo_match';
  const preview = notification.preview_media ? mediaSrc(notification.preview_media) : null;
  const Icon = type.includes('panfilo') ? Sparkles
    : type.includes('document') ? FileText
    : type.includes('reminder') ? Clock
    : type.includes('rejected') ? AlertCircle
    : type.includes('cancelled') || type.includes('expired') ? CalendarX
    : type === 'scheduling_setup' ? CalendarClock
    : type.includes('confirmed') || type.includes('approved') ? CheckCircle
    : type.includes('booking') || type.includes('appointment') ? CalendarCheck
    : isLike ? Heart
    : type === 'post_comment' || type.includes('comment') ? MessageCircle
    : type === 'group_topic_created' || type.includes('topic') ? MessagesSquare
    : type === 'people_suggestion' ? UserPlus
    : type === 'community_suggestion' ? UsersRound
    : type.includes('companion') ? UserPlus
    : Bell;
  const time = formatNotificationTime(notification.created_at, locale);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const hasFace = Boolean(notification.actor_avatar);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    // Measure while clamped: if the full text is taller than four lines, offer Expandir.
    if (expanded) return;
    setOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [notification.title, notification.content, expanded]);

  const accompany = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!profileTargetId || accompanyBusy) return;
    setAccompanyBusy(true);
    queryClient.setQueryData(accompanyKey, { following: true });
    try {
      await followUser(profileTargetId);
      queryClient.invalidateQueries({ queryKey: accompanyKey });
      queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
    } catch (error) {
      queryClient.setQueryData(accompanyKey, { following: false });
      console.error('Acompanhar failed:', error);
    } finally {
      setAccompanyBusy(false);
    }
  };

  return <motion.article layout exit={{ opacity: 0, x: 20 }} className={cn('group relative flex min-h-24 gap-3 px-4 py-4 sm:gap-4', notification.link_path && 'cursor-pointer')} onClick={onOpen}>
    {/* Face (or type icon) on the left; delete under it (the owner, 2026-10-24). */}
    <div className="flex shrink-0 flex-col items-center gap-1">
      <div className="relative size-12 shrink-0 sm:size-14">
        {hasFace ? (
          <Avatar
            src={notification.actor_avatar}
            userId={notification.actor_id}
            alt=""
            className="size-12 rounded-full sm:size-14"
            storyRing="none"
          />
        ) : (
          <div className="grid size-full place-items-center rounded-full bg-surface-2 text-foreground">
            <Icon size={24} strokeWidth={1.8} />
          </div>
        )}
        {isLike && hasFace && (
          <span className="absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full border-2 border-background bg-surface-2 text-foreground">
            <Heart size={11} className="fill-current" aria-hidden="true" />
          </span>
        )}
        {!notification.is_read && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-background bg-accent" />}
      </div>
      <button type="button" aria-label={removeLabel} onClick={event => { event.stopPropagation(); onDelete(); }} className="grid size-9 place-items-center rounded-full text-muted-foreground opacity-70 transition-all hover:bg-surface-2 hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"><Trash2 size={17} /></button>
    </div>
    <div className="min-w-0 flex-1 self-center">
      <p
        ref={textRef}
        className={cn(
          'mb-1 fs-15 leading-snug text-foreground sm:text-base',
          !expanded && 'line-clamp-4',
        )}
      >
        {notification.title && <strong className="font-bold">{notification.title}. </strong>}
        <span className="text-muted-foreground">{notification.content || ''}</span>
      </p>
      {(overflows || expanded) && (
        <button
          type="button"
          className="mb-1 text-sm font-bold text-accent hover:underline"
          onClick={event => {
            event.stopPropagation();
            setExpanded((open) => !open);
          }}
        >
          {expanded ? collapseLabel : expandLabel}
        </button>
      )}
      {time && <time className="block text-sm font-medium text-muted-foreground" dateTime={notification.created_at}>{time}</time>}
    </div>
    {(showAccompany || showOpenGroup || preview) && (
      <div className="flex shrink-0 flex-col items-end justify-center gap-2 self-center">
        {preview && (
          <img
            src={preview}
            alt=""
            className="size-12 rounded-md object-cover sm:size-14"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        )}
        {showAccompany && (
          <button
            type="button"
            onClick={accompany}
            disabled={accompanyBusy}
            className="ui-pill ui-pill--primary"
          >
            {type === 'new_companion'
              ? (t('accompanyBack') || 'Acompanhar de volta')
              : (t('accompany') || 'Acompanhar')}
          </button>
        )}
        {showOpenGroup && !showAccompany && (
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onOpen(); }}
            className="ui-pill ui-pill--primary"
          >
            {joinGroupLabel}
          </button>
        )}
      </div>
    )}
  </motion.article>;
}
