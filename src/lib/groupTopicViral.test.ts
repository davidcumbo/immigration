import { describe, expect, it } from 'vitest';
import {
  TOPIC_VIRAL_MAX,
  TOPIC_VIRAL_MESSAGE_CAP,
  topicIsViral,
  topicViralBoost,
} from './groupTopicViral';

describe('topicViralBoost', () => {
  it('is strongest with no messages so the theme can go platform-wide', () => {
    expect(topicViralBoost(0)).toBe(TOPIC_VIRAL_MAX);
    expect(topicViralBoost(null)).toBe(TOPIC_VIRAL_MAX);
  });

  it('fades as people write, and stops at the message cap', () => {
    expect(topicViralBoost(1)).toBeLessThan(TOPIC_VIRAL_MAX);
    expect(topicViralBoost(15)).toBeGreaterThan(0);
    expect(topicViralBoost(TOPIC_VIRAL_MESSAGE_CAP)).toBe(0);
    expect(topicViralBoost(TOPIC_VIRAL_MESSAGE_CAP + 40)).toBe(0);
  });

  it('never outranks membership (1000) on its own', () => {
    expect(topicViralBoost(0)).toBeLessThan(1000);
  });

  it('marks sparse threads as viral', () => {
    expect(topicIsViral(0)).toBe(true);
    expect(topicIsViral(TOPIC_VIRAL_MESSAGE_CAP)).toBe(false);
  });
});
