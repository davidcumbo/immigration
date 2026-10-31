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
import { DashAvatar, DashCard, DashTabs } from '../dashboard/DashKit';
import '../dashboard/finance.css';
import { POST_SLIDES_SELECT, mapSlideRows } from '../lib/postSlides';
import { POLL_SELECT } from '../lib/pollDraft';
import { POST_REFERENCE_SELECT, mapReferencedArticle } from '../lib/postReference';
import { POST_MODERATION_SELECT, moderationNoteOf } from '../lib/postModeration';

type QueueFilter = 'pending' | 'approved' | 'rejected';

const QUEUE_FILTERS: Record<QueueFilter, [key: string, fallback: string]> = {
  pending: ['filterPending', 'Pendentes'],
  approved: ['filterApproved', 'Aprovadas'],
  rejected: ['filterRejected', 'Rejeitadas'],
};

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

  const newCodePlaceholder = t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)';

  return (
    <div className="dash-grid">
      {/* ── Kill switch ─────────────────────────────────────────────────── */}
      <DashCard
        span={12}
        index={0}
        className="fin-head-wrap"
        title={(
          <span className="inline-flex items-center gap-2">
            {moderationEnabled ? <ShieldCheck size={16} aria-hidden="true" /> : <ShieldOff size={16} aria-hidden="true" />}
            {t('adminModerationToggleTitle') || 'Sistema de aprovação de publicações'}
          </span>
        )}
        description={moderationEnabled
          ? (t('adminModerationOnDesc') || 'Ativo — cada publicação precisa de aprovação antes de aparecer no feed.')
          : (t('adminModerationOffDesc') || 'Desativado — as publicações vão diretas para o feed, sem revisão.')}
        action={(
          <button
            type="button"
            onClick={() => setShowToggle((v) => !v)}
            aria-expanded={showToggle}
            className={cn('dash-btn', !moderationEnabled && 'dash-btn--ink')}
          >
            {moderationEnabled
              ? (t('adminDisableModeration') || 'Desativar aprovação')
              : (t('adminEnableModeration') || 'Reativar aprovação')}
          </button>
        )}
      >
        {showToggle && (
          <div className="fin-gate">
            {hasSecurityCode === false ? (
              <>
                <p className="fin-gate-note">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span>{t('adminNoCodeSet') || 'Ainda não existe código de segurança. Defina um para poder alterar esta definição.'}</span>
                </p>
                <div className="fin-gate-row">
                  <input
                    type="password"
                    className="dash-input"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder={newCodePlaceholder}
                    aria-label={newCodePlaceholder}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={saveCode}
                    disabled={savingToggle || newCode.trim().length < 8}
                    className="dash-btn dash-btn--ink"
                  >
                    {savingToggle ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}
                    {t('adminSaveCode') || 'Guardar código'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="fin-gate-note">
                  {t('adminToggleCodePrompt') || 'Introduza o código de segurança para confirmar. O código é validado pela base de dados e 5 tentativas falhadas bloqueiam esta operação durante 15 minutos.'}
                </p>
                <div className="fin-gate-row">
                  <input
                    type="password"
                    className="dash-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={t('adminSecurityCode') || 'Código de segurança'}
                    aria-label={t('adminSecurityCode') || 'Código de segurança'}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => saveToggle(!moderationEnabled)}
                    disabled={savingToggle || !code}
                    className="dash-btn dash-btn--ink"
                  >
                    {savingToggle ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
                    {t('confirm') || 'Confirmar'}
                  </button>
                </div>

                <details>
                  <summary>{t('adminRotateCode') || 'Alterar o código de segurança'}</summary>
                  <div className="fin-gate-row">
                    <input
                      type="password"
                      className="dash-input"
                      value={currentCode}
                      onChange={(e) => setCurrentCode(e.target.value)}
                      placeholder={t('adminCurrentCode') || 'Código atual'}
                      aria-label={t('adminCurrentCode') || 'Código atual'}
                      autoComplete="off"
                    />
                    <input
                      type="password"
                      className="dash-input"
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value)}
                      placeholder={newCodePlaceholder}
                      aria-label={newCodePlaceholder}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={saveCode}
                      disabled={savingToggle || newCode.trim().length < 8}
                      className="dash-btn"
                    >
                      {t('adminSaveCode') || 'Guardar'}
                    </button>
                  </div>
                </details>
              </>
            )}
          </div>
        )}
      </DashCard>

      {/* ── Queue ───────────────────────────────────────────────────────── */}
      <DashCard
        span={12}
        index={1}
        title={t('adminPostQueueTitle') || 'Publicações para aprovação'}
        description={`${pendingCount} ${t('adminPendingCount') || 'à espera de revisão'}`}
      >
        <DashTabs label={t('status')} role="tablist">
          {(Object.keys(QUEUE_FILTERS) as QueueFilter[]).map((f) => (
            <button key={f} type="button" role="tab" className="dash-tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
              {t(QUEUE_FILTERS[f][0]) || QUEUE_FILTERS[f][1]}
            </button>
          ))}
        </DashTabs>

        {loading ? (
          <div className="dash-skeleton" style={{ height: 240 }} aria-busy="true" />
        ) : posts.length === 0 ? (
          <p className="dash-empty">
            {filter === 'pending'
              ? (t('adminNoPendingPosts') || 'Sem publicações à espera de aprovação.')
              : (t('adminNoPostsInFilter') || 'Nada para mostrar aqui.')}
          </p>
        ) : (
          <ul className="dash-rows">
            {posts.map((post) => {
              const slideCount = post.slides?.length || 0;
              const isBusy = busyId === post.id;
              const name = authorName(post);
              const profileHref = safeExternalHref(authorLink(post));
              const summary = excerpt(post);
              const noteId = `post-note-${post.id}`;
              return (
                <li key={post.id} className="dash-row dash-row--wrap" style={{ alignItems: 'flex-start' }}>
                  <DashAvatar name={name} />
                  <div className="dash-row-main" style={{ gap: 6 }}>
                    {/* Author — clickable through to their profile or business page */}
                    <div className="fin-byline">
                      {profileHref ? (
                        <a
                          href={safeExternalHref(authorLink(post))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dash-row-title inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                        >
                          {name}
                          <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
                        </a>
                      ) : <span className="dash-row-title">{name}</span>}

                      {post.business?.id && (
                        <span className="dash-chip dash-chip--accent">{t('catBusiness') || 'Negócio'}</span>
                      )}
                      {post.author?.email && (
                        <span className="dash-row-desc">{post.author.email}</span>
                      )}
                      <span className="dash-row-meta">{new Date(post.created_at).toLocaleString()}</span>
                    </div>

                    {post.title && <span className="dash-row-title fin-wrap-text">{post.title}</span>}
                    {summary && <span className="dash-row-desc fin-wrap-text">{summary}</span>}
                    {post.poll && (
                      <div className="fin-poll">
                        <span className="fin-poll-q">
                          <BarChart3 size={13} aria-hidden="true" />
                          {post.poll.question}
                        </span>
                        <ul className="fin-poll-opts">
                          {post.poll.options.map((option) => (
                            <li key={option.id}>&bull; {option.label}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="fin-chips">
                      {post.image_url && (
                        <span className="dash-chip"><ImageIcon size={11} aria-hidden="true" /> {t('photo') || 'Foto'}</span>
                      )}
                      {post.youtube_url && (
                        <span className="dash-chip"><Video size={11} aria-hidden="true" /> {t('video') || 'Vídeo'}</span>
                      )}
                      {slideCount > 0 && (
                        <span className="dash-chip dash-chip--accent">
                          <BookOpen size={11} aria-hidden="true" /> {slideCount} {slideCount === 1 ? (t('slideSingular') || 'Slide') : (t('slidesPlural') || 'Slides')}
                        </span>
                      )}
                      {post.referenced_article && (
                        <a
                          href={safeExternalHref(publicSiteUrl(`/blog?slug=${encodeURIComponent(post.referenced_article.slug)}`))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dash-chip fin-chip-link"
                          title={post.referenced_article.title}
                        >
                          <Link2 size={11} className="shrink-0" aria-hidden="true" />
                          <span>{post.referenced_article.title}</span>
                        </a>
                      )}
                      <a
                        href={safeExternalHref(publicSiteUrl(`/post/${post.id}`))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="dash-chip fin-chip-link"
                      >
                        <ExternalLink size={11} aria-hidden="true" /> {t('viewFullPost') || 'Ver publicação'}
                      </a>
                    </div>

                    {post.moderation_note && filter !== 'pending' && (
                      <span className="dash-row-desc fin-wrap-text">
                        {t('adminModerationNote') || 'Mensagem enviada'}: {post.moderation_note}
                      </span>
                    )}

                    {canModerate && (
                      <>
                        {/* Optional message delivered to the author with the decision */}
                        <label className="dash-sr-only" htmlFor={noteId}>{t('adminNotePlaceholder') || 'Mensagem para o autor (opcional)'}</label>
                        <textarea
                          id={noteId}
                          className="dash-textarea"
                          value={notes[post.id] || ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [post.id]: e.target.value }))}
                          placeholder={t('adminNotePlaceholder') || 'Mensagem para o autor (opcional) — enviada com a decisão'}
                          rows={2}
                          maxLength={2000}
                        />
                      </>
                    )}
                  </div>

                  {canModerate && (
                    <span className="dash-row-actions">
                      <button
                        type="button"
                        onClick={() => moderate(post, 'approved')}
                        disabled={isBusy || post.status === 'approved'}
                        className="dash-btn dash-btn--ink"
                      >
                        {isBusy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />}
                        {t('adminApprove') || 'Aprovar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => moderate(post, 'rejected')}
                        disabled={isBusy || post.status === 'rejected'}
                        className="dash-btn"
                      >
                        {isBusy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
                        {t('adminReject') || 'Rejeitar'}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DashCard>
    </div>
  );
};
