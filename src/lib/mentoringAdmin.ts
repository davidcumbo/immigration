import { supabase } from './supabase';
import { isWireInstant, isWireInteger, isWireRecord, isWireStringOrNull, wireOneOf, wireShapeError } from './schedulingWire';

/**
 * The face-to-face (video) switch of the console (migration 20261017140000). Off stops everything
 * video at once — new video bookings, rooms being prepared, the Entrar button and the call itself —
 * with no deploy. On spends the platform's money, so it takes the security code; the code is set
 * (and rotated) with the platform's generic admin_set_security_code, under this key. Beside it, the
 * video provider's health as the Worker last recorded it (migration 20261017160000).
 */
export const MENTORING_VIDEO_KEY = 'mentoring_video_bookings';

/** 'ok', or the provider refusing the platform's credentials (auth_error) or its app and presets (config_error). */
export type ProviderHealthCode = 'ok' | 'auth_error' | 'config_error';
const PROVIDER_HEALTH_CODES: readonly ProviderHealthCode[] = ['ok', 'auth_error', 'config_error'];

export interface ProviderHealth {
  ok: boolean;
  code: ProviderHealthCode;
  /** Since when the provider has been working, or refusing. */
  since: string;
  /** When the Worker last recorded a change. */
  checkedAt: string;
}

export interface MentoringVideoState {
  enabled: boolean;
  hasCode: boolean;
  /** Businesses a pilot limits video to; 0 means every business. */
  pilotBusinesses: number;
  updatedAt: string | null;
  updatedByName: string | null;
  /** Null until the Worker first records it (or from a database before 20261017160000). */
  providerHealth: ProviderHealth | null;
}

function parseProviderHealth(raw: unknown): ProviderHealth | null {
  const name = 'parseMentoringVideoState';
  if (raw === null || raw === undefined) return null;
  if (!isWireRecord(raw)) throw wireShapeError(name, 'provider_health');
  const { ok, code: rawCode, since, checked_at: checkedAt } = raw;
  const code = wireOneOf(PROVIDER_HEALTH_CODES, rawCode);
  if (!code || typeof ok !== 'boolean' || ok !== (code === 'ok')) throw wireShapeError(name, 'provider_health.code');
  if (!isWireInstant(since)) throw wireShapeError(name, 'provider_health.since');
  if (!isWireInstant(checkedAt)) throw wireShapeError(name, 'provider_health.checked_at');
  return { ok, code, since, checkedAt };
}

/** Why the database said no, as an i18n key. */
export type MentoringVideoRefusal = 'adminCodeLocked' | 'adminNoCodeSet' | 'adminInvalidCode' | 'adminCodeTooShort'
  | 'adminInvalidCurrentCode' | 'adminModerationError';

const REFUSALS: Record<string, MentoringVideoRefusal> = {
  locked: 'adminCodeLocked',
  no_code: 'adminNoCodeSet',
  invalid_code: 'adminInvalidCode',
  too_short: 'adminCodeTooShort',
  invalid_current_code: 'adminInvalidCurrentCode',
};

export function parseMentoringVideoState(raw: unknown): MentoringVideoState {
  const name = 'parseMentoringVideoState';
  if (!isWireRecord(raw)) throw wireShapeError(name, 'row');
  const { enabled, has_code: hasCode, pilot_businesses: pilot, updated_at: updatedAt, updated_by_name: updatedByName } = raw;
  if (typeof enabled !== 'boolean') throw wireShapeError(name, 'enabled');
  if (typeof hasCode !== 'boolean') throw wireShapeError(name, 'has_code');
  if (!isWireInteger(pilot) || pilot < 0) throw wireShapeError(name, 'pilot_businesses');
  if (!isWireStringOrNull(updatedAt)) throw wireShapeError(name, 'updated_at');
  if (!isWireStringOrNull(updatedByName)) throw wireShapeError(name, 'updated_by_name');
  return { enabled, hasCode, pilotBusinesses: pilot, updatedAt, updatedByName, providerHealth: parseProviderHealth(raw.provider_health) };
}

/** `{ok: true}` or the refusal's i18n key; anything else is a contract bug. */
export function parseSwitchAnswer(raw: unknown): MentoringVideoRefusal | null {
  if (!isWireRecord(raw) || typeof raw.ok !== 'boolean') throw wireShapeError('parseSwitchAnswer', 'ok');
  if (raw.ok) return null;
  return (typeof raw.reason === 'string' && REFUSALS[raw.reason]) || 'adminModerationError';
}

export async function fetchMentoringVideoState(): Promise<MentoringVideoState> {
  const { data, error } = await supabase.rpc('admin_mentoring_video_state');
  if (error) throw error;
  return parseMentoringVideoState(data);
}

export async function setMentoringVideo(enabled: boolean, code: string | null): Promise<MentoringVideoRefusal | null> {
  const { data, error } = await supabase.rpc('admin_set_mentoring_video', { p_enabled: enabled, p_code: code });
  if (error) throw error;
  return parseSwitchAnswer(data);
}

export async function setMentoringVideoCode(newCode: string, currentCode: string | null): Promise<MentoringVideoRefusal | null> {
  const { data, error } = await supabase.rpc('admin_set_security_code', {
    p_key: MENTORING_VIDEO_KEY, p_new_code: newCode, p_current_code: currentCode,
  });
  if (error) throw error;
  return parseSwitchAnswer(data);
}
