import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Ban, Bell, BellOff, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { blockUser, unblockUser } from '../lib/recommendations/blocking';
import { REPORT_REASONS } from '../lib/reportReasons';

/**
 * Block / mute / report for one user, reused across ProfilePage, the direct-message
 * thread header and the Story lightbox — the platform's three places a viewer looks at
 * one specific OTHER person and might need to act on the relationship.
 *
 * Visual convention deliberately copied from PostCard's own options sheet (the same
 * bottom-sheet-on-mobile / centered-card-on-desktop portal, the same icon+label button
 * row, the same confirm-modal styling for the one irreversible-feeling action) rather than
 * invented fresh — this is the platform's established action-menu idiom, not a new one.
 *
 * SECURITY: every write goes through the existing RPCs (block_user/unblock_user). Nothing
 * here ever writes user_blocks directly, and blocker_id is never sent from the client —
 * the RPC derives it from auth.uid(). This component only decides WHICH RPC to call and
 * WHEN, never what the resulting row says about who did it.
 */

export interface UserActionMenuProps {
  userId: string;
  userName: string;
  open: boolean;
  onClose: () => void;
  /** Fires after a successful block/unblock/mute/unmute, with the NEW relationship kind. */
  onRelationshipChange?: (kind: 'none' | 'block' | 'mute') => void;
  /** Adds a "delete conversation" row (the message thread's own "…" menu passes this). */
  onDeleteConversation?: () => void;
  /** Only the delete row — for threads with a business or the platform, where block/mute/report don't apply. */
  deleteOnly?: boolean;
}

type RelationshipKind = 'none' | 'block' | 'mute';

function OptionRow({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3 rounded-sm px-3 py-3 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground">
        {icon}
      </span>
      <span className="text-sm font-bold text-foreground">{label}</span>
    </button>
  );
}

export function UserActionMenu({
  userId,
  userName,
  open,
  onClose,
  onRelationshipChange,
  onDeleteConversation,
  deleteOnly,
}: UserActionMenuProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [customReportReason, setCustomReportReason] = useState('');

  // Never offered against your own account — the callers already guard this, but a menu
  // that silently renders nothing for that case is safer than one that trusts every caller.
  const isSelf = !user?.id || userId === user.id;

  const { data: relationship } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.recommendations.all, 'relationship', userId] as const,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('rec_relationship_status', {
        p_user_id: userId,
      });
      if (error || !data) return { kind: 'none' as RelationshipKind, blocked: false };
      const payload = data as unknown as { kind: RelationshipKind; blocked: boolean };
      return payload;
    },
    enabled: open && !isSelf && !deleteOnly,
  });

  const kind: RelationshipKind = relationship?.kind ?? 'none';

  const afterChange = (nextKind: RelationshipKind) => {
    // The recommendation profile that decided what to show this viewer just changed
    // (a new exclusion), so every cached ranking is stale. A prefix invalidation, not a
    // page reload — exactly the surfaces that matter refetch, nothing else does.
    queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
    queryClient.invalidateQueries({
      queryKey: [...queryKeys.recommendations.all, 'relationship', userId],
    });
    onRelationshipChange?.(nextKind);
  };

  const runAction = async (action: () => Promise<void>, successKey: string) => {
    setBusy(true);
    try {
      await action();
      addToast(t(successKey) || 'Done', 'success');
    } catch {
      addToast(t('recSaveFailed') || 'Could not save', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMute = () =>
    void runAction(async () => {
      await blockUser(userId, 'mute');
      afterChange('mute');
      onClose();
    }, 'recMuteSuccess');

  const handleUnmute = () =>
    void runAction(async () => {
      await unblockUser(userId);
      afterChange('none');
      onClose();
    }, 'recUnmuteSuccess');

  const handleUnblock = () =>
    void runAction(async () => {
      await unblockUser(userId);
      afterChange('none');
      onClose();
    }, 'recUnblockSuccess');

  const confirmBlock = () =>
    void runAction(async () => {
      await blockUser(userId, 'block');
      afterChange('block');
      setConfirmingBlock(false);
      onClose();
    }, 'recBlockSuccess');

  const submitReport = () =>
    void runAction(async () => {
      if (!user?.id) return;
      const finalReason =
        reportReason === 'other' ? customReportReason.trim() : reportReason;
      if (!finalReason) return;
      const { error } = await supabase
        .from('reports')
        .insert({ reporter_id: user.id, reported_user_id: userId, reason: finalReason });
      if (error) throw error;
      setReporting(false);
      onClose();
    }, 'reportSubmitted');

  const canSubmitReport =
    reportReason && (reportReason !== 'other' || customReportReason.trim().length > 0);

  if (isSelf) return null;

  return (
    <>
      {createPortal(
        <AnimatePresence>
          {open && !confirmingBlock && !reporting && (
            <div
              className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center"
              onClick={onClose}
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                role="dialog"
                aria-modal="true"
                aria-label={t('userOptions') || 'Opções'}
                onClick={(e) => e.stopPropagation()}
                className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col sm:max-w-lg"
              >
                {/* The platform's sheet head. The title is the person's name — what they wrote,
                    so not the uppercase section voice. */}
                <div className="ui-sheet-head">
                  <h3 className="max-w-full truncate">{userName}</h3>
                  <button type="button" onClick={onClose} aria-label={t('close') || 'Fechar'} className="ui-control">
                    <X size={18} />
                  </button>
                </div>
                <div className="p-2">
                  {deleteOnly ? null : kind === 'block' ? (
                    <OptionRow
                      icon={<ShieldCheck size={17} />}
                      label={t('recUnblock') || 'Desbloquear'}
                      onClick={handleUnblock}
                      disabled={busy}
                    />
                  ) : (
                    <>
                      {kind === 'mute' ? (
                        <OptionRow
                          icon={<Bell size={17} />}
                          label={t('recUnmute') || 'Deixar de silenciar'}
                          onClick={handleUnmute}
                          disabled={busy}
                        />
                      ) : (
                        <OptionRow
                          icon={<BellOff size={17} />}
                          label={t('recMute') || 'Silenciar'}
                          onClick={handleMute}
                          disabled={busy}
                        />
                      )}
                      <OptionRow
                        icon={<Ban size={17} />}
                        label={t('recBlock') || 'Bloquear'}
                        onClick={() => setConfirmingBlock(true)}
                        disabled={busy}
                      />
                      <OptionRow
                        icon={<AlertCircle size={17} />}
                        label={t('report') || 'Denunciar'}
                        onClick={() => setReporting(true)}
                        disabled={busy}
                      />
                    </>
                  )}
                  {onDeleteConversation && (
                    <OptionRow
                      icon={<Trash2 size={17} />}
                      label={t('delete')}
                      onClick={() => {
                        onClose();
                        onDeleteConversation();
                      }}
                      disabled={busy}
                    />
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Block confirmation — the one action here that needs one, per the product rule
          that blocking is symmetric, disables messaging, and is silent. Kept brief: three
          short bullets, not a database explainer. */}
      {createPortal(
        <AnimatePresence>
          {confirmingBlock && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !busy && setConfirmingBlock(false)}
                className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-sm"
              >
                <div className="text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-sm border border-border bg-surface-2">
                    <Ban className="text-foreground" size={28} />
                  </div>
                  <h3 className="ui-section-label">
                    {t('recBlockConfirmTitle') || `Bloquear ${userName}?`}
                  </h3>
                  <ul className="mb-6 space-y-1.5 text-left text-sm font-semibold leading-relaxed text-muted-foreground">
                    <li>• {t('recBlockConsequenceRecs') || 'Deixam de aparecer sugestões um ao outro.'}</li>
                    <li>• {t('recBlockConsequenceMessages') || 'As mensagens ficam bloqueadas nos dois sentidos.'}</li>
                    <li>• {t('recBlockConsequenceSilent') || 'A pessoa não é notificada.'}</li>
                  </ul>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setConfirmingBlock(false)}
                      disabled={busy}
                      className="ui-pill ui-pill--keep-label flex-1 transition-colors hover:bg-border disabled:opacity-50"
                    >
                      {t('cancel') || 'Cancelar'}
                    </button>
                    <button
                      onClick={confirmBlock}
                      disabled={busy}
                      className="flex flex-1 items-center justify-center gap-2 rounded-sm border border-foreground bg-foreground py-3 text-sm font-bold text-background transition-all hover:opacity-85 disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={16} className="animate-spin" /> : t('recBlock') || 'Bloquear'}
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Report — same reason vocabulary and insert shape PostCard already uses for
          posts, applied to a person instead of a post. */}
      {createPortal(
        <AnimatePresence>
          {reporting && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !busy && setReporting(false)}
                className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-sm"
              >
                <h3 className="ui-section-label text-center">
                  {t('report') || 'Denunciar'}
                </h3>
                <div className="mb-4 space-y-1.5 max-h-64 overflow-y-auto">
                  {REPORT_REASONS.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => setReportReason(r.code)}
                      className={`w-full rounded-sm border px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                        reportReason === r.code
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-border text-foreground hover:bg-surface-2'
                      }`}
                    >
                      {t(r.translationKey) || r.code}
                    </button>
                  ))}
                </div>
                {reportReason === 'other' && (
                  <textarea
                    value={customReportReason}
                    onChange={(e) => setCustomReportReason(e.target.value)}
                    placeholder={t('reportReasonOtherPlaceholder') || 'Descreva o motivo...'}
                    maxLength={500}
                    rows={3}
                    className="mb-4 w-full rounded-[14px] bg-surface-2 p-3 text-[15px] text-foreground outline-none focus:border-muted-foreground"
                  />
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => setReporting(false)}
                    disabled={busy}
                    className="ui-pill ui-pill--keep-label flex-1 transition-colors hover:bg-border disabled:opacity-50"
                  >
                    {t('cancel') || 'Cancelar'}
                  </button>
                  <button
                    onClick={submitReport}
                    disabled={busy || !canSubmitReport}
                    className="flex flex-1 items-center justify-center gap-2 rounded-sm border border-foreground bg-foreground py-3 text-sm font-bold text-background transition-all hover:opacity-85 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : t('report') || 'Denunciar'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
