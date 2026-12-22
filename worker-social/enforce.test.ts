import { describe, expect, it } from 'vitest';
import { moderationEnforcePlan, moderationEnforceReason } from './enforce';

describe('moderationEnforcePlan', () => {
  it('hides and queues only a certain flagged verdict', () => {
    expect(moderationEnforcePlan('flagged')).toEqual({ hide: true, queue: true });
  });

  it('queues review_required without hiding', () => {
    expect(moderationEnforcePlan('review_required')).toEqual({ hide: false, queue: true });
  });

  it('leaves a safe comment alone', () => {
    expect(moderationEnforcePlan('safe')).toEqual({ hide: false, queue: false });
  });
});

describe('moderationEnforceReason', () => {
  it('keeps categories on the queue reason without exceeding 500 chars', () => {
    expect(moderationEnforceReason('flagged', ['golpe', 'spam'])).toBe('ai_flagged:golpe,spam');
    expect(moderationEnforceReason('safe', []).length).toBeLessThanOrEqual(500);
  });
});
