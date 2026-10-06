import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { messageApi } from '../lib/socialApi';
import { Shield, MessageSquare, Send, Loader2, LogOut } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { queryClient } from '../lib/queryClient';
import { fetchSupportContactId } from '../lib/supportContact';

/** Unique channel names: a re-subscribe must never be handed the channel still closing. */
let supportChannelSerial = 0;

export function DeactivatedPage({ profile, onActivateRequest }: { profile: any, onActivateRequest: () => void }) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [adminId, setAdminId] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminId();
    fetchMessages();
    // A chat with the support team, so it may hold a Realtime channel — filtered to this
    // account. It used to have no filter at all and sort out relevance in the browser,
    // which made the database authorise every support message sent anywhere on the
    // platform against every deactivated account with this page open. Realtime's filter
    // takes one column comparison, and the one that matters here is "addressed to me":
    // what this account sends is re-read by handleSendMessage below, not echoed.
    const subscription = supabase
      .channel(`deactivated_support_${profile.id}_${(supportChannelSerial += 1)}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_user_messages',
        filter: `receiver_id=eq.${profile.id}`,
      }, (payload) => {
        const newMsg = payload.new;
        setMessages((prev) => (prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]));
      })
      .subscribe();

    return () => {
      // Realtime channel — removeChannel deregisters as well as closing.
      void supabase.removeChannel(subscription);
    };
  }, []);

  const fetchAdminId = async () => {
    // Was a select on `profiles` by a hardcoded email, which stopped returning anything
    // once profiles.email was restricted — leaving this form unable to send.
    const id = await fetchSupportContactId(queryClient);
    if (id) setAdminId(id);
  };

  const fetchMessages = async () => {
    const { data } = await supabase
      .from('admin_user_messages')
      .select('*')
      .or(`sender_id.eq.${profile.id},receiver_id.eq.${profile.id}`)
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
    if (!newMessage.trim() || !adminId) return;

    try {
      await messageApi.sendAdmin({
        id: crypto.randomUUID(),
        receiverId: adminId,
        text: newMessage.trim(),
      });
      setNewMessage('');
      fetchMessages();
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  return (
    <div className="ui-page min-h-screen bg-background bg-grunge flex items-center justify-center p-6">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-2xl w-full bg-surface border border-border rounded-md overflow-hidden backdrop-blur-sm"
      >
        <div className="p-8 bg-surface-2 border-b border-border flex items-center gap-4">
          <div className="p-3 bg-white rounded-md">
            <Shield className="text-black" size={32} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">{t('deactivatedAccount')}</h1>
            <p className="text-muted-foreground text-sm font-medium">{t('accountSuspendedByAdmin')}</p>
          </div>
        </div>

        <div className="p-8 space-y-8 text-foreground">
          <div className="bg-surface-2 rounded-md p-6 border border-border">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              <MessageSquare size={20} className="text-foreground" />
              {t('whyDeactivated')}
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t('deactivationReasonLong')}
            </p>
          </div>

          {!requestSent ? (
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              <label className="block text-sm font-bold text-muted-foreground">{t('requestReactivation')}</label>
              <textarea 
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('explainReactivationReason')}
                className="w-full h-32 bg-surface border border-border rounded-md p-4 text-sm focus:outline-none focus:border-accent transition-colors resize-none text-foreground"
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
            <div className="bg-accent/10 border border-accent/20 rounded-md p-6 text-center">
              <h3 className="text-foreground font-bold mb-2">{t('requestSentTitle')}</h3>
              <p className="text-muted-foreground text-sm">{t('teamReviewRequestSoon')}</p>
            </div>
          )}

          {/* Chat with Admin */}
          <div className="border-t border-border pt-8">
            <h3 className="text-sm font-bold text-muted-foreground mb-4 flex items-center gap-2">
              <MessageSquare size={16} className="text-foreground" />
              {t('adminConversation')}
            </h3>
            <div className="h-64 bg-surface-2 rounded-md border border-border p-4 overflow-y-auto mb-4 flex flex-col gap-3 custom-scrollbar">
              {messages.length === 0 ? (
                <p className="text-muted-foreground text-xs text-center mt-20">{t('noMessagesYet')}</p>
              ) : messages.map((msg) => (
                <div 
                  key={msg.id} 
                  className={cn(
                    "max-w-[80%] p-3 rounded-md text-sm",
                    msg.sender_id === profile.id 
                      ? "bg-white text-black self-end rounded-tr-none font-medium" 
                      : "bg-surface-2 text-foreground self-start rounded-tl-none border border-border"
                  )}
                >
                  {msg.message}
                </div>
              ))}
            </div>
            <form onSubmit={handleSendMessage} className="flex gap-2">
              <input 
                type="text" 
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder={t('typeYourMessage')}
                className="flex-1 bg-surface border border-border rounded-md px-4 py-3 text-sm focus:outline-none focus:border-accent transition-colors text-foreground"
              />
              <button className="p-3 bg-white hover:bg-white/90 text-black rounded-md transition-colors">
                <Send size={20} />
              </button>
            </form>
          </div>

          <button 
            onClick={() => supabase.auth.signOut()}
            className="w-full py-4 border border-border text-muted-foreground hover:bg-foreground/5 rounded-md font-bold transition-colors flex items-center justify-center gap-2"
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
