import React, { useState, useEffect } from 'react';
import { Bell, Loader2, Trash2, CheckCircle, Clock, AlertCircle, ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { CardSkeleton } from '../components/ui/Skeleton';

export function NotificationsPage() {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { t } = useLanguage();
  const navigate = useNavigate();

  useEffect(() => {
    fetchNotifications();

    const subscription = supabase
      .channel('notifications_page')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications'
      }, () => {
        fetchNotifications();
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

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
        return <CheckCircle className="text-[#1d9bf0]" size={20} />;
      case 'booking_rejected':
        return <AlertCircle className="text-[#1d9bf0]" size={20} />;
      case 'appointment_reminder':
        return <Clock className="text-[#1d9bf0]" size={20} />;
      default:
        return <Bell className="text-[#1d9bf0]" size={20} />;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0b] pt-24 pb-32">
        <div className="max-w-2xl mx-auto px-4 space-y-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0b] pb-20 md:pb-10">
      <div className="max-w-7xl mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <button 
              onClick={() => navigate(-1)}
              className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20 text-[#1d9bf0] hover:bg-[#1d9bf0]/20 transition-all cursor-pointer"
            >
              <ArrowLeft size={32} />
            </button>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {t('notifications')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
                {t('notificationsSubtitle') || 'Central de Alertas e Notificações Importantes'}
              </p>
            </div>
          </div>
          {notifications.length > 0 && (
            <button 
              onClick={clearAll}
              className="px-6 py-4 bg-[#1d9bf0] hover:bg-red-700 text-black font-black uppercase tracking-widest text-[10px] rounded-sm transition-all shadow-md active:scale-95 italic flex items-center gap-2"
            >
              <Trash2 size={14} />
              {t('clearAll') || 'Limpar Tudo'}
            </button>
          )}
        </div>

        {/* Content Container (Constrained width for readability) */}
        <div className="max-w-3xl mx-auto py-4">
          {notifications.length === 0 ? (
            <div className="text-center py-20 bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-xl shadow-black/20">
              <div className="w-20 h-20 bg-[#272729] border border-[#343536] rounded-sm flex items-center justify-center mx-auto mb-6 opacity-80">
                <Bell size={40} className="text-[#818384]" />
              </div>
              <h3 className="text-lg font-black uppercase tracking-widest italic text-white mb-2">{t('noNotifications') || 'Sem notificações'}</h3>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic opacity-75 max-w-xs mx-auto leading-relaxed">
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
                  className={cn(
                    "p-6 rounded-sm border transition-all flex gap-4 group shadow-sm",
                    notification.is_read 
                      ? "bg-[#1a1a1b] border-[#343536]" 
                      : "bg-[#1a1a1b] border-[#1d9bf0]/40 ring-1 ring-[#1d9bf0]/10"
                  )}
                >
                  <div className="shrink-0 mt-1">
                    {getIcon(notification.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    {notification.title && (
                      <h4 className="text-[12px] font-black uppercase tracking-widest text-[#1d9bf0] mb-2 italic">{notification.title}</h4>
                    )}
                    <p className={cn(
                      "text-[11px] font-black uppercase tracking-widest leading-relaxed mb-2 italic",
                      notification.is_read ? "text-[#818384]" : "text-white"
                    )}>
                      {notification.content || notification.message}
                    </p>
                    <p className="text-[8px] text-[#818384] uppercase tracking-[0.2em] font-black italic">
                      {new Date(notification.created_at).toLocaleString()}
                    </p>
                  </div>
                  <button 
                    onClick={() => deleteNotification(notification.id)}
                    className="p-2 text-[#818384] hover:text-[#1d9bf0] opacity-0 group-hover:opacity-100 transition-all"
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
