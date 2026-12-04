import { useEffect, useState, useSyncExternalStore } from 'react';
import { dataSaverOn, subscribeDataUsage } from '../../lib/dataUsage';
import { mediaSrc } from '../../lib/platform';

/** The member's data-saver switch, including the browser's own Save-Data hint. */
export function useDataSaver(): boolean {
  return useSyncExternalStore(subscribeDataUsage, dataSaverOn, () => false);
}

/**
 * A feed photo. With data saver on, the address is not written onto the element until the
 * member taps it. The address still goes through the shared media check.
 */
export function HeldPhoto({ src, alt, className, eager = false }: {
  src: unknown;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const saver = useDataSaver();
  const safe = mediaSrc(typeof src === 'string' ? src : null);
  const [opened, setOpened] = useState(false);
  useEffect(() => { setOpened(false); }, [safe]);
  if (!safe) return null;
  if (saver && !opened) {
    return (
      <button
        type="button"
        className={className ? `${className} bg-surface` : 'h-full w-full bg-surface'}
        aria-label={alt}
        onClick={(event) => {
          event.stopPropagation();
          setOpened(true);
        }}
      />
    );
  }
  return (
    <img
      src={safe}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={eager && !saver ? 'eager' : 'lazy'}
      fetchPriority={eager && !saver ? 'high' : 'auto'}
      decoding="async"
      className={className}
    />
  );
}
