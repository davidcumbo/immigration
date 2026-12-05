import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('platform counts use formatCount', () => {
  it.each([
    'src/components/PostCard.tsx',
    'src/components/chatgroup/GroupContentComment.tsx',
    'src/components/TurismoFeedCard.tsx',
    'src/components/CommentSection.tsx',
    'src/components/StoryLightbox.tsx',
    'src/pages/ProfilePage.tsx',
    'src/components/CompanionsListSheet.tsx',
    'src/components/CommunitySuggestions.tsx',
    'src/components/countries/CountryCommunity.tsx',
    'src/pages/CommunityPage.tsx',
    'src/components/chatgroup/GroupScreens.tsx',
    'src/pages/ChatGroupPage.tsx',
    'src/components/PollDetailView.tsx',
    'src/components/PollResultsModal.tsx',
    'src/pages/EventsPage.tsx',
    'src/pages/EventDetailPage.tsx',
    'src/components/shorts/ViralShortsRow.tsx',
  ])('%s imports formatCount', (file) => {
    expect(readSource(file)).toMatch(/from ['\"][^'\"]*lib\/formatCount['\"]/);
  });

  it('shortsConfig re-exports the shared formatter as formatShortCount', () => {
    expect(readSource('src/lib/shortsConfig.ts')).toContain(
      "export { formatCount as formatShortCount } from './formatCount'",
    );
  });
});
