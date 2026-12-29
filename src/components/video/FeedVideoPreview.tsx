import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { externalVideoEmbedUrl, externalVideoStill } from '../../lib/externalVideo';
import { mediaSrc } from '../../lib/platform';

const PREVIEW_MS = 10_000;

/**
 * Feed face of a video post: the still, then a muted preview of at most 10 seconds
 * while the card is on screen. The full player stays behind a click.
 */
export function FeedVideoPreview({ videoId, title, priority }: { videoId: string; title: string; priority?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const node = host.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    let stop: number | undefined;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      if (!visible) {
        setPreview(false);
        if (stop) window.clearTimeout(stop);
        return;
      }
      setPreview(true);
      stop = window.setTimeout(() => setPreview(false), PREVIEW_MS);
    }, { threshold: 0.6 });
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (stop) window.clearTimeout(stop);
    };
  }, [videoId]);

  return (
    <div ref={host} className="w-full h-full bg-black overflow-hidden relative" data-testid="feed-video-preview">
      <img
        src={mediaSrc(externalVideoStill(videoId, 'hq'))}
        alt={title}
        className="w-full h-full object-cover opacity-80"
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
      />
      {preview && (
        <iframe
          src={mediaSrc(externalVideoEmbedUrl(videoId, { preview: true }))}
          title={title}
          className="absolute inset-0 h-full w-full border-0 pointer-events-none"
          allow="autoplay; encrypted-media"
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={-1}
        />
      )}
      <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none">
        <div className="w-14 h-14 rounded-full bg-accent text-accent-foreground flex items-center justify-center">
          <Play size={22} fill="currentColor" className="ml-1" />
        </div>
      </div>
    </div>
  );
}
