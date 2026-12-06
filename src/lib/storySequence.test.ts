import { describe, expect, it } from 'vitest';
import {
  STORY_SEQUENCE_MAX_IMAGES,
  classifyStoryFiles,
  planStorySequence,
  storySequencePublishOrder,
} from './storySequence';

const image = (name: string) => new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type: 'image/jpeg' });
const video = (name: string) => new File([new Uint8Array([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70])], name, { type: 'video/mp4' });
const pdf = () => new File([new Uint8Array([1, 2, 3])], 'doc.pdf', { type: 'application/pdf' });

describe('storySequence', () => {
  it('keeps the platform ceiling at twenty photos', () => {
    expect(STORY_SEQUENCE_MAX_IMAGES).toBe(20);
  });

  it('classifies images, videos and other files', () => {
    const split = classifyStoryFiles([image('a.jpg'), video('b.mp4'), pdf(), image('c.png')]);
    expect(split.images.map((f) => f.name)).toEqual(['a.jpg', 'c.png']);
    expect(split.videos.map((f) => f.name)).toEqual(['b.mp4']);
    expect(split.other.map((f) => f.name)).toEqual(['doc.pdf']);
  });

  it('plans a single video, and refuses a mixed or multi-video pick', () => {
    expect(planStorySequence([video('only.mp4')])).toEqual({
      ok: true, mode: 'video', file: expect.objectContaining({ name: 'only.mp4' }),
    });
    expect(planStorySequence([image('a.jpg'), video('b.mp4')])).toEqual({
      ok: false, key: 'storySequenceMixed',
    });
    expect(planStorySequence([video('a.mp4'), video('b.mp4')])).toEqual({
      ok: false, key: 'storySequenceMixed',
    });
  });

  it('plans an image sequence in OS order and truncates above twenty', () => {
    const files = Array.from({ length: STORY_SEQUENCE_MAX_IMAGES + 2 }, (_, i) => image(`${i}.jpg`));
    const plan = planStorySequence(files);
    expect(plan.ok).toBe(true);
    if (!plan.ok || plan.mode !== 'images') throw new Error('expected images');
    expect(plan.truncated).toBe(true);
    expect(plan.files.map((f) => f.name)).toEqual(
      Array.from({ length: STORY_SEQUENCE_MAX_IMAGES }, (_, i) => `${i}.jpg`),
    );
  });

  it('keeps all twenty photos when the pick is exactly the ceiling', () => {
    const files = Array.from({ length: STORY_SEQUENCE_MAX_IMAGES }, (_, i) => image(`${i}.jpg`));
    const plan = planStorySequence(files);
    expect(plan.ok).toBe(true);
    if (!plan.ok || plan.mode !== 'images') throw new Error('expected images');
    expect(plan.truncated).toBe(false);
    expect(plan.files).toHaveLength(20);
  });

  it('refuses an empty pick and a pick with only non-media', () => {
    expect(planStorySequence([])).toEqual({ ok: false, key: 'storySequenceEmpty' });
    expect(planStorySequence([pdf()])).toEqual({ ok: false, key: 'storySequenceNoImages' });
  });

  it('reverses slides so the first pick becomes the newest publish', () => {
    expect(storySequencePublishOrder(['a', 'b', 'c'])).toEqual(['c', 'b', 'a']);
  });
});
