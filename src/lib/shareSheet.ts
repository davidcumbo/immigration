import { nativeBridge, type NativeShareData } from './nativeBridge';

/**
 * The share sheet this screen has: the phone's (src/native/links.ts) in the native app, the
 * browser's otherwise; 'unavailable' when there is none, which is when the caller copies the
 * link instead. A sheet the person dismissed is 'dismissed' — never an error.
 */
export async function shareSheet(data: NativeShareData): Promise<'shared' | 'dismissed' | 'unavailable'> {
  const bridge = nativeBridge();
  if (bridge) return (await bridge.share(data)) ? 'shared' : 'dismissed';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch {
      return 'dismissed';
    }
  }
  return 'unavailable';
}
