import { describe, expect, it } from 'vitest';
import { isTicketClaims, mintTicket, ticketEpoch, ticketSecrets, verifyTicket, type TicketClaims } from './ticket';

const SECRET = 'chat-hub-ticket-secret-with-at-least-32-chars';
const PREVIOUS = 'previous-chat-hub-ticket-secret-32-chars-long';
const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const GROUP = '00000000-0000-4000-8000-000000000001';
const NOW = 1_791_400_000;

const claims = (overrides: Partial<TicketClaims> = {}): TicketClaims => ({
  v: 1, aud: 'chat-ws', sub: USER, ch: `group:${GROUP}`, s: 3, n: 8, epoch: '1', iat: NOW, exp: NOW + 900, dual: false, ...overrides,
});

describe('chat tickets', () => {
  it('mints a two-part token the verifier accepts for the same epoch, inside its lifetime', async () => {
    const token = await mintTicket(claims(), SECRET);
    expect(token.split('.')).toHaveLength(2);
    expect(token).not.toContain(USER); // base64url, not plain text
    const verified = await verifyTicket(token, [SECRET], NOW + 10, '1');
    expect(verified).toEqual(claims());
  });

  it('refuses a forged signature, another secret, a tampered payload, an expired ticket and the wrong epoch', async () => {
    const token = await mintTicket(claims(), SECRET);
    expect(await verifyTicket(token, ['some-other-secret-that-is-32-characters!!'], NOW, '1')).toBeNull();
    expect(await verifyTicket(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), [SECRET], NOW, '1')).toBeNull();
    const [payload, signature] = token.split('.');
    expect(await verifyTicket(`${payload.slice(0, -2)}AA.${signature}`, [SECRET], NOW, '1')).toBeNull();
    expect(await verifyTicket(token, [SECRET], NOW + 900, '1')).toBeNull(); // exp is exclusive
    expect(await verifyTicket(token, [SECRET], NOW, '2')).toBeNull(); // epoch bumped: every ticket dies
    expect(await verifyTicket(token, [SECRET], NOW - 120, '1')).toBeNull(); // issued in the future
    expect(await verifyTicket(null, [SECRET], NOW, '1')).toBeNull();
    expect(await verifyTicket('x'.repeat(2_000), [SECRET], NOW, '1')).toBeNull();
    expect(await verifyTicket('nodot', [SECRET], NOW, '1')).toBeNull();
  });

  it('accepts the previous secret during rotation, and only secrets long enough to be secrets', async () => {
    const token = await mintTicket(claims(), PREVIOUS);
    expect(await verifyTicket(token, [SECRET, PREVIOUS], NOW, '1')).not.toBeNull();
    expect(await verifyTicket(token, [SECRET], NOW, '1')).toBeNull();
    expect(await verifyTicket(await mintTicket(claims(), 'short'), ['short'], NOW, '1')).toBeNull();
    expect(ticketSecrets({ CHAT_HUB_TICKET_SECRET: SECRET, CHAT_HUB_TICKET_SECRET_PREVIOUS: 'short' })).toEqual([SECRET]);
    expect(ticketSecrets({})).toEqual([]);
  });

  it('refuses claims outside the closed shape — a client can never name an object of its own', async () => {
    const bad = [
      claims({ ch: 'room:everyone' } as never), claims({ sub: 'me' }), claims({ s: 8, n: 8 }), claims({ n: 0 }),
      claims({ aud: 'media' as never }), claims({ v: 2 as never }), claims({ epoch: '' }), claims({ exp: NOW }),
    ];
    for (const c of bad) {
      expect(isTicketClaims(c), JSON.stringify(c)).toBe(false);
      expect(await verifyTicket(await mintTicket(c, SECRET), [SECRET], NOW, c.epoch || '1')).toBeNull();
    }
    expect(ticketEpoch({ CHAT_HUB_EPOCH: ' 7 ' })).toBe('7');
    expect(ticketEpoch({})).toBe('1');
    expect(ticketEpoch({ CHAT_HUB_EPOCH: 'x'.repeat(40) })).toBe('1');
  });
});
