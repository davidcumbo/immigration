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
    'src/components/EventsMeetupCard.tsx',
    'src/pages/EventDetailPage.tsx',
    'src/components/CreatorExplorerFeaturedCard.tsx',
  ])('%s imports formatCount', (file) => {
    expect(readSource(file)).toMatch(/from ['\"][^'\"]*lib\/formatCount['\"]/);
  });

  it('shortsConfig re-exports the shared formatter as formatShortCount', () => {
    expect(readSource('src/lib/shortsConfig.ts')).toContain(
      "export { formatCount as formatShortCount } from './formatCount'",
    );
  });

  it('feed and Shorts counts stay regular weight, not bold', () => {
    expect(readSource('src/components/PostCard.tsx')).toContain('fs-12 font-normal tabular-nums');
    expect(readSource('src/components/PostCard.tsx')).not.toContain('fs-12 font-semibold tabular-nums');
    expect(readSource('src/components/chatgroup/GroupContentComment.tsx')).toContain(
      'text-xs font-normal tabular-nums',
    );
    expect(readSource('src/components/shorts/ShortCard.tsx')).toContain(
      'fs-12 font-normal tabular-nums',
    );
    expect(readSource('src/components/contactProfile.css')).toMatch(
      /\.contact-profile-toolbar-metrics span:first-child \{[\s\S]*?font-weight: 400;/,
    );
  });
});

