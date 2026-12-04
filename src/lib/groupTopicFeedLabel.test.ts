import { describe, expect, it } from 'vitest';
import { groupTopicFeedLabelKey } from './groupTopicFeedLabel';

describe('groupTopicFeedLabelKey', () => {
  it('features topics in groups the viewer already belongs to', () => {
    expect(groupTopicFeedLabelKey({ is_member: true, viral: true })).toBe(
      'groupTopicFeedLabelFeatured',
    );
    expect(groupTopicFeedLabelKey({ is_member: true, viral: false })).toBe(
      'groupTopicFeedLabelFeatured',
    );
  });

  it('marks sparse platform pushes as trending', () => {
    expect(groupTopicFeedLabelKey({ is_member: false, viral: true })).toBe(
      'groupTopicFeedLabelTrending',
    );
  });

  it('falls back to a personal suggestion', () => {
    expect(groupTopicFeedLabelKey({ is_member: false, viral: false })).toBe(
      'groupTopicFeedLabelSuggested',
    );
  });
});
