import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const SOURCE = readSource('src/components/ShareMenu.tsx');

describe('ShareMenu send-to companions', () => {
  it('keeps the liquid dialog surface', () => {
    expect(SOURCE).toContain('ui-liquid-dialog');
  });

  it('loads companions and accompanying through the existing list RPCs', () => {
    expect(SOURCE).toContain('fetchCompanions');
    expect(SOURCE).toContain('fetchAccompanying');
    expect(SOURCE).toContain('mergeShareRecipients');
    expect(SOURCE).not.toMatch(/supabase\.from\(/);
    expect(SOURCE).not.toMatch(/supabase\.rpc\(/);
  });

  it('More opens the searchable people panel', () => {
    expect(SOURCE).toContain("setPanel('more')");
    expect(SOURCE).toContain('filterShareRecipients');
    expect(SOURCE).toContain('shareSearchPlaceholder');
    expect(SOURCE).toContain('t(\'more\')');
  });

  it('sends the shared url as a direct message through the Worker', () => {
    expect(SOURCE).toContain('messageApi.sendDirect');
    expect(SOURCE).toContain('receiverId: person.id');
    expect(SOURCE).toContain('text: url');
  });

  it('keeps the external share targets for the vocabulary allowlist', () => {
    expect(SOURCE).toContain("name: 'WhatsApp'");
    expect(SOURCE).toContain("name: 'Facebook'");
    expect(SOURCE).toContain("name: 'Instagram'");
    expect(SOURCE).toContain("name: 'TikTok'");
    expect(SOURCE).toContain("name: 'LinkedIn'");
    expect(SOURCE).toContain("link.name === 'Instagram' || link.name === 'TikTok'");
  });
});
