import React, { useCallback, useState } from 'react';
import { ArrowDownToLine, ImageOff, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { mediaSrc } from '../../lib/platform';
import {
  chatMediaLqipUrl,
  hasChatMediaDownloaded,
  markChatMediaDownloaded,
} from '../../lib/chatMediaDownload';
import './chatLazyImage.css';

/**
 * Chat photo that does NOT auto-download. Shows a blurred LQIP (or a solid
 * scrim) with a centred download control; the full `/media/…` object is
 * requested only after THIS viewer taps, and only on this device.
 *
 * Own messages start revealed — the uploader already has the bytes locally
 * from the send path, and the sender should see their own photo.
 */
export function ChatLazyImage({
  src,
  isOwn = false,
  onOpen,
  className,
  maxHeightClass,
}: {
  src: string;
  isOwn?: boolean;
  onOpen?: () => void;
  className?: string;
  /** Optional override for the revealed <img> (DM uses max-h-80). */
  maxHeightClass?: string;
}) {
  const { t } = useLanguage();
  const already = isOwn || hasChatMediaDownloaded(src);
  const [requested, setRequested] = useState(already);
  const [ready, setReady] = useState(false);
  const [expired, setExpired] = useState(false);
  const [lqipFailed, setLqipFailed] = useState(false);
  const lqip = chatMediaLqipUrl(src);
  const busy = requested && !ready && !expired;

  const requestDownload = useCallback(() => {
    markChatMediaDownloaded(src);
    setRequested(true);
  }, [src]);

  if (expired) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-sm font-semibold text-muted-foreground">
        <ImageOff size={16} className="shrink-0" />
        <span>{t('groupImageExpired') || t('mediaAlt') || 'Image'}</span>
      </div>
    );
  }

  if (requested && ready) {
    // Always keep `imsg-lazy-media__full` (width-first Safari-safe sizing); callers may
    // only add extras (e.g. max-h-80). Replacing the class used to drop height:auto.
    const revealedClass = ['imsg-lazy-media__full', maxHeightClass].filter(Boolean).join(' ');
    return (
      <div className={className ? `imsg-lazy-media__full-wrap ${className}` : 'imsg-lazy-media__full-wrap'}>
        <img
          src={mediaSrc(src)}
          alt={t('mediaAlt') || t('sentAlt') || 'Image'}
          className={revealedClass}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.();
          }}
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      className={busy ? `imsg-lazy-media imsg-lazy-media--busy ${className || ''}` : `imsg-lazy-media ${className || ''}`}
      aria-label={t('downloadImage') || 'Download image'}
      aria-busy={busy || undefined}
      disabled={busy}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (busy || requested) return;
        requestDownload();
      }}
    >
      {lqip && !lqipFailed ? (
        <img
          src={mediaSrc(lqip)}
          alt=""
          aria-hidden="true"
          className="imsg-lazy-media__lqip"
          loading="lazy"
          decoding="async"
          onError={() => setLqipFailed(true)}
        />
      ) : (
        <span className="imsg-lazy-media__scrim" aria-hidden="true" />
      )}
      {/*
        Prefetch only after THIS viewer taps (or for own messages). The element
        stays hidden until load — the blur placeholder is what everyone else sees.
      */}
      {requested ? (
        <img
          src={mediaSrc(src)}
          alt=""
          aria-hidden="true"
          className="imsg-lazy-media__prefetch"
          onLoad={() => setReady(true)}
          onError={() => {
            setExpired(true);
            setRequested(false);
          }}
        />
      ) : null}
      <span className="imsg-lazy-media__dl" aria-hidden="true">
        {busy ? <Loader2 className="animate-spin" /> : <ArrowDownToLine />}
      </span>
    </button>
  );
}
