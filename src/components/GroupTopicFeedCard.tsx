import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { topicListFill } from '../lib/topicPalette';
import { mediaSrc } from '../lib/platform';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import {
  groupTopicChatHref,
  markGroupTopicFeedSeen,
  type GroupTopicFeedCard as TopicCard,
} from '../lib/groupTopicFeed';
import { groupTopicFeedLabelKey } from '../lib/groupTopicFeedLabel';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';

interface GroupTopicFeedCardProps {
  topic: TopicCard;
  className?: string;
  priority?: boolean;
  viewerId?: string;
}

/** Same face order as community suggestion cards: flagcdn → banner → emoji → Users. */
function groupAvatarParts(topic: TopicCard): {
  imageUrl: string | undefined;
  flagCode: string | null;
  flagGlyph: string;
} {
  const flagCode = flagEmojiToCountryCode(topic.group_flag || '');
  const imageUrl = flagCode
    ? `https://flagcdn.com/w160/${flagCode}.png`
    : topic.group_flag
      ? undefined
      : (topic.group_banner_url ?? undefined);
  return { imageUrl, flagCode, flagGlyph: topic.group_flag || '' };
}

/**
 * One group theme in the Home Feed and Search: a short coloured face with the
 * group's avatar inside the top-left corner, the topic name centred, optional
 * mutual-companion faces, and the group name + access CTA on one full-width row.
 * Width matches PostCard / SearchDiscoveryRails — fill the column, never a chip.
 */
export function GroupTopicFeedCard({
  topic,
  className,
  priority = false,
  viewerId,
}: GroupTopicFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const { t } = useLanguage();
  const fill = topicListFill(topic.color);
  const labelKey = groupTopicFeedLabelKey(topic);
  const faces = topic.participant_avatars ?? [];
  const { imageUrl, flagCode, flagGlyph } = groupAvatarParts(topic);
  const [failedImage, setFailedImage] = useState<string>();

  useEffect(() => {
    if (!viewerId) return;
    markGroupTopicFeedSeen(viewerId);
    markSuggestionRailShown(viewerId, 'topics');
  }, [viewerId, topic.id]);

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('mb-4 w-full min-w-0', className)}
    >
      <Link
        to={groupTopicChatHref(topic)}
        className="block w-full min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        aria-label={`${topic.name}${topic.group_name ? ` — ${topic.group_name}` : ''}`}
      >
        <div
          className="relative w-full overflow-hidden rounded-sm border border-border px-3 pb-3 pt-3.5 text-center sm:px-4 sm:pb-3.5 sm:pt-4"
          style={{ backgroundColor: fill.background, color: fill.color }}
        >
          <span
            className="absolute left-2 top-2 z-[1] flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-surface-2 sm:h-10 sm:w-10"
            style={{ boxShadow: `0 0 0 2px ${fill.background}` }}
            aria-hidden="true"
          >
            {imageUrl && failedImage !== imageUrl ? (
              <img
                src={mediaSrc(imageUrl)}
                srcSet={flagCode ? `https://flagcdn.com/w320/${flagCode}.png 2x` : undefined}
                alt=""
                loading={priority ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : 'auto'}
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                onError={() => setFailedImage(imageUrl)}
              />
            ) : flagGlyph ? (
              <span className="max-w-full text-xl leading-none sm:text-2xl">{flagGlyph}</span>
            ) : (
              <Users size={20} className="text-muted-foreground" />
            )}
          </span>
          <p className="px-8 text-[0.65rem] font-bold uppercase tracking-wide opacity-75 sm:text-xs">
            {t(labelKey)}
          </p>
          <p className="mt-1 break-words px-6 text-2xl font-black leading-none tracking-tight sm:text-3xl">
            {topic.name}
          </p>
          {faces.length > 0 ? (
            <span
              className="mt-2.5 inline-flex items-center justify-center"
              aria-hidden="true"
            >
              {faces.map((src, index) => (
                <img
                  key={`${src}-${index}`}
                  src={mediaSrc(src)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className={cn(
                    'h-6 w-6 rounded-full object-cover',
                    index > 0 && '-ml-2',
                  )}
                  style={{ boxShadow: `0 0 0 2px ${fill.background}` }}
                />
              ))}
            </span>
          ) : null}
        </div>
        <div className="mt-2 flex w-full min-w-0 items-center justify-between gap-3 border-0 px-0.5 outline-none ring-0">
          {topic.group_name ? (
            <p className="min-w-0 truncate text-left text-sm font-semibold text-muted-foreground">
              {topic.group_name}
            </p>
          ) : (
            <span className="min-w-0" />
          )}
          {/* Same plain type as the group name — no pill, border or fill (owner 2026-12-04). */}
          <span className="shrink-0 border-0 bg-transparent p-0 text-sm font-semibold text-muted-foreground outline-none ring-0 shadow-none">
            {t('groupTopicFeedAccess')}
          </span>
        </div>
      </Link>
    </motion.div>
  );
}
