import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Shield, MessageSquare, Send, Loader2, LogOut } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';

export function DeactivatedPage({ profile, onActivateRequest }: { profile: any, onActivateRequest: () => void }) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');

  useEffect(() => {
    fetchMessages();
    const subscription = supabase
      .channel('admin_messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_messages' }, () => {
        fetchMessages();
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const fetchMessages = async () => {
    const { data } = await supabase
      .from('admin_messages')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: true });
    setMessages(data || []);
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;

    try {
      setLoading(true);
      const { error } = await supabase
        .from('activation_requests')
        .insert({
          user_id: profile.id,
          reason: reason.trim(),
          status: 'pending'
        });

      if (error) throw error;
      setRequestSent(true);
      onActivateRequest();
    } catch (err) {
      console.error('Error sending request:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim()) return;

    try {
      const { error } = await supabase
        .from('admin_messages')
        .insert({
          user_id: profile.id,
          sender_id: profile.id,
          content: newMessage.trim()
        });
      if (error) throw error;
      setNewMessage('');
      fetchMessages();
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0b] bg-grunge flex items-center justify-center p-6">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-2xl w-full bg-white/5 border border-white/10 rounded-md overflow-hidden backdrop-blur-sm"
      >
        <div className="p-8 bg-white/5 border-b border-white/10 flex items-center gap-4">
          <div className="p-3 bg-white rounded-md">
            <Shield className="text-black" size={32} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">{t('deactivatedAccount')}</h1>
            <p className="text-muted-foreground text-sm font-medium">{t('accountSuspendedByAdmin')}</p>
          </div>
        </div>

        <div className="p-8 space-y-8 text-white">
          <div className="bg-white/5 rounded-md p-6 border border-white/10">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              <MessageSquare size={20} className="text-white" />
              {t('whyDeactivated')}
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t('deactivationReasonLong')}
            </p>
          </div>

          {!requestSent ? (
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              <label className="block text-sm font-bold text-muted-foreground uppercase tracking-wider">{t('requestReactivation')}</label>
              <textarea 
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('explainReactivationReason')}
                className="w-full h-32 bg-black border border-white/10 rounded-md p-4 text-sm focus:outline-none focus:border-white transition-colors resize-none text-white"
                required
              />
              <button 
                disabled={loading}
                className="w-full py-4 bg-white hover:bg-white/90 text-black font-bold rounded-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />}
                {t('sendActivationRequest')}
              </button>
            </form>
          ) : (
            <div className="bg-white/10 border border-white/20 rounded-md p-6 text-center">
              <h3 className="text-white font-bold mb-2">{t('requestSentTitle')}</h3>
              <p className="text-muted-foreground text-sm">{t('teamReviewRequestSoon')}</p>
            </div>
          )}

          {/* Chat with Admin */}
          <div className="border-t border-white/10 pt-8">
            <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
              <MessageSquare size={16} className="text-white" />
              {t('adminConversation')}
            </h3>
            <div className="h-64 bg-black/30 rounded-md border border-white/10 p-4 overflow-y-auto mb-4 flex flex-col gap-3 custom-scrollbar">
              {messages.length === 0 ? (
                <p className="text-muted-foreground text-xs text-center mt-20 italic">{t('noMessagesYet')}</p>
              ) : messages.map((msg) => (
                <div 
                  key={msg.id} 
                  className={cn(
                    "max-w-[80%] p-3 rounded-md text-sm",
                    msg.sender_id === profile.id 
                      ? "bg-white text-black self-end rounded-tr-none font-medium" 
                      : "bg-white/10 text-white self-start rounded-tl-none border border-white/10"
                  )}
                >
                  {msg.content}
                </div>
              ))}
            </div>
            <form onSubmit={handleSendMessage} className="flex gap-2">
              <input 
                type="text" 
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder={t('typeYourMessage')}
                className="flex-1 bg-black border border-white/10 rounded-md px-4 py-3 text-sm focus:outline-none focus:border-white transition-colors text-white"
              />
              <button className="p-3 bg-white hover:bg-white/90 text-black rounded-md transition-colors">
                <Send size={20} />
              </button>
            </form>
          </div>

          <button 
            onClick={() => supabase.auth.signOut()}
            className="w-full py-4 border border-white/10 text-muted-foreground hover:bg-white/5 rounded-md font-bold transition-colors flex items-center justify-center gap-2"
          >
            <LogOut size={20} /> {t('signOut')}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ');
}
