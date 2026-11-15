import { describe, expect, it } from 'vitest';
import { mintClickId, withHimmihClickParam } from './clickId';

describe('clickId', () => {
  it('mints a long enough hex token', () => {
    const id = mintClickId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toBe(mintClickId());
  });

  it('appends himmih_click without dropping query or hash', () => {
    const out = withHimmihClickParam('https://escola.example/cursos?x=1#top', 'abcdef0123456789');
    expect(out).toContain('himmih_click=abcdef0123456789');
    expect(out).toContain('x=1');
    expect(out).toContain('#top');
  });

  it('leaves non-https alone', () => {
    expect(withHimmihClickParam('http://insecure.example/', 'abcdef0123456789')).toBe('http://insecure.example/');
  });
});
