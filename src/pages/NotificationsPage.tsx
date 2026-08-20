import React, { useState, useEffect } from 'react';
import { Bell, Loader2, Trash2, CheckCircle, Clock, AlertCircle, ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { CardSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';

export function NotificationsPage() {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { t } = useLanguage();
  const { session } = useAuth();
  const userId = session?.user?.id;
  const navigate = useNavigate();

  useEffect(() => {
    fetchNotifications();
    if (!userId) return;

    // INSERT only, and scoped to this user. Two reasons, both load-bearing:
    // an unfiltered channel makes every user re-fetch on every other user's
    // notification, and reacting to UPDATE would feed back on itself — the
    // fetch below marks rows read, which is an UPDATE, which would re-trigger
    // the fetch in a loop.
    const subscription = supabase
      .channel(`notifications_page_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, () => {
        fetchNotifications();
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, [userId]);

  const fetchNotifications = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setNotifications(data || []);

      // Mark all as read when opening the page
      if (data && data.some(n => !n.is_read)) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', session.user.id)
          .eq('is_read', false);
      }
    } catch (err) {
      console.error('Error fetching notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  const deleteNotification = async (id: string) => {
    try {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', id);
      if (error) throw error;
      setNotifications(prev => prev.filter(n => n.id !== id));
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const clearAll = async () => {
    if (!confirm(t('confirmClearAllNotifications') || 'Tem certeza que deseja limpar todas as notificações?')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('user_id', session.user.id);
      if (error) throw error;
      setNotifications([]);
    } catch (err) {
      console.error('Error clearing notifications:', err);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'booking_confirmed':
        return <CheckCircle className="text-accent" size={20} />;
      case 'booking_rejected':
        return <AlertCircle className="text-accent" size={20} />;
      case 'appointment_reminder':
        return <Clock className="text-accent" size={20} />;
      case 'booking_request':
        return <Clock className="text-accent" size={20} />;
      case 'journey_documents_reminder':
        return <AlertCircle className="text-accent" size={20} />;
      default:
        return <Bell className="text-accent" size={20} />;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background pt-24 pb-32">
        <div className="max-w-2xl mx-auto px-1 sm:px-4 space-y-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-10">
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        <PageHeader
          onBack={() => navigate(-1)}
          icon={<Bell className="text-accent shrink-0" size={28} />}
          title={t('notifications')}
          subtitle={t('notificationsSubtitle')}
          right={notifications.length > 0 ? (
            <button onClick={clearAll} className="px-5 py-3 bg-accent hover:bg-accent-hover text-black font-bold text-sm rounded-sm transition-all active:scale-95 flex items-center gap-2">
              <Trash2 size={14} /> {t('clearAll')}
            </button>
          ) : undefined}
        />
        {/* Header */}
        <div className="hidden">
          <div className="hidden md:flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(-1)}
                className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 hover:text-foreground"
              >
                <ArrowLeft size={24} />
              </button>
              <Bell className="text-accent shrink-0" size={28} />
              <h1 className="text-base font-semibold text-foreground translate-y-[8px]">
                {t('notifications')}
              </h1>
            </div>
            <p className="text-muted-foreground text-sm font-semibold ml-11">
              {t('notificationsSubtitle') || 'Central de Alertas e Notificações Importantes'}
            </p>
          </div>
          {notifications.length > 0 && (
            <button 
              onClick={clearAll}
              className="px-6 py-4 bg-accent hover:bg-red-700 text-accent-foreground font-semibold text-sm rounded-sm transition-all active:scale-95 flex items-center gap-2"
            >
              <Trash2 size={14} />
              {t('clearAll') || 'Limpar Tudo'}
            </button>
          )}
        </div>

        {/* Content Container (Constrained width for readability) */}
        <div className="max-w-3xl mx-auto py-4">
          {notifications.length === 0 ? (
            <div className="text-center py-20 bg-surface border border-border rounded-sm">
              <div className="w-20 h-20 bg-surface-2 border border-border rounded-sm flex items-center justify-center mx-auto mb-6 opacity-80">
                <Bell size={40} className="text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold text-foreground mb-2">{t('noNotifications') || 'Sem notificações'}</h3>
              <p className="text-muted-foreground text-sm font-semibold opacity-75 max-w-xs mx-auto leading-relaxed">
                {t('noNotificationsDesc') || 'Você não tem notificações no momento.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <AnimatePresence mode="popLayout">
              {notifications.map((notification, index) => (
                <motion.div
                  key={notification.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  transition={{ delay: index * 0.05 }}
                  onClick={() => {
                    if (notification.link_path) navigate(notification.link_path);
                  }}
                  className={cn(
                    "p-6 rounded-sm border transition-all flex gap-4 group",
                    notification.link_path && "cursor-pointer hover:border-accent/50",
                    notification.is_read
                      ? "bg-surface border-border"
                      : "bg-surface border-accent/40 ring-1 ring-accent/10"
                  )}
                >
                  <div className="shrink-0 mt-1">
                    {getIcon(notification.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    {notification.title && (
                      <h4 className="text-sm font-semibold text-accent mb-2">{notification.title}</h4>
                    )}
                    <p className={cn(
                      "text-sm font-semibold leading-relaxed mb-2",
                      notification.is_read ? "text-muted-foreground" : "text-foreground"
                    )}>
                      {notification.content || notification.message}
                    </p>
                    <p className="text-xs text-muted-foreground tracking-[0.2em] font-semibold">
                      {new Date(notification.created_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNotification(notification.id);
                    }}
                    className="p-2 text-muted-foreground hover:text-accent opacity-0 group-hover:opacity-100 transition-all"
                  >
                    <Trash2 size={18} />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
