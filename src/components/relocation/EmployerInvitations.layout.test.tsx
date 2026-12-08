// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmployerInvitation } from '../../lib/relocationClient';

vi.mock('../../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'pt' }),
}));
vi.mock('../../lib/ToastContext', () => ({
  useToast: () => ({ addToast: vi.fn() }),
}));

import { EmployerInvitations } from './EmployerInvitations';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const linked: EmployerInvitation = {
  id: 'linked',
  status: 'linked',
  destination_country: 'PT',
  role_title: 'Soldador',
  invited_at: '2026-12-07T00:00:00Z',
  linked_at: '2026-12-08T00:00:00Z',
  organization: { id: 'org-1', name: 'Engenharia e Construção', verified: false },
};

const invited: EmployerInvitation = {
  id: 'invited',
  status: 'invited',
  destination_country: 'PT',
  role_title: 'QA',
  invited_at: '2026-12-07T00:00:00Z',
  linked_at: null,
  organization: { id: 'org-2', name: 'BUY buy', verified: true },
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('employer invitation cards keep actions under the copy', () => {
  it('stacks Aceitar / Recusar / Terminar below the full-width description', () => {
    act(() => {
      root.render(
        <EmployerInvitations invitations={[linked, invited]} userId="member-1" onChanged={() => {}} />,
      );
    });
    const rows = Array.from(host.querySelectorAll('.reloc-row'));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.classList.contains('reloc-row--stack')).toBe(true);
      const main = row.querySelector('.reloc-row-main');
      const actions = row.querySelector('.reloc-proposal-actions');
      expect(main).toBeTruthy();
      expect(actions).toBeTruthy();
      // DOM order: copy first, then the action row (renders under the text).
      expect(main!.compareDocumentPosition(actions!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(rows[1]!.querySelectorAll('button')).toHaveLength(2);
    expect(rows[0]!.querySelectorAll('button')).toHaveLength(1);
  });
});
