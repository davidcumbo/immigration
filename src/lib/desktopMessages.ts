import type { NavigateFunction } from 'react-router-dom';

export const DESKTOP_MESSAGES_EVENT = 'himmih:desktop-messages';

export interface DesktopMessagesRequest {
  target: string;
}

export function isDesktopMessagesViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(min-width: 768px)').matches ?? window.innerWidth >= 768;
}

export function getSameOriginMessagesTarget(href: string, origin: string): string | null {
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || url.pathname !== '/messages') return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

export function requestDesktopMessages(target = '/messages'): boolean {
  if (!isDesktopMessagesViewport()) return false;
  window.dispatchEvent(new CustomEvent<DesktopMessagesRequest>(DESKTOP_MESSAGES_EVENT, {
    detail: { target },
  }));
  return true;
}

export function openMessages(navigate: NavigateFunction, target = '/messages'): void {
  if (!requestDesktopMessages(target)) navigate(target);
}
