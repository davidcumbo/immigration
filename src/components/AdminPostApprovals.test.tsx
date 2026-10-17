// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stable across renders, as the real contexts are: the queue reloads whenever t or addToast changes.
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), t: (key: string) => key, addToast: () => {} }));
vi.mock('../lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));

import { AdminPostApprovals } from './AdminPostApprovals';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PENDING = { id: 'post-1', title: 'Olá', content: 'texto', image_url: null, youtube_url: null, created_at: '2026-10-16T00:00:00Z', status: 'pending', author_id: 'a', business_id: null, author: { full_name: 'Ana', email: null } };

/** Any PostgREST chain, answering the one pending post (and its count). */
function read() {
  const chain = {
    select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: () => chain,
    then: (resolve: (value: { data: unknown; error: null; count: number }) => unknown) =>
      Promise.resolve({ data: [PENDING], error: null, count: 1 }).then(resolve),
  };
  return chain;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  mocks.from.mockImplementation(read);
  mocks.rpc.mockResolvedValue({ data: true, error: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function renderQueue(canModerate: boolean) {
  await act(async () => root.render(<MemoryRouter><AdminPostApprovals canModerate={canModerate} /></MemoryRouter>));
  for (let i = 0; i < 50 && !host.textContent?.includes('Olá'); i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
  expect(host.textContent).toContain('Olá');
}

/** moderate_post accepts an admin only (20261015190000): nobody else is offered a decision. */
describe('AdminPostApprovals — who is offered a decision', () => {
  it('an admin gets the message box and the approve and reject buttons', async () => {
    await renderQueue(true);
    expect(host.querySelector('textarea')).not.toBeNull();
    expect(host.textContent).toContain('adminApprove');
    expect(host.textContent).toContain('adminReject');
  });

  it('anyone else sees the queue without them', async () => {
    await renderQueue(false);
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.textContent).not.toContain('adminApprove');
    expect(host.textContent).not.toContain('adminReject');
  });
});
