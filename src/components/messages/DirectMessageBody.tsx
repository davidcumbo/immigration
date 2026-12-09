import React from 'react';
import { useNavigate } from 'react-router-dom';
import { RichTextBody } from '../RichTextBody';
import { blogMentionsFromPlainText, type BlogMentionRef } from '../../lib/blogMentions';
import { siteOrigin } from '../../lib/platform';
import {
  parseForwardedMessage,
  parseSolePostShare,
  splitPostShareLinks,
} from '../../lib/messageShareLinks';
import { cn } from '../../lib/utils';

/**
 * Direct-message text: platform post shares are tappable; forwarded bodies carry
 * the "Encaminhada" label above the content.
 */
export function DirectMessageBody({
  content,
  isOutgoing,
  forwardedLabel,
  postShareLabel,
  postShareTitle,
  blogTitleBySlug,
}: {
  content: string;
  isOutgoing: boolean;
  forwardedLabel: string;
  postShareLabel: string;
  postShareTitle: string;
  blogTitleBySlug?: Map<string, string>;
}) {
  const navigate = useNavigate();
  const origin = siteOrigin();
  const { forwarded, body } = parseForwardedMessage(content);
  const solePost = parseSolePostShare(body, origin);
  const blogMentions = blogMentionsFromPlainText(body, blogTitleBySlug);

  const openPost = (href: string, event: React.MouseEvent) => {
    event.stopPropagation();
    navigate(href);
  };

  return (
    <div className="imsg-bubble-body min-w-0">
      {forwarded && <span className="imsg-forwarded">{forwardedLabel}</span>}
      {solePost ? (
        <button
          type="button"
          className="imsg-postshare"
          onClick={(event) => openPost(solePost.href, event)}
        >
          <span className="imsg-postshare-kicker">{postShareLabel}</span>
          <span className="imsg-postshare-title">{postShareTitle}</span>
        </button>
      ) : (
        <p className="select-none whitespace-pre-wrap break-words">
          {body.split(/(EDXIMMIG-USR-[A-Z0-9]+)/g).map((part: string, i: number) =>
            part.match(/^EDXIMMIG-USR-[A-Z0-9]+$/) ? (
              <button
                key={i}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(`/profile-redirect/${encodeURIComponent(part)}`);
                }}
                className="imsg-link font-semibold"
              >
                {part}
              </button>
            ) : (
              <MessageTextPart
                key={i}
                text={part}
                origin={origin}
                blogMentions={blogMentions}
                isOutgoing={isOutgoing}
                onOpenPost={openPost}
              />
            ),
          )}
        </p>
      )}
    </div>
  );
}

function MessageTextPart({
  text,
  origin,
  blogMentions,
  isOutgoing,
  onOpenPost,
}: {
  text: string;
  origin: string;
  blogMentions?: BlogMentionRef[];
  isOutgoing: boolean;
  onOpenPost: (href: string, event: React.MouseEvent) => void;
}) {
  const parts = splitPostShareLinks(text, origin);
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind === 'post') {
          return (
            <button
              key={i}
              type="button"
              onClick={(event) => onOpenPost(part.href, event)}
              className={cn('imsg-link font-semibold break-all text-left')}
            >
              {part.value}
            </button>
          );
        }
        return (
          <RichTextBody
            key={i}
            text={part.value}
            blogMentions={blogMentions}
            className={isOutgoing ? undefined : undefined}
          />
        );
      })}
    </>
  );
}

/** Inbox preview strip: hide the forward marker and shorten a sole post URL. */
export function messagePreviewText(
  content: string | null | undefined,
  opts: { forwardedLabel: string; postShareLabel: string },
): string {
  const { forwarded, body } = parseForwardedMessage(content || '');
  const sole = parseSolePostShare(body, siteOrigin());
  const core = sole ? opts.postShareLabel : body.trim();
  if (forwarded) {
    return core ? `${opts.forwardedLabel}: ${core}` : opts.forwardedLabel;
  }
  return core;
}
