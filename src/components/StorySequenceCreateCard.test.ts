import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('create circles + sequence invite', () => {
  it('uses a shared ultra-black filled CreateCirclePlus on event create discs', () => {
    const plus = readSource('src/components/ui/CreateCirclePlus.tsx');
    expect(plus).toContain("fill: '#000000'");
    expect(plus).toContain('fill="#000000"');
    expect(plus).toContain('size = 40');
    expect(plus).toContain('width="5"');
    expect(plus).toContain('width="21"');
    expect(plus).toContain('<rect');
    expect(plus).not.toContain('lucide-react');
    const meetup = readSource('src/components/EventsMeetupCard.tsx');
    expect(meetup).toContain('<CreateCirclePlus');
    expect(meetup).not.toMatch(/events-meetup-create-card-icon[\s\S]*?<Plus /);
    const events = readSource('src/pages/EventsPage.tsx');
    expect(events).toContain('<CreateCirclePlus');
    const css = readSource('src/components/eventsMeetup.css');
    expect(css).toMatch(/\.events-meetup-create-card-icon \{[^}]*color:\s*#000000/);
    expect(css).toMatch(/\.events-meetup-host-cta-icon \{[^}]*color:\s*#000000/);
    expect(css).toContain('fill: #000000 !important');
  });

  it('paints the sequence create + ultra black and large on the accent disc', () => {
    const css = readSource('src/components/storySequenceCreate.css');
    expect(css).toMatch(/\.story-sequence-create-card-icon \{[^}]*color:\s*#000000/);
    expect(css).not.toMatch(/\.story-sequence-create-card-icon \{[^}]*color:\s*var\(--color-accent-text\)/);
    expect(css).toContain('fill: #000000 !important');
    expect(css).toContain('width: 3.25rem');
    const card = readSource('src/components/StorySequenceCreateCard.tsx');
    expect(card).toContain('size={compact ? 26 : 40}');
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
