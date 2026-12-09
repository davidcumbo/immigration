import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Group sends publish to the room shard (sockets that have the chat open).
 * They must not bump every member's messages unread pulse the way DMs do —
 * closed members stay light until they open the room (or get a mention
 * notification).
 */
describe('group messages do not process closed members', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'worker/index.ts'), 'utf8');

  it('the group-message route never calls dropReceiverPulse', () => {
    const begin = source.indexOf('async function handleGroupMessageCreate');
    expect(begin, 'handleGroupMessageCreate not found').toBeGreaterThanOrEqual(0);
    // Next top-level section after the handler.
    const endMarker = source.indexOf('\n// --- AI usage gating', begin);
    const slice = endMarker > begin ? source.slice(begin, endMarker) : source.slice(begin, begin + 8000);
    expect(slice).toContain('announceChatRow');
    expect(slice).not.toMatch(/dropReceiverPulse\s*\(/);
  });

  it('group announce targets the group room, not a per-receiver DM pulse', () => {
    expect(source).toMatch(/announceChatRow\(env,\s*token,\s*"messages",\s*row,\s*groupId\)/);
  });
});
