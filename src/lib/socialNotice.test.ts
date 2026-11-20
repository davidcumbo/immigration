import { describe, expect, it } from 'vitest';
import { formatRetryAfterSeconds, describeSocialNotice, WorkerApiError } from './socialApi';

describe('formatRetryAfterSeconds', () => {
  it('speaks hours and minutes instead of raw seconds', () => {
    expect(formatRetryAfterSeconds(3600)).toBe('1 hora');
    expect(formatRetryAfterSeconds(7200)).toBe('2 horas');
    expect(formatRetryAfterSeconds(90)).toBe('2 minutos');
    expect(formatRetryAfterSeconds(12)).toBe('1 minuto');
    expect(formatRetryAfterSeconds(61)).toBe('2 minutos');
  });
});

describe('describeSocialNotice', () => {
  it('builds a glass rate-limit notice', () => {
    const err = new WorkerApiError('slow down', 429, 'RATE_LIMITED', 3600);
    const notice = describeSocialNotice(err, 'fallback', 'locked');
    expect(notice.title).toBe('Não pode usar isto agora');
    expect(notice.message).toContain('1 hora');
    expect(notice.message).toContain('proteger a comunidade');
  });
});
