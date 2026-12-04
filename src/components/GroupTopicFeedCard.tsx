import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { topicListFill } from '../lib/topicPalette';
import { mediaSrc } from '../lib/platform';
import {
  groupTopicChatHref,
  markGroupTopicFeedSeen,
  type GroupTopicFeedCard as TopicCard,
} from '../lib/groupTopicFeed';
import { groupTopicFeedLabelKey } from '../lib/groupTopicFeedLabel';

interface GroupTopicFeedCardProps {
  topic: TopicCard;
  className?: string;
  priority?: boolean;
  viewerId?: string;
}

/**
 * One group theme in the Home Feed: a short coloured face with the topic name
 * in the centre, optional mutual-companion faces under it, and the group name
 * + access CTA on one row. Eyebrow follows ranking (featured / trending / suggested).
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

  useEffect(() => {
    if (viewerId) markGroupTopicFeedSeen(viewerId);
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
      className={cn('mb-4', className)}
    >
      <Link
        to={groupTopicChatHref(topic)}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        aria-label={`${topic.name}${topic.group_name ? ` — ${topic.group_name}` : ''}`}
      >
        <div
          className="overflow-hidden rounded-sm border border-border px-3 py-3 text-center sm:px-4 sm:py-3.5"
          style={{ backgroundColor: fill.background, color: fill.color }}
        >
          <p className="text-[0.65rem] font-bold uppercase tracking-wide opacity-75 sm:text-xs">
            {t(labelKey)}
          </p>
          <p className="mt-1 break-words text-2xl font-black leading-none tracking-tight sm:text-3xl">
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
        <div className="mt-2 flex items-center justify-center gap-3 px-0.5">
          {topic.group_name ? (
            <p className="min-w-0 truncate text-center text-sm font-semibold text-muted-foreground">
              {topic.group_name}
            </p>
          ) : null}
          <span
            className="inline-flex shrink-0 items-center justify-center rounded-sm px-3 py-1 text-sm font-black"
            style={{
              backgroundColor: fill.background,
              color: fill.color,
            }}
          >
            {t('groupTopicFeedAccess')}
          </span>
        </div>
      </Link>
    </motion.div>
  );
}
