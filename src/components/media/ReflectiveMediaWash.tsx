import { mediaSrc } from '../../lib/platform';

const WASH =
  'pointer-events-none absolute inset-0 h-full w-full scale-[1.35] object-cover blur-2xl brightness-[0.72] saturate-150';
const FROST =
  'pointer-events-none absolute inset-0 bg-black/30 backdrop-blur-md backdrop-saturate-150';

/**
 * Frosted wash that fills leftover bands when media is fitted with `contain` and never
 * upscaled past natural size (stories card, Shorts canvas, feed photos). Same look as
 * `ReflectivePhoto` — never a flat black letterbox inside the frame.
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
        className={WASH}
      />
      <div className={FROST} aria-hidden="true" />
    </div>
  );
}
