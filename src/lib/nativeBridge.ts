/**
 * The seam between the web code and the phone.
 *
 * The site's bundle carries only this file: a bridge that is null, and listeners nobody calls.
 * The native app (src/native/, docs/mobile-app.md) installs its bridge from src/main.tsx before
 * the application loads, so by the time a screen asks — "open this link", "sign in with Apple",
 * "share this" — the answer is the phone's. Every call site keeps its web behaviour when the
 * bridge is null; nothing here imports a Capacitor module.
 *
 * Two things also travel the other way, from the phone to the screen: a path the OS asked the
 * app to open (a universal link, a notification tapped) and a version the Worker no longer
 * serves. Both are events with memory: a path that arrives before the router has mounted
 * waits for it, as does an update notice.
 */
/**
 * Where the session is kept, as supabase-js reads it (its SupportedStorage, written out here so this file names no
 * package: HIMMIH Ads and HIMMIH Business reach it through lib/permissionAsk.ts and carry no Supabase code).
 */
export interface NativeSessionStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
  isServer?: boolean;
}

export type NativePlatform = 'ios' | 'android';
export type NativeSignInProvider = 'apple' | 'google';

export interface NativeSignInResult {
  provider: NativeSignInProvider;
  /** The provider's OpenID identity token, which Supabase verifies (signInWithIdToken). */
  idToken: string;
  /** Apple only: the raw nonce whose hash the token carries. */
  nonce?: string;
}

export interface NativeShareData {
  title?: string;
  text?: string;
  url: string;
}

/** What the phone says about showing this app's notifications; 'unknown' when it cannot say. */
export type NativePushPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

export interface NativePush {
  /**
   * Asks for permission if never asked, registers the device and tells the Worker it is this
   * member's. Idempotent per device and member: a refreshed session costs nothing. The session's
   * token is read through freshAccessToken (src/lib/freshAccessToken.ts), never handed in.
   */
  register(userId: string): Promise<void>;
  /** Tells the Worker this device no longer belongs to the member (sign-out, while the session still exists). */
  forget(): Promise<void>;
  /** The phone's permission as it stands, without asking (Settings › Notificações shows it). */
  permission(): Promise<NativePushPermission>;
}

/** Why a native sign-in did not end in a session. The screen shows nothing for a cancellation. */
export class NativeSignInError extends Error {
  constructor(readonly reason: 'cancelled' | 'no_token' | 'unavailable' | 'failed') {
    super(`native sign-in ${reason}`);
    this.name = 'NativeSignInError';
  }
}

export interface AppUpdateRequired {
  minVersion: string;
  storeUrl: string | null;
}

export interface NativeBridge {
  readonly platform: NativePlatform;
  /** The installed app's marketing version ("1.2.0"). */
  readonly appVersion: string;
  /** Where the session is kept: the phone's keychain / keystore (src/native/sessionStorage.ts). */
  readonly sessionStorage: NativeSessionStorage;
  /** Which native sign-ins this build on this platform can offer (src/native/auth.ts). */
  readonly signInProviders: readonly NativeSignInProvider[];
  /** The first screen has painted: the launch screen may go. */
  firstPaint(): void;
  /**
   * Hides or restores the system status bar (battery, network, clock). Used by Shorts so the
   * video can fill the phone edge-to-edge without OS chrome over the canvas.
   */
  setStatusBarHidden(hidden: boolean): void;
  /** Opens a web address in the phone's in-app browser sheet. */
  openUrl(href: string): Promise<void>;
  /** The phone's share sheet; false when the person dismissed it or the phone has none. */
  share(data: NativeShareData): Promise<boolean>;
  signIn(provider: NativeSignInProvider): Promise<NativeSignInResult>;
  readonly push: NativePush;
}

let bridge: NativeBridge | null = null;

export function installNativeBridge(next: NativeBridge): void {
  bridge = next;
}

/** The phone, or null on the web and in a browser preview of the app bundle. */
export function nativeBridge(): NativeBridge | null {
  return bridge;
}

/** Test seam. */
export function resetNativeBridge(): void {
  bridge = null;
  pendingPath = null;
  updateRequired = null;
  openPathListeners.clear();
  updateListeners.clear();
}

// ── From the phone to the screen ──────────────────────────────────────────────────────────

type Listener<T> = (value: T) => void;

const openPathListeners = new Set<Listener<string>>();
let pendingPath: string | null = null;

/** A path of the platform the OS asked the app to open ("/post/123"). Kept until a router listens. */
export function emitOpenPath(path: string): void {
  if (openPathListeners.size === 0) {
    pendingPath = path;
    return;
  }
  for (const listener of openPathListeners) listener(path);
}

export function onOpenPath(listener: Listener<string>): () => void {
  openPathListeners.add(listener);
  if (pendingPath !== null) {
    const path = pendingPath;
    pendingPath = null;
    listener(path);
  }
  return () => {
    openPathListeners.delete(listener);
  };
}

const updateListeners = new Set<Listener<AppUpdateRequired>>();
let updateRequired: AppUpdateRequired | null = null;

/** The Worker no longer serves this version of the app (src/native/version.ts). Remembered. */
export function emitUpdateRequired(info: AppUpdateRequired): void {
  updateRequired = info;
  for (const listener of updateListeners) listener(info);
}

export function onUpdateRequired(listener: Listener<AppUpdateRequired>): () => void {
  updateListeners.add(listener);
  if (updateRequired) listener(updateRequired);
  return () => {
    updateListeners.delete(listener);
  };
}
