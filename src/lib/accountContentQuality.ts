/**
 * Settings › Qualidade dos conteúdos follows the account, the way the look does.
 *
 * The phone still remembers the switches (dataUsage.ts) so they apply before the profile
 * arrives. The account (profiles.content_quality) is what another phone receives at sign-in.
 * A value this code cannot read is ignored whole, never half-applied and never written back.
 */
import { supabase } from './supabase';
import {
  autoDataManage, dataSaverChosen, hdrPresentationOff, setAutoDataManage, setDataSaver, setHdrPresentationOff, setUploadHighQuality,
  subscribeDataUsage, uploadHighQuality,
} from './dataUsage';

export interface AccountContentQuality {
  less_mobile_data: boolean;
  high_upload: boolean;
  hdr_off: boolean;
  /** Missing on an older account means on. */
  auto_manage: boolean;
}

const KEYS = ['less_mobile_data', 'high_upload', 'hdr_off', 'auto_manage'] as const;

/** The account's value, completed with the defaults — or null when it is absent or not the database's shape. */
export function parseAccountContentQuality(value: unknown): AccountContentQuality | null {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !KEYS.includes(key as typeof KEYS[number]))) return null;
  if (KEYS.some((key) => record[key] !== undefined && typeof record[key] !== 'boolean')) return null;
  return {
    less_mobile_data: record.less_mobile_data === true,
    high_upload: record.high_upload === true,
    hdr_off: record.hdr_off === true,
    auto_manage: record.auto_manage !== false,
  };
}

/** What this phone has chosen. The browser's own Save-Data hint is not part of the account. */
export function deviceContentQuality(): AccountContentQuality {
  return {
    less_mobile_data: dataSaverChosen(),
    high_upload: uploadHighQuality(),
    hdr_off: hdrPresentationOff(),
    auto_manage: autoDataManage(),
  };
}

export function isDefaultContentQuality(prefs: AccountContentQuality): boolean {
  return !prefs.less_mobile_data && !prefs.high_upload && !prefs.hdr_off && prefs.auto_manage !== false;
}

const keyOf = (prefs: AccountContentQuality) =>
  `${prefs.less_mobile_data ? 1 : 0}${prefs.high_upload ? 1 : 0}${prefs.hdr_off ? 1 : 0}${prefs.auto_manage === false ? 0 : 1}`;

let onAccount: string | null = null;

/** Applies the account's choices on this phone. Does not save them back. */
export function adoptAccountContentQuality(prefs: AccountContentQuality): void {
  onAccount = keyOf(prefs);
  if (dataSaverChosen() !== prefs.less_mobile_data) setDataSaver(prefs.less_mobile_data);
  if (uploadHighQuality() !== prefs.high_upload) setUploadHighQuality(prefs.high_upload);
  if (hdrPresentationOff() !== prefs.hdr_off) setHdrPresentationOff(prefs.hdr_off);
  if (autoDataManage() !== (prefs.auto_manage !== false)) setAutoDataManage(prefs.auto_manage !== false);
}

export function markAccountContentQuality(prefs: AccountContentQuality): void {
  onAccount = keyOf(prefs);
}

/**
 * The account's value when a session starts. Returns this phone's choices only when the
 * account has never saved any and this phone's are not the defaults.
 */
export function settleAccountContentQuality(accountValue: unknown): AccountContentQuality | null {
  if (accountValue != null) {
    const fromAccount = parseAccountContentQuality(accountValue);
    if (fromAccount) adoptAccountContentQuality(fromAccount);
    else markAccountContentQuality(deviceContentQuality());
    return null;
  }
  const device = deviceContentQuality();
  markAccountContentQuality(device);
  return isDefaultContentQuality(device) ? null : device;
}

/** How long after the member's last change the choices are saved: one write for a run of changes. */
export const CONTENT_QUALITY_SAVE_AFTER_MS = 700;

export function onContentQualityPicked(save: (prefs: AccountContentQuality) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = subscribeDataUsage(() => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const now = deviceContentQuality();
      const key = keyOf(now);
      if (key === onAccount) return;
      onAccount = key;
      save(now);
    }, CONTENT_QUALITY_SAVE_AFTER_MS);
  });
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    stop();
  };
}

/** Writes the booleans to the signed-in account. A failed save is retried by the next change. */
export function saveAccountContentQuality(prefs: AccountContentQuality): void {
  const body: AccountContentQuality = {
    less_mobile_data: prefs.less_mobile_data === true,
    high_upload: prefs.high_upload === true,
    hdr_off: prefs.hdr_off === true,
    auto_manage: prefs.auto_manage !== false,
  };
  void supabase.rpc('account_set_content_quality', { p_prefs: body }).then(({ error }) => {
    if (error) console.debug('Could not save content quality to the account');
  });
}

export function resetAccountContentQualityForTests(): void {
  onAccount = null;
}
