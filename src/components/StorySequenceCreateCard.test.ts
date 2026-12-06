import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('create circles + sequence invite', () => {
  it('uses a shared thick CreateCirclePlus on event create discs', () => {
    const plus = readSource('src/components/ui/CreateCirclePlus.tsx');
    expect(plus).toContain('strokeWidth={4.5}');
    const meetup = readSource('src/components/EventsMeetupCard.tsx');
    expect(meetup).toContain('<CreateCirclePlus');
    expect(meetup).not.toMatch(/events-meetup-create-card-icon[\s\S]*?<Plus /);
    const events = readSource('src/pages/EventsPage.tsx');
    expect(events).toContain('<CreateCirclePlus');
    const css = readSource('src/components/eventsMeetup.css');
    expect(css).toContain('stroke-width: 4.5');
    // Accent discs must paint the + black; --color-accent-text is blue in Escuro.
    expect(css).toMatch(/\.events-meetup-create-card-icon \{[^}]*color:\s*#000000/);
    expect(css).toMatch(/\.events-meetup-host-cta-icon \{[^}]*color:\s*#000000/);
  });

  it('paints the sequence create + black on the accent disc', () => {
    const css = readSource('src/components/storySequenceCreate.css');
    expect(css).toMatch(/\.story-sequence-create-card-icon \{[^}]*color:\s*#000000/);
    expect(css).not.toMatch(/\.story-sequence-create-card-icon \{[^}]*color:\s*var\(--color-accent-text\)/);
    expect(css).toContain('stroke-width: 4.5');
  });

  it('appends a create-sequence card at the end of feed and profile story strips', () => {
    const card = readSource('src/components/StorySequenceCreateCard.tsx');
    expect(card).toContain('storySequenceCreateTitle');
    expect(card).toContain('<CreateCirclePlus');
    expect(card).toContain('<StoryComposer');
    const feed = readSource('src/components/TurismoFeedCard.tsx');
    expect(feed).toContain('<StorySequenceCreateCard');
    const afterMap = feed.slice(feed.indexOf('authorStories.map'));
    expect(afterMap.indexOf('<StorySequenceCreateCard')).toBeGreaterThan(afterMap.indexOf('authorStories.map'));
    const profile = readSource('src/components/ProfileStorySequence.tsx');
    expect(profile).toContain('<StorySequenceCreateCard');
    expect(profile).toContain('compact');
  });
});
