import React, { useCallback, useEffect, useState } from 'react';
import { publicSiteUrl } from '../lib/publicSite';
import { safeExternalHref } from '../lib/safeUrl';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  ShieldOff,
  ExternalLink,
  BookOpen,
  Image as ImageIcon,
  Video,
  AlertCircle,
  KeyRound,
  BarChart3,
  Link2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { sanitizeHtml } from '../lib/sanitize';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Skeleton } from './ui/Skeleton';
import { POST_SLIDES_SELECT, mapSlideRows } from '../lib/postSlides';
import { POLL_SELECT } from '../lib/pollDraft';
import { POST_REFERENCE_SELECT, mapReferencedArticle } from '../lib/postReference';
import { POST_MODERATION_SELECT, moderationNoteOf } from '../lib/postModeration';

type QueueFilter = 'pending' | 'approved' | 'rejected';

interface QueuePost {
  id: string;
  title: string | null;
  content: string | null;
  image_url: string | null;
  youtube_url: string | null;
  created_at: string;
  status: QueueFilter;
  moderation_note: string | null;
  author_id: string | null;
  business_id: string | null;
  author?: { full_name: string | null; email: string | null } | null;
  business?: { id: string; business_name: string | null; logo_url: string | null } | null;
  slides?: { id: string }[] | null;
  poll?: { id: string; question: string; options: { id: string; label: string }[] } | null;
  // Normalized (never the raw array embed) before this state is set — see loadPosts.
  referenced_article?: { id: string; title: string; slug: string } | null;
}

/**
 * Post approval queue.
 *
 * Posts arrive as 'pending' and stay out of the public feed until approved here.
 * The decision, the author notification and the audit trail all happen inside the
 * `moderate_post` RPC — this screen only collects the admin's intent.
 */
interface AdminPostApprovalsProps {
  /** Notified whenever this queue's pending count changes, so a parent tab bar can badge itself. */
  onPendingCountChange?: (count: number) => void;
  /**
   * Whether the viewer may decide. moderate_post accepts an admin only (20261015190000), so an
   * approvals worker sees the queue without the message box and the approve/reject buttons.
   */
  canModerate: boolean;
}

export const AdminPostApprovals: React.FC<AdminPostApprovalsProps> = ({ onPendingCountChange, canModerate }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [posts, setPosts] = useState<QueuePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => { onPendingCountChange?.(pendingCount); }, [pendingCount, onPendingCountChange]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Moderation kill switch
  const [moderationEnabled, setModerationEnabled] = useState(true);
  const [hasSecurityCode, setHasSecurityCode] = useState<boolean | null>(null);
  const [showToggle, setShowToggle] = useState(false);
  const [code, setCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [savingToggle, setSavingToggle] = useState(false);

  const loadSetting = useCallback(async () => {
    const { data } = await supabase
      .from('platform_settings')
      .select('bool_value')
      .eq('key', 'post_moderation_enabled')
      .maybeSingle();
    setModerationEnabled(data?.bool_value ?? true);
  }, []);

  const loadPosts = useCallback(async () => {
    try {
      setLoading(true);
      const [{ data, error }, { count }] = await Promise.all([
        supabase
          .from('posts')
          .select(`
            id, title, content, image_url, youtube_url, created_at, status,
            ${POST_MODERATION_SELECT}, author_id, business_id,
            author:profiles_private!posts_author_id_fkey(full_name, email),
            business:business_profiles(id, business_name, logo_url),
            ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
          `)
          .eq('status', filter)
          .order('created_at', { ascending: filter === 'pending' })
          .limit(100),
        supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      if (error) throw error;
      // The `poll:polls(...)` embed's cardinality isn't reliably inferred as
      // to-one (see pollDraft.ts's mapPollRow comment) — normalize here so the
      // rest of this component can treat `poll` as a single object or null.
      // referenced_article uses the same shared normalizer as everywhere else
      // (mapReferencedArticle), just without postReference.ts's field renaming —
      // this queue reads the row shape directly rather than through PostCard's model. The note
      // sent with the last decision comes from the moderation record (lib/postModeration.ts).
      const normalized = (data || []).map((post: any) => ({
        ...post,
        poll: Array.isArray(post.poll) ? (post.poll[0] ?? null) : (post.poll ?? null),
        referenced_article: mapReferencedArticle(post.referenced_article),
        moderation_note: moderationNoteOf(post),
      }));
      setPosts(normalized as unknown as QueuePost[]);
      setPendingCount(count || 0);
    } catch (err) {
      console.error('Error loading moderation queue:', err);
      addToast(t('adminQueueLoadError') || 'Erro ao carregar a fila de aprovação.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, addToast, t]);

  useEffect(() => { loadPosts(); }, [loadPosts]);
  useEffect(() => { loadSetting(); }, [loadSetting]);

  useEffect(() => {
    // The hash itself is unreadable by design; this only reports whether one exists.
    supabase
      .from('platform_settings')
      .select('key')
      .eq('key', 'post_moderation_enabled')
      .maybeSingle()
      .then(async () => {
        const { data } = await supabase.rpc('admin_has_security_code', { p_key: 'post_moderation_enabled' });
        setHasSecurityCode(Boolean(data));
      });
  }, []);

  const moderate = async (post: QueuePost, status: 'approved' | 'rejected') => {
    setBusyId(post.id);
    try {
      const { error } = await supabase.rpc('moderate_post', {
        p_post_id: post.id,
        p_status: status,
        p_note: notes[post.id]?.trim() || null,
      });
      if (error) throw error;
      addToast(
        status === 'approved'
          ? (t('adminPostApproved') || 'Publicação aprovada e autor notificado.')
          : (t('adminPostRejected') || 'Publicação rejeitada e autor notificado.'),
        'success'
      );
      setNotes((prev) => { const next = { ...prev }; delete next[post.id]; return next; });
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setPendingCount((c) => Math.max(0, c - 1));
    } catch (err: any) {
      console.error('Error moderating post:', err);
      addToast(err?.message || t('adminModerationError') || 'Erro ao moderar a publicação.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const saveToggle = async (enabled: boolean) => {
    setSavingToggle(true);
    try {
      const { data, error } = await supabase.rpc('admin_set_post_moderation', {
        p_enabled: enabled,
        p_code: code,
      });
      if (error) throw error;
      const result = data as { ok: boolean; reason?: string };
      if (!result?.ok) {
        const messages: Record<string, string> = {
          locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
          no_code: t('adminNoCodeSet') || 'Defina primeiro um código de segurança.',
          invalid_code: t('adminInvalidCode') || 'Código de segurança inválido.',
        };
        addToast(messages[result?.reason || ''] || t('adminModerationError') || 'Não foi possível alterar.', 'error');
        return;
      }
      setModerationEnabled(enabled);
      setCode('');
      setShowToggle(false);
      addToast(
        enabled
          ? (t('adminModerationOn') || 'Aprovação de publicações ativada.')
          : (t('adminModerationOff') || 'Aprovação desativada — publicações vão diretas para o feed.'),
        'success'
      );
    } catch (err: any) {
      console.error('Error toggling moderation:', err);
      addToast(err?.message || t('adminModerationError') || 'Erro ao alterar a definição.', 'error');
    } finally {
      setSavingToggle(false);
    }
  };

  const saveCode = async () => {
    setSavingToggle(true);
    try {
      const { data, error } = await supabase.rpc('admin_set_security_code', {
        p_key: 'post_moderation_enabled',
        p_new_code: newCode,
        p_current_code: currentCode || null,
      });
      if (error) throw error;
      const result = data as { ok: boolean; reason?: string };
      if (!result?.ok) {
        const messages: Record<string, string> = {
          too_short: t('adminCodeTooShort') || 'O código deve ter pelo menos 8 caracteres.',
          locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
          invalid_current_code: t('adminInvalidCurrentCode') || 'O código atual está incorreto.',
        };
        addToast(messages[result?.reason || ''] || t('adminModerationError') || 'Não foi possível guardar.', 'error');
        return;
      }
      setHasSecurityCode(true);
      setNewCode('');
      setCurrentCode('');
      addToast(t('adminCodeSaved') || 'Código de segurança guardado.', 'success');
    } catch (err: any) {
      console.error('Error saving security code:', err);
      addToast(err?.message || t('adminModerationError') || 'Erro ao guardar o código.', 'error');
    } finally {
      setSavingToggle(false);
    }
  };

  const authorLink = (post: QueuePost) =>
    publicSiteUrl(post.business?.id ? `/specialists/${post.business.id}` : `/profile/${post.author_id}`);

  const authorName = (post: QueuePost) =>
    post.business?.business_name || post.author?.full_name || t('anonymous') || 'Anónimo';

  const excerpt = (post: QueuePost) => {
    const text = sanitizeHtml(post.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length > 220 ? `${text.slice(0, 220)}…` : text;
  };

  return (
    <div className="space-y-6">
      {/* ── Kill switch ─────────────────────────────────────────────────── */}
      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className={cn(
              "w-10 h-10 rounded-sm flex items-center justify-center border shrink-0",
              moderationEnabled
                ? "bg-accent/10 text-accent border-accent/20"
                : "bg-surface-2 text-muted-foreground border-border"
            )}>
              {moderationEnabled ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">
                {t('adminModerationToggleTitle') || 'Sistema de aprovação de publicações'}
              </h3>
              <p className="text-xs font-semibold text-muted-foreground mt-1 leading-relaxed">
                {moderationEnabled
                  ? (t('adminModerationOnDesc') || 'Ativo — cada publicação precisa de aprovação antes de aparecer no feed.')
                  : (t('adminModerationOffDesc') || 'Desativado — as publicações vão diretas para o feed, sem revisão.')}
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowToggle((v) => !v)}
            className={cn(
              "shrink-0 px-4 py-2 rounded-sm border font-semibold text-xs transition-all active:scale-95",
              moderationEnabled
                ? "bg-surface-2 text-foreground border-border hover:bg-border"
                : "bg-cta text-cta-foreground border-cta hover:opacity-90"
            )}
          >
            {moderationEnabled
              ? (t('adminDisableModeration') || 'Desativar aprovação')
              : (t('adminEnableModeration') || 'Reativar aprovação')}
          </button>
        </div>

        {showToggle && (
          <div className="px-5 sm:px-6 pb-5 sm:pb-6 border-t border-border pt-5 space-y-4">
            {hasSecurityCode === false ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2 text-xs font-bold text-muted-foreground">
                  <AlertCircle size={14} className="shrink-0 mt-0.5 text-accent" />
                  <span>{t('adminNoCodeSet') || 'Ainda não existe código de segurança. Defina um para poder alterar esta definição.'}</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder={t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)'}
                    autoComplete="new-password"
                    className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
                  />
                  <button
                    onClick={saveCode}
                    disabled={savingToggle || newCode.trim().length < 8}
                    className="px-4 py-2 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {savingToggle ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                    {t('adminSaveCode') || 'Guardar código'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold text-muted-foreground leading-relaxed">
                  {t('adminToggleCodePrompt') || 'Introduza o código de segurança para confirmar. O código é validado pela base de dados e 5 tentativas falhadas bloqueiam esta operação durante 15 minutos.'}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={t('adminSecurityCode') || 'Código de segurança'}
                    autoComplete="off"
                    className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
                  />
                  <button
                    onClick={() => saveToggle(!moderationEnabled)}
                    disabled={savingToggle || !code}
                    className="px-4 py-2 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {savingToggle ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                    {t('confirm') || 'Confirmar'}
                  </button>
                </div>

                <details className="group">
                  <summary className="text-xs font-bold text-muted-foreground cursor-pointer hover:text-foreground transition-colors list-none">
                    {t('adminRotateCode') || 'Alterar o código de segurança'}
                  </summary>
                  <div className="flex flex-col sm:flex-row gap-2 mt-3">
                    <input
                      type="password"
                      value={currentCode}
                      onChange={(e) => setCurrentCode(e.target.value)}
                      placeholder={t('adminCurrentCode') || 'Código atual'}
                      autoComplete="off"
                      className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
                    />
                    <input
                      type="password"
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value)}
                      placeholder={t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)'}
                      autoComplete="new-password"
                      className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
                    />
                    <button
                      onClick={saveCode}
                      disabled={savingToggle || newCode.trim().length < 8}
                      className="px-4 py-2 bg-surface-2 text-foreground border border-border rounded-sm font-semibold text-xs hover:bg-border transition-all disabled:opacity-50"
                    >
                      {t('adminSaveCode') || 'Guardar'}
                    </button>
                  </div>
                </details>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Queue ───────────────────────────────────────────────────────── */}
      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {t('adminPostQueueTitle') || 'Publicações para aprovação'}
            </h3>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              {pendingCount} {t('adminPendingCount') || 'à espera de revisão'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-surface-2 border border-border rounded-sm w-fit">
            {(['pending', 'approved', 'rejected'] as QueueFilter[]).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  "px-3 py-1.5 rounded-sm text-xs font-semibold transition-all whitespace-nowrap",
                  filter === f ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f === 'pending' && (t('filterPending') || 'Pendentes')}
                {f === 'approved' && (t('filterApproved') || 'Aprovadas')}
                {f === 'rejected' && (t('filterRejected') || 'Rejeitadas')}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-5 sm:p-6 space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-surface border border-border rounded-sm p-5 space-y-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="py-16 text-center">
            <div className="w-12 h-12 rounded-sm bg-surface-2 border border-border flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 size={22} className="text-muted-foreground" />
            </div>
            <p className="text-sm font-semibold text-muted-foreground">
              {filter === 'pending'
                ? (t('adminNoPendingPosts') || 'Sem publicações à espera de aprovação.')
                : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}
            </p>
          </div>
        ) : (
          <div className="p-5 sm:p-6 space-y-4">
            {posts.map((post) => {
              const slideCount = post.slides?.length || 0;
              const isBusy = busyId === post.id;
              return (
                <div key={post.id} className="bg-surface border border-border rounded-sm p-4 sm:p-5">
                  {/* Author — clickable through to their profile or business page */}
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <a
                      href={safeExternalHref(authorLink(post))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-sm font-bold text-accent hover:underline"
                    >
                      {authorName(post)}
                      <ExternalLink size={12} className="shrink-0" />
                    </a>

                    {post.business?.id && (
                      <span className="text-xs font-bold px-1.5 py-0.5 rounded-sm bg-accent/10 text-accent border border-accent/20">
                        {t('catBusiness') || 'Negócio'}
                      </span>
                    )}
                    {post.author?.email && (
                      <span className="text-xs font-semibold text-muted-foreground truncate">{post.author.email}</span>
                    )}
                    <span className="text-xs font-bold text-muted-foreground ml-auto">
                      {new Date(post.created_at).toLocaleString()}
                    </span>
                  </div>

                  {post.title && (
                    <h4 className="text-base font-semibold text-foreground mb-1.5 leading-snug">{post.title}</h4>
                  )}
                  {excerpt(post) && (
                    <p className="text-sm font-medium text-muted-foreground leading-relaxed mb-3">{excerpt(post)}</p>
                  )}
                  {post.poll && (
                    <div className="mb-3 px-3 py-2.5 bg-surface-2 border border-border rounded-sm">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground mb-1.5">
                        <BarChart3 size={13} className="shrink-0 text-accent" />
                        {post.poll.question}
                      </p>
                      <ul className="space-y-0.5">
                        {post.poll.options.map((option) => (
                          <li key={option.id} className="text-xs font-semibold text-muted-foreground pl-[19px]">
                            &bull; {option.label}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    {post.image_url && (
                      <span className="flex items-center gap-1 text-xs font-bold text-muted-foreground px-2 py-0.5 bg-surface-2 border border-border rounded-sm">
                        <ImageIcon size={11} /> {t('photo') || 'Foto'}
                      </span>
                    )}
                    {post.youtube_url && (
                      <span className="flex items-center gap-1 text-xs font-bold text-muted-foreground px-2 py-0.5 bg-surface-2 border border-border rounded-sm">
                        <Video size={11} /> {t('video') || 'Vídeo'}
                      </span>
                    )}
                    {slideCount > 0 && (
                      <span className="flex items-center gap-1 text-xs font-bold text-accent px-2 py-0.5 bg-accent/10 border border-accent/20 rounded-sm">
                        <BookOpen size={11} /> {slideCount} {slideCount === 1 ? (t('slideSingular') || 'Slide') : (t('slidesPlural') || 'Slides')}
                      </span>
                    )}
                    {post.referenced_article && (
                      <a
                        href={safeExternalHref(publicSiteUrl(`/blog?slug=${encodeURIComponent(post.referenced_article.slug)}`))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-accent transition-colors px-2 py-0.5 bg-surface-2 border border-border rounded-sm max-w-[220px]"
                        title={post.referenced_article.title}
                      >
                        <Link2 size={11} className="shrink-0" />
                        <span className="truncate">{post.referenced_article.title}</span>
                      </a>
                    )}
                    <a
                      href={safeExternalHref(publicSiteUrl(`/post/${post.id}`))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-accent transition-colors px-2 py-0.5 border border-border rounded-sm"
                    >
                      <ExternalLink size={11} /> {t('viewFullPost') || 'Ver publicação'}
                    </a>
                  </div>

                  {post.moderation_note && filter !== 'pending' && (
                    <p className="text-xs font-semibold text-muted-foreground mb-3 px-3 py-2 bg-surface-2 border border-border rounded-sm">
                      {t('adminModerationNote') || 'Mensagem enviada'}: {post.moderation_note}
                    </p>
                  )}

                  {canModerate && (
                    <>
                      {/* Optional message delivered to the author with the decision */}
                      <textarea
                        value={notes[post.id] || ''}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [post.id]: e.target.value }))}
                        placeholder={t('adminNotePlaceholder') || 'Mensagem para o autor (opcional) — enviada com a decisão'}
                        rows={2}
                        maxLength={2000}
                        className="w-full bg-surface-2 border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors resize-y mb-3"
                      />

                      <div className="flex flex-col sm:flex-row gap-2">
                        <button
                          onClick={() => moderate(post, 'approved')}
                          disabled={isBusy || post.status === 'approved'}
                          className="flex-1 px-4 py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm font-semibold text-xs hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {isBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                          {t('adminApprove') || 'Aprovar'}
                        </button>
                        <button
                          onClick={() => moderate(post, 'rejected')}
                          disabled={isBusy || post.status === 'rejected'}
                          className="flex-1 px-4 py-2.5 bg-surface-2 text-foreground border border-border rounded-sm font-semibold text-xs hover:bg-border transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {isBusy ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
                          {t('adminReject') || 'Rejeitar'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
