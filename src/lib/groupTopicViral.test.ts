import { describe, expect, it } from 'vitest';
import {
  TOPIC_CONVO_MAX,
  TOPIC_CONVO_RECENT_CAP,
  TOPIC_VIRAL_MAX,
  TOPIC_VIRAL_MESSAGE_CAP,
  topicConversationBoost,
  topicIsViral,
  topicTotalViralBoost,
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
});

describe('topicConversationBoost', () => {
  it('is zero without a recent conversation', () => {
    expect(topicConversationBoost(0)).toBe(0);
    expect(topicConversationBoost(null)).toBe(0);
  });

  it('rises with recent messages and caps at the peak', () => {
    expect(topicConversationBoost(1)).toBeGreaterThan(0);
    expect(topicConversationBoost(TOPIC_CONVO_RECENT_CAP / 2)).toBeLessThan(TOPIC_CONVO_MAX);
    expect(topicConversationBoost(TOPIC_CONVO_RECENT_CAP)).toBe(TOPIC_CONVO_MAX);
    expect(topicConversationBoost(TOPIC_CONVO_RECENT_CAP + 50)).toBe(TOPIC_CONVO_MAX);
  });

  it('never outranks membership (1000) on its own', () => {
    expect(topicConversationBoost(TOPIC_CONVO_RECENT_CAP)).toBeLessThan(1000);
  });
});

describe('topicIsViral', () => {
  it('marks sparse threads as viral', () => {
    expect(topicIsViral(0)).toBe(true);
    expect(topicIsViral(TOPIC_VIRAL_MESSAGE_CAP)).toBe(false);
  });

  it('marks threads with a live conversation as viral even when sparse fade is gone', () => {
    expect(topicIsViral(TOPIC_VIRAL_MESSAGE_CAP + 10, 0)).toBe(false);
    expect(topicIsViral(TOPIC_VIRAL_MESSAGE_CAP + 10, 3)).toBe(true);
  });

  it('adds sparse and conversation heat together', () => {
    expect(topicTotalViralBoost(5, 4)).toBe(
      topicViralBoost(5) + topicConversationBoost(4),
    );
  });
});
