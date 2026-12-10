import { describe, expect, it } from 'vitest';
import {
  CLASSIFY_FALLBACK_CONFIDENCE,
  CLASSIFY_FALLBACK_TOPIC,
  classifyFallbackFromText,
  extractJsonBlob,
  parseClassifyBatchJsonRobust,
} from './classify';

const ID = 'f615b8fd-2ef6-46e7-8f12-063698457a2a';

describe('classify robust JSON + Level-2 fallback', () => {
  it('extracts object JSON with /\\{[\\s\\S]*\\}/ before parse', () => {
    const blob = extractJsonBlob('noise\n{"topics":["humor"],"confidence":0.7}\ntrailing');
    expect(blob).toBe('{"topics":["humor"],"confidence":0.7}');
  });

  it('extracts array JSON from prose wrappers', () => {
    const blob = extractJsonBlob(`Sure:\n[{"id":"${ID}","topics":["visto"],"confidence":0.9}]\nDone.`);
    expect(blob?.startsWith('[')).toBe(true);
    const parsed = parseClassifyBatchJsonRobust(`prefix ${blob} suffix`);
    expect(parsed).toEqual([{ id: ID, topics: ['visto'], confidence: 0.9 }]);
  });

  it('falls back to Level-2 keywords', () => {
    expect(classifyFallbackFromText('Preciso de visto AIMA em Portugal')).toEqual({
      topics: ['visto'],
      confidence: 0.8,
      level: 2,
    });
  });

  it('defaults to noticia@0.3 when no keyword hits', () => {
    expect(classifyFallbackFromText('Um contacto local vale mais do que dez anúncios.')).toEqual({
      topics: [CLASSIFY_FALLBACK_TOPIC],
      confidence: CLASSIFY_FALLBACK_CONFIDENCE,
      level: 'default',
    });
  });
});
