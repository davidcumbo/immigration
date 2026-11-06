// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { PollDetailView } from './PollDetailView';
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: React.ReactNode) => children }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/pollMutations', () => ({ useMyPollVote: () => ({ data: [] }), useVotePoll: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('./Avatar', () => ({ Avatar: () => null }));
vi.mock('./CommentSection', () => ({ CommentSection: () => null }));
describe('poll description render boundary', () => {
  it('keeps rich text while removing executable HTML and unsafe links', () => {
    const post: any = {
      id: 'post', timestamp: new Date().toISOString(), author: { name: 'Author' },
      content: '<p><strong>Safe description</strong></p><img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">link</a>',
      poll: { id: 'poll', question: 'Question', options: [], expiresAt: '2099-01-01', totalVotes: 0 },
    };
    const markup = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(PollDetailView, { post, session: null })));
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const description = doc.querySelector('[aria-labelledby="poll-about-heading"]')!;
    expect(description.querySelector('strong')?.textContent).toBe('Safe description');
    expect(description.querySelector('script, img, [onerror]')).toBeNull();
    expect(description.innerHTML).not.toContain('javascript:');
  });
});
