import React from 'react';
import { ChevronRight, Loader2, Share2, Shield, UserMinus, UserX, Users, type LucideIcon } from 'lucide-react';
import { Avatar } from '../Avatar';
import { Skeleton } from '../ui/Skeleton';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { formatCount } from '../../lib/formatCount';
import '../ui/listRows.css';

// The screens of a group's page, in the platform's list language (Settings, ui/listRows.css): a card of rows under a
// bold heading. They draw what the page hands them and fetch nothing: the group, its members and the actions on
// them live in ChatGroupPage, which keeps the topic's conversation mounted underneath. Every name, description and
// date here is text a member wrote, rendered as text.

/** One row, as Settings draws one: an icon, the label, a quiet value, and a chevron when the row opens something. */
export function GroupRow({ icon: Icon, accent = false, label, value, onClick, disabled, guide }: {
  icon?: LucideIcon;
  /** The icon in the accent colour: the row that adds something (a topic) or joins. */
  accent?: boolean;
  label: React.ReactNode;
  value?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /** A first-visit guide marker (src/guide/chapters.ts). */
  guide?: string;
}) {
  const body = (
    <>
      {Icon && <Icon className={cn('ui-list-icon', accent && 'ui-list-icon--accent')} aria-hidden />}
      <span className="ui-list-main ui-list-title">{label}</span>
      {value !== undefined && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      {onClick && <ChevronRight className="ui-list-chevron" aria-hidden="true" />}
    </>
  );
  return onClick
    ? <button type="button" className="ui-list-row disabled:opacity-60" onClick={onClick} disabled={disabled} data-guide={guide}>{body}</button>
    : <div className="ui-list-row">{body}</div>;
}

/**
 * What the group is: its description, then its figures as rows. Used beside the topics on a computer and on the
 * group's information screen. `onOpenMembers` turns the members row into the way to the member list.
 */
export function GroupAboutCard({ children, membersCount, topicsCount, createdAt, onOpenMembers }: {
  /** The group's description (or the platform's, when it has none). */
  children: React.ReactNode;
  membersCount: number | null;
  topicsCount: number;
  createdAt: string | null;
  onOpenMembers?: () => void;
}) {
  const { t, language } = useLanguage();
  return (
    <div className="ui-card" data-testid="group-about-card">
      <div className="ui-list-row">
        <span className="ui-list-main"><span className="ui-list-desc">{children}</span></span>
      </div>
      <GroupRow
        label={t('groupInfoMembers')}
        value={membersCount === null ? '—' : formatCount(membersCount, language)}
        onClick={onOpenMembers}
      />
      <GroupRow label={t('groupInfoTopics')} value={formatCount(topicsCount, language)} />
      {createdAt && (
        <GroupRow
          label={t('createdOn')}
          value={new Date(createdAt).toLocaleDateString(language, { day: '2-digit', month: '2-digit', year: 'numeric' })}
        />
      )}
    </div>
  );
}

/**
 * The group's information, as Settings opens an account: who the group is, what it is, then the things a person does
 * with it, and leaving as the last group.
 */
export function GroupInfoScreen({ avatar, color, name, membersCount, topicsCount, description, createdAt, canManageMembers, canLeave, onOpenMembers, onOpenRules, onShare, onLeave }: {
  /** The group's picture, as the page draws it (flag, emoji or initial). */
  avatar: React.ReactNode;
  color: string;
  name: string;
  membersCount: number | null;
  topicsCount: number;
  description: React.ReactNode;
  createdAt: string | null;
  canManageMembers: boolean;
  canLeave: boolean;
  onOpenMembers: () => void;
  onOpenRules: () => void;
  onShare: () => void;
  onLeave: () => void;
}) {
  const { t, language } = useLanguage();
  const figures = [
    membersCount === null ? null : (membersCount === 1 ? t('groupMembersOne') : t('groupMembersMany')).replace('{count}', formatCount(membersCount, language)),
    (topicsCount === 1 ? t('groupTopicsOne') : t('groupTopicsMany')).replace('{count}', formatCount(topicsCount, language)),
  ].filter(Boolean).join(' · ');

  return (
    <div className="ui-list-page" data-testid="group-info">
      <section className="ui-card">
        <div className="ui-list-row">
          <span
            className="settings-avatar flex items-center justify-center text-xl font-bold text-accent-foreground"
            style={{ backgroundColor: color }}
          >
            {avatar}
          </span>
          <span className="ui-list-main">
            <span className="ui-list-title settings-name">{name}</span>
            <span className="ui-list-desc">{figures}</span>
          </span>
        </div>
      </section>

      <section>
        <h2 className="ui-list-heading">{t('aboutTheCommunity')}</h2>
        <GroupAboutCard membersCount={membersCount} topicsCount={topicsCount} createdAt={createdAt} onOpenMembers={canManageMembers ? onOpenMembers : undefined}>
          {description}
        </GroupAboutCard>
      </section>

      <section>
        <h2 className="ui-list-heading">{t('community')}</h2>
        <div className="ui-card">
          <GroupRow icon={Shield} label={t('viewGroupRules')} onClick={onOpenRules} />
          <GroupRow icon={Share2} label={t('groupShare')} onClick={onShare} />
          {canManageMembers && <GroupRow icon={Users} label={t('manageMembers')} onClick={onOpenMembers} />}
        </div>
      </section>

      {canLeave && (
        <section>
          <h2 className="ui-list-heading">{t('dangerZone')}</h2>
          <div className="ui-card">
            <GroupRow icon={UserMinus} label={t('leaveGroupBtn')} onClick={onLeave} />
          </div>
        </section>
      )}
    </div>
  );
}

export interface GroupMemberRow {
  id?: string;
  user_id: string;
  joined_at?: string | null;
  profile?: { full_name?: string | null; avatar_url?: string | null } | null;
}

/** The rows a member list shows while it is on the way: the same picture, two lines and control as the real ones. */
function MemberRowsSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label}>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="ui-list-row">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <span className="ui-list-main">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3 w-28 max-w-full" />
          </span>
          <Skeleton className="h-[38px] w-[38px] shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** The group's members, one row each — a person opens their profile, and whoever manages the group can remove them. */
export function GroupMembersScreen({ members, loading, loadingMore, hasMore, creatorId, viewerId, onOpenProfile, onRemove, onMore }: {
  members: GroupMemberRow[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  creatorId: string | null;
  viewerId: string | null;
  onOpenProfile: (userId: string) => void;
  onRemove: (userId: string, name: string) => void;
  onMore: () => void;
}) {
  const { t, language } = useLanguage();
  return (
    <div className="ui-list-page" data-testid="group-members">
      <p className="ui-row-desc mx-1 mb-0">{t('manageAndRemoveParticipants')}</p>
      <div className="ui-card">
        {loading ? (
          <MemberRowsSkeleton label={t('loadingMembers')} />
        ) : members.length === 0 ? (
          <div className="ui-list-row">
            <span className="ui-list-main"><span className="ui-list-desc">{t('noOtherMemberFound')}</span></span>
          </div>
        ) : (
          members.map((member) => {
            const name = member.profile?.full_name || t('groupMemberFallback') || 'Membro';
            const isCreator = member.user_id === creatorId;
            return (
              <div key={member.id || member.user_id} className="ui-list-row">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                  onClick={() => { if (member.user_id) onOpenProfile(member.user_id); }}
                >
                  <span className="ui-row-thumb ui-row-thumb--round shrink-0">
                    <Avatar src={member.profile?.avatar_url} alt={name} userId={member.user_id} className="h-full w-full" />
                  </span>
                  <span className="ui-list-main">
                    <span className="ui-list-title">
                      {name}
                      {isCreator && <span className="ui-chip ui-chip--sm ui-chip--accent ml-2 align-middle">{t('creator')}</span>}
                    </span>
                    {member.joined_at && (
                      <span className="ui-list-desc">
                        {(t('groupMemberSince') || 'Membro desde {date}').replace('{date}', new Date(member.joined_at).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' }))}
                      </span>
                    )}
                  </span>
                </button>
                {!isCreator && member.user_id !== viewerId && (
                  <button
                    type="button"
                    className="ui-control"
                    title={t('removeMemberFromGroup')}
                    aria-label={`${t('removeMemberFromGroup')}: ${name}`}
                    onClick={() => onRemove(member.user_id, name)}
                  >
                    <UserX size={18} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
      {/* The next page starts after the members listed now, so a member removed from this list moves the offset with it. */}
      {!loading && hasMore && (
        <button type="button" className="ui-pill ui-pill--keep-label w-full" onClick={onMore} disabled={loadingMore}>
          {loadingMore && <Loader2 size={14} className="animate-spin shrink-0" />}
          {t('seeMore') || 'Ver mais'}
        </button>
      )}
    </div>
  );
}

const RULES = [
  { title: 'mutualRespect', body: 'ruleRespectBody' },
  { title: 'noSpamSelfPromotion', body: 'ruleSpamBody' },
  { title: 'helpAndSharing', body: 'ruleHelpBody' },
  { title: 'relevantTopics', body: 'ruleRelevantBody' },
] as const;

/** The four rules of the group, numbered, each with what it asks. */
export function GroupRulesScreen() {
  const { t } = useLanguage();
  return (
    <div className="ui-list-page" data-testid="group-rules">
      <p className="ui-row-desc mx-1 mb-0">{t('guidelinesGoodConduct')}</p>
      <div className="ui-card">
        {RULES.map((rule, index) => (
          <div key={rule.title} className="ui-list-row">
            <span className="ui-list-main">
              <span className="ui-list-title">{index + 1}. {t(rule.title)}</span>
              <span className="ui-list-desc">{t(rule.body)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
