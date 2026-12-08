import { describe, expect, it } from 'vitest';
import { mustEndShareBeforeAccept } from './EmployerInvitations';
import type { EmployerInvitation } from '../../lib/relocationClient';

function invite(
  partial: Partial<EmployerInvitation> & Pick<EmployerInvitation, 'id' | 'status'>,
): EmployerInvitation {
  return {
    destination_country: 'PT',
    role_title: null,
    invited_at: '2026-12-07T00:00:00Z',
    linked_at: partial.status === 'linked' ? '2026-12-08T00:00:00Z' : null,
    organization: {
      id: `org-${partial.id}`,
      name: partial.id === 'linked' ? 'Engenharia' : 'BUY buy',
      verified: false,
    },
    ...partial,
  };
}

describe('mustEndShareBeforeAccept', () => {
  it('asks to end the current share before accepting another invite', () => {
    const linked = invite({ id: 'linked', status: 'linked' });
    const pending = invite({ id: 'pending', status: 'invited' });
    expect(mustEndShareBeforeAccept([linked, pending], pending)?.id).toBe('linked');
  });

  it('allows accept when nothing is linked yet', () => {
    const pending = invite({ id: 'pending', status: 'invited' });
    expect(mustEndShareBeforeAccept([pending], pending)).toBeNull();
  });

  it('does not block ending or declining the linked share', () => {
    const linked = invite({ id: 'linked', status: 'linked' });
    expect(mustEndShareBeforeAccept([linked], linked)).toBeNull();
  });
});
