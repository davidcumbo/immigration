import { describe, expect, it } from 'vitest';
import { classifyAiPrompt, classifyCheap, parseClassifyAiJson } from './classify3Levels';

describe('classifyCheap', () => {
  it('uses publisher topics at Level 1', () => {
    const r = classifyCheap({ caption: 'anything', publisherTopics: ['visto', 'unknown'] });
    expect(r).toMatchObject({ level: 1, needsAi: false, topics: ['visto'] });
  });

  it('matches keywords at Level 2', () => {
    const r = classifyCheap({ caption: 'Preciso de visto AIMA e arrendamento' });
    expect(r.level).toBe(2);
    expect(r.topics).toEqual(expect.arrayContaining(['visto', 'moradia']));
    expect(r.needsAi).toBe(false);
  });

  it('flags Level 3 when nothing matches', () => {
    const r = classifyCheap({ caption: 'olá mundo' });
    expect(r).toMatchObject({ level: 3, needsAi: true, topics: [] });
  });
});

describe('Level 3 helpers', () => {
  it('builds a JSON-only prompt and parses allow-listed topics', () => {
    expect(classifyAiPrompt('cap', 'tx')).toContain('Return ONLY JSON');
    expect(parseClassifyAiJson('noise {"topics":["humor","nope"],"confidence":0.7} trailing')).toEqual({
      topics: ['humor'],
      confidence: 0.7,
    });
    expect(parseClassifyAiJson('not json')).toBeNull();
  });
});
