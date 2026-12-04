import { mediaSrc } from '../../lib/platform';

/**
 * Frosted wash that fills leftover bands when media is fitted with `contain` and never
 * upscaled past natural size (stories card, Shorts canvas, feed photos). Same recipe as
 * `StoryEndSlide`'s backdrop: oversized cover + heavy blur so soft blur edges never leave
 * a black rim inside the card — the wash reaches the card's own rounded delimitations.
 *
 * Always the bottom layer of its frame (`z-0`, clipped): the sharp media and every chrome
 * row (avatar, name, captions, actions) must paint above it — never the other way around.
 */
export function ReflectiveMediaWash({ src }: { src: string | null | undefined }) {
  const safe = mediaSrc(typeof src === 'string' ? src : null);
  if (!safe) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 isolate overflow-hidden"
      aria-hidden="true"
      data-testid="reflective-media-wash-root"
    >
      <img
        src={safe}
        alt=""
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        data-testid="reflective-media-wash"
        className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%] max-w-none object-cover brightness-[0.62] saturate-125 blur-[48px]"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/20 via-black/10 to-black/60"
        aria-hidden="true"
      />
    </div>
  );
}
