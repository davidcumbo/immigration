import { describe, expect, it } from 'vitest';
import { canonicalJson, toJsonSchema, validateInput, type ObjectSchema } from './schema';

const TASK: ObjectSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 20 },
    priority: { type: 'string', enum: ['low', 'high'] },
    due_date: { type: 'string', pattern: '\\d{4}-\\d{2}-\\d{2}' },
    limit: { type: 'integer', minimum: 1, maximum: 5 },
    amount: { type: 'number', minimum: 0 },
    done: { type: 'boolean' },
    tags: { type: 'array', items: { type: 'string', maxLength: 5 }, maxItems: 2 },
  },
  required: ['title'],
};

describe('validateInput', () => {
  it('cleans strings like every user text and keeps only declared fields', () => {
    const result = validateInput(TASK, { title: '  Pedir​ o passaporte ', priority: 'high', limit: 3, amount: 2.5, done: true, tags: ['a', 'b'] });
    expect(result).toEqual({ ok: true, value: { title: 'Pedir o passaporte', priority: 'high', limit: 3, amount: 2.5, done: true, tags: ['a', 'b'] } });
  });

  it('refuses an unknown field, a missing required field and a wrong type', () => {
    expect(validateInput(TASK, { title: 'x', user_id: 'other' })).toEqual({ ok: false, error: 'user_id: is not a known field' });
    expect(validateInput(TASK, { priority: 'high' })).toEqual({ ok: false, error: 'title: is required' });
    expect(validateInput(TASK, { title: 42 })).toEqual({ ok: false, error: 'title: must be text' });
    expect(validateInput(TASK, 'not an object')).toEqual({ ok: false, error: 'input: must be an object' });
    expect(validateInput(TASK, { title: 'x', done: 'yes' })).toEqual({ ok: false, error: 'done: must be true or false' });
  });

  it('enforces enums, patterns, lengths, bounds, whole numbers and list sizes', () => {
    expect(validateInput(TASK, { title: 'x', priority: 'urgent' }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', due_date: '2027-1-5' }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', due_date: 'javascript:2027-01-05' }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x'.repeat(21) }).ok).toBe(false);
    expect(validateInput(TASK, { title: '   ' }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', limit: 6 }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', limit: 2.5 }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', amount: Number.NaN }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', tags: ['a', 'b', 'c'] }).ok).toBe(false);
    expect(validateInput(TASK, { title: 'x', tags: [1] })).toEqual({ ok: false, error: 'tags[0]: must be text' });
  });

  it('treats null as absent', () => {
    expect(validateInput(TASK, { title: 'x', priority: null })).toEqual({ ok: true, value: { title: 'x' } });
  });
});

describe('toJsonSchema', () => {
  it('gives the model the same contract, closed to extra properties', () => {
    const json = toJsonSchema(TASK) as any;
    expect(json.additionalProperties).toBe(false);
    expect(json.required).toEqual(['title']);
    expect(json.properties.priority).toEqual({ type: 'string', enum: ['low', 'high'] });
    expect(json.properties.due_date.pattern).toBe('^(?:\\d{4}-\\d{2}-\\d{2})$');
    expect(json.properties.tags).toEqual({ type: 'array', items: { type: 'string', maxLength: 5 }, maxItems: 2 });
  });
});

describe('canonicalJson', () => {
  it('writes the same text for the same arguments whatever the key order', () => {
    expect(canonicalJson({ b: [{ d: 1, c: 2 }], a: 'x', u: undefined })).toBe('{"a":"x","b":[{"c":2,"d":1}]}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(canonicalJson(null)).toBe('null');
  });
});
