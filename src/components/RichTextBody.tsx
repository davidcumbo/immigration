import React from 'react';
import { Link } from 'react-router-dom';
import type { CommentMentionRef } from '../lib/commentMentions';
import { blogArticlePath, type BlogMentionRef } from '../lib/blogMentions';
import { hashtagSearchPath, richTextSegments } from '../lib/textHighlights';
import { cn } from '../lib/utils';

/**
 * Plain-text body with @people (blue), &blog articles (green), and #hashtags (pink).
 * Used by comments, group chat, and Short captions.
 */
export function RichTextBody({
  text,
  mentions,
  blogMentions,
  className,
  mentionClassName = 'text-mention hover:underline',
  blogClassName = 'text-blog-mention hover:underline',
  onMentionClick,
}: {
  text: string;
  mentions?: CommentMentionRef[];
  blogMentions?: BlogMentionRef[];
  className?: string;
  mentionClassName?: string;
  blogClassName?: string;
  onMentionClick?: () => void;
}) {
  const segments = richTextSegments(text, mentions ?? [], blogMentions ?? []);
  return (
    <span className={cn('break-words whitespace-pre-wrap', className)}>
      {segments.map((seg, i) => {
        if (seg.kind === 'mention') {
          return (
            <Link
              key={`m-${i}`}
              to={`/profile/${seg.userId}`}
              onClick={onMentionClick}
              className={mentionClassName}
            >
              {seg.value}
            </Link>
          );
        }
        if (seg.kind === 'blog') {
          return (
            <Link
              key={`b-${i}`}
              to={blogArticlePath(seg.slug)}
              onClick={onMentionClick}
              className={blogClassName}
              title={seg.title}
            >
              {seg.value}
            </Link>
          );
        }
        if (seg.kind === 'hashtag') {
          return (
            <Link
              key={`h-${i}`}
              to={hashtagSearchPath(seg.tag)}
              onClick={onMentionClick}
              className="text-hashtag"
            >
              {seg.value}
            </Link>
          );
        }
        return <React.Fragment key={`t-${i}`}>{seg.value}</React.Fragment>;
      })}
    </span>
  );
}
