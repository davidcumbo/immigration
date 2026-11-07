import { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { externalVideoEmbedUrl, externalVideoStill } from '../../lib/externalVideo';
import { mediaSrc } from '../../lib/platform';

interface ExternalVideoPlayerProps {
  /** A validated id (lib/externalVideo): nothing else is ever put in the player's address. */
  videoId: string;
  title: string;
  /** Start playing at once — the viewer just chose this video (tapped it in a list). */
  autoplay?: boolean;
  className?: string;
}

/** How long the still waits for the player before giving way to it anyway. */
const REVEAL_DEADLINE_MS = 6000;

/**
 * An external video, without the embedded player's weight until it is wanted.
 *
 * Until play is pressed this is the video's still and the platform's own play button —
 * a few kilobytes, no third-party script, none of the video host's logo or title bar. Pressing play
 * creates the player in place, and it is shown only once it has painted: the still stays
 * underneath until then, so the box goes from picture to video and is never blank or white.
 *
 * `color-scheme: normal` on the frame: the app runs `color-scheme: dark`, and a browser
 * gives a frame whose page does not share the embedder's scheme an OPAQUE light backdrop —
 * the white flash. Matching the embedded page's scheme (light) keeps the frame transparent over black.
 */
export function ExternalVideoPlayer({ videoId, title, autoplay = false, className }: ExternalVideoPlayerProps) {
  const { t } = useLanguage();
  const [active, setActive] = useState(autoplay);
  const [shown, setShown] = useState(false);

  // Another video in the same place (the next one in the related list) starts afresh.
  useEffect(() => {
    setActive(autoplay);
    setShown(false);
  }, [videoId, autoplay]);

  // A player that never reports loading (a blocked frame, a slow network) is shown anyway,
  // so whatever the video host has to say — even "unavailable" — is never hidden behind the still.
  useEffect(() => {
    if (!active || shown) return undefined;
    const timer = window.setTimeout(() => setShown(true), REVEAL_DEADLINE_MS);
    return () => window.clearTimeout(timer);
  }, [active, shown]);

  // `ui-embed`: inside a dialog (the composer's preview, a video opened over a page) the player
  // keeps its own look — the glass rules of surface.css stop at it.
  return (
    <div className={cn('ui-embed relative aspect-video w-full overflow-hidden rounded-2xl bg-black', className)} data-testid="external-video-player">
      {!shown && (
        <img
          src={mediaSrc(externalVideoStill(videoId, 'hq'))}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}

      {active ? (
        <>
          {!shown && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/35" aria-hidden="true">
              <Loader2 size={34} className="animate-spin text-white" />
            </span>
          )}
          <iframe
            src={mediaSrc(externalVideoEmbedUrl(videoId, { autoplay: true }))}
            title={title}
            className={cn('absolute inset-0 h-full w-full border-0 transition-opacity duration-300', shown ? 'opacity-100' : 'opacity-0')}
            style={{ colorScheme: 'normal' }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => setShown(true)}
          />
        </>
      ) : (
        <button
          type="button"
          onClick={() => setActive(true)}
          aria-label={`${t('videoPlay') || 'Reproduzir vídeo'}: ${title}`}
          data-testid="external-video-play"
          className="group absolute inset-0 flex items-center justify-center !rounded-none bg-black/20 !p-0 transition-colors hover:bg-black/10"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-black transition-transform group-hover:scale-105 group-active:scale-95">
            <Play size={28} fill="currentColor" strokeWidth={0} className="ml-1" />
          </span>
        </button>
      )}
    </div>
  );
}

export default ExternalVideoPlayer;
