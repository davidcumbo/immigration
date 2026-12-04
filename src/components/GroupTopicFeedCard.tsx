import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { topicListFill } from '../lib/topicPalette';
import {
  groupTopicChatHref,
  markGroupTopicFeedSeen,
  type GroupTopicFeedCard as TopicCard,
} from '../lib/groupTopicFeed';

interface GroupTopicFeedCardProps {
  topic: TopicCard;
  className?: string;
  priority?: boolean;
  viewerId?: string;
}

/**
 * One group theme in the Home Feed: the coloured face is the topic itself; the
 * group name sits under the card. The CTA opens the group chat on that topic.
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
        className="block overflow-hidden rounded-sm border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        style={{ backgroundColor: fill.background, color: fill.color }}
        aria-label={`${topic.name}${topic.group_name ? ` — ${topic.group_name}` : ''}`}
      >
        <div className="flex min-h-[7.5rem] flex-col justify-between gap-4 p-4 sm:min-h-[8.5rem] sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide opacity-80">
              {t('groupTopicFeedLabel')}
            </p>
            <p className="mt-1 break-words text-xl font-black leading-tight sm:text-2xl">
              {topic.name}
            </p>
          </div>
          <span
            className="inline-flex w-fit items-center justify-center rounded-sm px-3 py-1.5 text-sm font-black"
            style={{
              backgroundColor: fill.color,
              color: fill.background,
            }}
          >
            {t('groupTopicFeedAccess')}
          </span>
        </div>
      </Link>
      {topic.group_name ? (
        <p className="mt-2 px-0.5 text-sm font-semibold text-muted-foreground truncate">
          {topic.group_name}
        </p>
      ) : null}
    </motion.div>
  );
}
