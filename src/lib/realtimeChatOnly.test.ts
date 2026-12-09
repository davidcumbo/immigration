import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Realtime is for chats only (owner's rule, 2026-10-05).
 *
 * Supabase Realtime authorises every database change once per subscriber on a single
 * thread, and caps concurrent connections per plan — it is the one tier of this platform
 * that does not grow with the database's compute size. A `postgres_changes` subscription
 * is therefore a budget item, and this test is the ledger:
 *
 *   - only a conversation screen may open one;
 *   - every INSERT/UPDATE subscription names a `filter`, so the database runs the table's
 *     row-level security for the one subscriber a row is for, not for every subscriber on
 *     the table (DELETE cannot be filtered — a deleted row has only its key left — and is
 *     allowed only where listed);
 *   - the badges, the notifications page, the compliance gate and the business page ride
 *     the precomputed unread counters instead (lib/unreadCounts.ts), and must not grow one back.
 *
 * Asserted on source text, like the rest of this suite: the project has no component
 * harness, and "which files open a channel" is a property of the code itself.
 */

const SRC = path.join(process.cwd(), 'src');

function walk(directory: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const relative = (file: string) => path.relative(process.cwd(), file).split(path.sep).join('/');

/** The conversation screens: the only places a Realtime subscription may live. */
const CHAT_SCREENS = new Set([
  'src/pages/MessagesPage.tsx',
  'src/pages/ChatGroupPage.tsx',
  'src/pages/AdminPage.tsx',
  'src/pages/Dashboard.tsx',
  'src/pages/DeactivatedPage.tsx',
]);

/** DELETE events cannot carry a filter; the one staff-only listener that needs them. */
const DELETE_ALLOWED = new Set(['src/pages/AdminPage.tsx']);

/**
 * Surfaces that used to hold a channel, and what each reads instead. Named so a regression
 * is loud: the badge/notification/compliance surfaces ride the pulse; the owner's
 * appointments moved to the Hub's agenda.
 */
const FORMER_SUBSCRIBERS: Record<string, RegExp> = {
  'src/hooks/useUnreadCounts.ts': /useUnreadCountsState|refreshUnreadCounts/,
  'src/pages/NotificationsPage.tsx': /useUnreadCountsState|patchUnreadCounts/,
  'src/components/ComplianceGate.tsx': /usePendingCompliance/,
  // The specialist's page, now their profile (2026-10-22): the agenda is read when it opens and
  // after each decision, never on a timer (services and scheduling v2).
  'src/pages/ProfilePage.tsx': /\/dashboard\?section=schedule/,
};

/** The pulse is the one scheduled read for these; a second timer against the badge tables is the poll this removed. */
const NO_OWN_TIMER = [
  'src/hooks/useUnreadCounts.ts',
  'src/pages/NotificationsPage.tsx',
  'src/components/ComplianceGate.tsx',
];

interface Binding {
  file: string;
  line: number;
  event: string;
  table: string;
  hasFilter: boolean;
}

/** Each `.on('postgres_changes', { ... })` with its event and whether a `filter:` is present. */
function bindingsIn(file: string): Binding[] {
  const source = readSource(file);
  const bindings: Binding[] = [];
  const pattern = /\.on\(\s*['"]postgres_changes['"]\s*,\s*\{([\s\S]*?)\}\s*,/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const options = match[1];
    const event = /event:\s*['"]([^'"]+)['"]/.exec(options)?.[1] ?? '?';
    const table = /table:\s*['"]([^'"]+)['"]/.exec(options)?.[1] ?? '?';
    bindings.push({
      file: relative(file),
      line: source.slice(0, match.index).split('\n').length,
      event,
      table,
      hasFilter: /\bfilter\s*:/.test(options),
    });
  }
  return bindings;
}

const files = walk(SRC);
const allBindings = files.flatMap(bindingsIn);

describe('Realtime is for chats only', () => {
  it('finds the subscriptions it is auditing (the regex is not silently matching nothing)', () => {
    expect(allBindings.length).toBeGreaterThanOrEqual(2);
  });

  it('a new message is not a postgres_changes subscription', () => {
    const messageTables = new Set(['messages', 'direct_messages', 'admin_user_messages']);
    const live = allBindings
      .filter((binding) => binding.event !== 'DELETE' && messageTables.has(binding.table))
      .map((binding) => `${binding.file}:${binding.line} ${binding.table} ${binding.event}`);
    expect(live, 'message inserts still on postgres_changes').toEqual([]);
  });

  it('only a conversation screen opens a postgres_changes subscription', () => {
    const outside = allBindings.filter((b) => !CHAT_SCREENS.has(b.file)).map((b) => `${b.file}:${b.line}`);
    expect(outside, 'postgres_changes outside the chat screens').toEqual([]);
  });

  it('only a conversation screen opens a channel at all', () => {
    const channelOpeners = files
      .filter((file) => /supabase\s*\.channel\(/.test(readSource(file)))
      .map(relative)
      .filter((file) => !CHAT_SCREENS.has(file) && file !== 'src/lib/chatBroadcast.ts' && file !== 'src/lib/notificationBroadcast.ts');
    expect(channelOpeners, 'supabase.channel() outside the chat screens').toEqual([]);
  });

  it('the private message channel is opened only by a conversation screen', () => {
    const callers = files
      .filter((file) => /openInsertChannel\(/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== 'src/lib/chatBroadcast.ts' && !CHAT_SCREENS.has(file));
    expect(callers, 'openInsertChannel outside the chat screens').toEqual([]);
    expect(readSource(path.join(process.cwd(), 'src/lib/chatBroadcast.ts'))).toMatch(/private:\s*true/);
    const notices = readSource(path.join(process.cwd(), 'src/lib/notificationBroadcast.ts'));
    expect(notices).toMatch(/private:\s*true/);
    expect(notices).toMatch(/user:\$\{userId\.toLowerCase\(\)\}:notifications/);
    expect(readSource(path.join(process.cwd(), 'src/App.tsx'))).toMatch(/openNotificationChannel\(/);
    expect(readSource(path.join(process.cwd(), 'src/pages/NotificationsPage.tsx'))).not.toMatch(/supabase\.channel\(/);
  });

  it('every INSERT/UPDATE/* subscription carries a filter', () => {
    const unfiltered = allBindings
      .filter((b) => b.event !== 'DELETE' && !b.hasFilter)
      .map((b) => `${b.file}:${b.line} (${b.event})`);
    expect(unfiltered, 'unfiltered subscriptions').toEqual([]);
  });

  it('DELETE (unfilterable) is listened to only where it is allowed', () => {
    const deletes = allBindings.filter((b) => b.event === 'DELETE' && !DELETE_ALLOWED.has(b.file)).map((b) => `${b.file}:${b.line}`);
    expect(deletes).toEqual([]);
  });

  it('the surfaces that gave up their channel stay off Realtime, and read what replaced it', () => {
    for (const [file, replacement] of Object.entries(FORMER_SUBSCRIBERS)) {
      const source = readSource(file);
      expect(source, `${file} must not open a channel`).not.toMatch(/\.channel\(/);
      // Quoted, so a comment that NAMES the event (to say not to use it) does not count.
      expect(source, `${file} must not subscribe to postgres_changes`).not.toMatch(/['"]postgres_changes['"]/);
      expect(source, `${file} must use its replacement`).toMatch(replacement);
    }
  });

  it('nothing polls the badge tables on its own timer', () => {
    for (const file of NO_OWN_TIMER) {
      expect(readSource(file), `${file} must not run its own interval`).not.toMatch(/setInterval/);
    }
  });
});

/**
 * The chat hub (lib/chatHub/): the WebSocket that replaces Realtime for served accounts is
 * budgeted the same way — one place constructs it, one place decides hub vs legacy, and the
 * hub's routes are called from nowhere else.
 */
describe('the chat hub is one socket in one place', () => {
  const HUB_CLIENT = 'src/lib/chatHub/hubClient.ts';
  const HUB_TRANSPORT = 'src/lib/chatHub/transport.ts';
  const HUB_API = 'src/lib/socialApi.ts';

  it('only hubClient.ts constructs a WebSocket', () => {
    const constructors = files
      .filter((file) => /new\s+(Impl|WebSocket)\s*\(/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== HUB_CLIENT);
    expect(constructors, 'new WebSocket( outside the hub client').toEqual([]);
    expect(readSource(path.join(process.cwd(), HUB_CLIENT))).toMatch(/new Impl\(options\.url, protocols\)/);
  });

  it('the hub routes are called only from the API module, and the transport is opened only by the chat screens', () => {
    const routeCallers = files
      .filter((file) => /['"`]\/api\/realtime\//.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== HUB_API);
    expect(routeCallers, '/api/realtime/ outside socialApi.ts').toEqual([]);
    const transportUsers = files
      .filter((file) => /openConversationChannel\(/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== HUB_TRANSPORT && !CHAT_SCREENS.has(file));
    expect(transportUsers, 'openConversationChannel outside the chat screens').toEqual([]);
  });

  it('the ticket travels in the subprotocol list, never in the socket URL', () => {
    const client = readSource(path.join(process.cwd(), HUB_CLIENT));
    expect(client).toMatch(/TICKET_PROTOCOL_PREFIX/);
    expect(client).not.toMatch(/[?&]ticket=/);
    expect(readSource(path.join(process.cwd(), HUB_TRANSPORT))).not.toMatch(/[?&]ticket=/);
  });
});

/**
 * Group / topic messages: heavy per-message work (subscribe, format, mention
 * hydrate, catch-up) runs only while ChatGroupPage for that group is mounted.
 * Closed members get mention notifications — never a live messages channel.
 */
describe('group messages process only while that chat is open', () => {
  const GROUP_PAGE = 'src/pages/ChatGroupPage.tsx';
  const BROADCAST = 'src/lib/chatBroadcast.ts';
  const HUB_TRANSPORT = 'src/lib/chatHub/transport.ts';
  const HUB_ROWS = 'src/lib/chatHub/rows.ts';

  it('groupBroadcastTopic is opened only from ChatGroupPage', () => {
    const callers = files
      .filter((file) => /groupBroadcastTopic\(/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== BROADCAST && file !== GROUP_PAGE);
    expect(callers, 'groupBroadcastTopic outside ChatGroupPage').toEqual([]);
  });

  it('hub kind: group is opened only from ChatGroupPage', () => {
    const callers = files
      .filter((file) => /kind:\s*['"]group['"]/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== HUB_TRANSPORT && file !== HUB_ROWS && file !== GROUP_PAGE);
    expect(callers, 'kind: group outside ChatGroupPage').toEqual([]);
  });

  it('appendGroupMessage / formatGroupMessage stay page-local', () => {
    const appenders = files
      .filter((file) => /\bappendGroupMessage\b/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== GROUP_PAGE && file !== HUB_ROWS);
    expect(appenders, 'appendGroupMessage outside ChatGroupPage').toEqual([]);
    const formatters = files
      .filter((file) => /\bformatGroupMessage\b/.test(readSource(file)))
      .map(relative)
      .filter((file) => file !== GROUP_PAGE);
    expect(formatters, 'formatGroupMessage outside ChatGroupPage').toEqual([]);
  });

  it('MessagesPage inbox never joins a group topic', () => {
    const messages = readSource('src/pages/MessagesPage.tsx');
    expect(messages).not.toMatch(/groupBroadcastTopic\(/);
    expect(messages).not.toMatch(/kind:\s*['"]group['"]/);
    expect(messages).not.toMatch(/appendGroupMessage/);
  });

  it('the open page tears the group channels down on leave', () => {
    const page = readSource(GROUP_PAGE);
    expect(page).toMatch(/hub\?\.close\(\)/);
    expect(page).toMatch(/removeChannel\(messageChannel\)/);
    expect(page).toMatch(/removeChannel\(topicsChannel\)/);
  });
});
