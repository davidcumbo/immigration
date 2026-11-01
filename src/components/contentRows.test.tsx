// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The list rows of the content cluster (the owner, 2026-11-01: "exactamente como está organizado as definições"):
// a Path's actions and a poll's options, laid out as rows under a heading.

const signals = vi.hoisted(() => ({ recordPathSignal: vi.fn() }));
const poll = vi.hoisted(() => ({ voted: [] as string[] }));

vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: React.ReactNode) => children }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));
vi.mock('../lib/paths/signals', () => ({ recordPathSignal: signals.recordPathSignal }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/pollMutations', () => ({ useMyPollVote: () => ({ data: poll.voted }), useVotePoll: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('./Avatar', () => ({ Avatar: () => null }));
vi.mock('./CommentSection', () => ({ CommentSection: () => null }));

import { PathActions } from './paths/PathActions';
import { PollDetailView } from './PollDetailView';

const render = (element: React.ReactElement) => new DOMParser().parseFromString(
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>), 'text/html',
);

describe('a Path\'s actions', () => {
  const props = { pathId: 'path1', type: 'work_in_country' as const, context: { country: 'Portugal', city: 'Lisboa', industry: null } };

  it('as list rows: a heading, one card, a link row per module and no symbol drawn from text', () => {
    const doc = render(<PathActions {...props} layout="list" />);
    expect(doc.querySelector('h2.ui-list-heading')?.textContent).toBe('pathsTakeAction');
    const rows = Array.from(doc.querySelectorAll('nav.ui-card a.ui-list-row'));
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      expect(row.getAttribute('href')).toMatch(/^\//);
      expect(row.querySelector('.ui-list-chevron')).not.toBeNull();
      expect(row.textContent).toMatch(/^[A-Za-z]/);
    }
  });

  it('keeps the row of buttons a video\'s page draws, by default', () => {
    const doc = render(<PathActions {...props} />);
    expect(doc.querySelector('.ui-list-heading, nav.ui-card')).toBeNull();
    expect(doc.querySelectorAll('section.mt-8 a.bg-cta').length).toBeGreaterThan(1);
  });
});


describe('a poll\'s options', () => {
  beforeEach(() => { poll.voted = []; });
  const post = (overrides: Record<string, unknown> = {}) => ({
    id: 'post', timestamp: new Date().toISOString(), author: { name: 'Author' }, content: '',
    poll: {
      id: 'poll', question: 'Which month?', allowMultiple: false, expiresAt: '2099-01-01', creatorId: 'owner', closed: false, totalVotes: 3,
      options: [{ id: 'o1', label: 'January', votesCount: 1, percentage: 33 }, { id: 'o2', label: 'March', votesCount: 2, percentage: 67 }],
      ...overrides,
    },
  }) as never;
  const session = (id: string) => ({ user: { id } }) as never;

  it('are rows to vote on until the reader has voted — a vote is pressed, not boxed', () => {
    const doc = render(<PollDetailView post={post()} session={session('reader')} />);
    expect(doc.querySelector('h2.ui-list-heading')?.textContent).toBe('pollOptionsLabel');
    const options = Array.from(doc.querySelectorAll('[aria-labelledby="poll-options-heading"] button.ui-list-row'));
    expect(options.map((option) => option.textContent)).toEqual(['January', 'March']);
    expect(options.every((option) => option.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(doc.querySelector<HTMLButtonElement>('button.ui-pill--primary')?.disabled).toBe(true);
  });

  it('are the results, each with its bar, once the reader voted or the poll closed', () => {
    poll.voted = ['o2'];
    const voted = render(<PollDetailView post={post()} session={session('reader')} />);
    expect(voted.querySelectorAll('.content-poll-fill').length).toBe(2);
    expect(voted.querySelector('button.ui-pill--primary')).toBeNull();
    poll.voted = [];
    const closed = render(<PollDetailView post={post({ closed: true })} session={session('reader')} />);
    expect(closed.querySelectorAll('.content-poll-fill').length).toBe(2);
    expect(closed.body.textContent).toContain('pollClosed');
  });

  it('give the poll\'s creator, and only the creator, the row that opens who voted', () => {
    expect(render(<PollDetailView post={post()} session={session('owner')} />).body.textContent).toContain('pollSeeVotes');
    expect(render(<PollDetailView post={post()} session={session('reader')} />).body.textContent).not.toContain('pollSeeVotes');
  });
});
