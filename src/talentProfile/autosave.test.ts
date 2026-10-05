import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, createAutosave, headerOf, type SaveRequest, type SaveStatus } from './autosave';
import { emptyProfile, type TalentProfile } from './model';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(saveImpl?: (request: SaveRequest) => Promise<{ id: string; version: number }>) {
  const requests: SaveRequest[] = [];
  const statuses: SaveStatus[] = [];
  let version = 1;
  const save = vi.fn(async (request: SaveRequest) => {
    requests.push(request);
    if (saveImpl) return saveImpl(request);
    version += 1;
    return { id: 'p', version };
  });
  const initial: TalentProfile = { ...emptyProfile(), full_name: 'Ana', version: 1, skills: [{ name: 'Excel' }] };
  const autosave = createAutosave({ initial, version: 1, delayMs: 1000, save, onStatus: (s) => statuses.push(s) });
  return { autosave, save, requests, statuses, initial };
}

describe('Professional Profile autosave', () => {
  it('waits for a pause in typing: many edits, one save', async () => {
    const { autosave, save, requests, initial } = setup();
    for (const name of ['A', 'An', 'Ana ', 'Ana C', 'Ana Costa']) {
      autosave.update({ ...initial, full_name: name });
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(requests[0].profile.full_name).toBe('Ana Costa');
    expect(requests[0].expectedVersion).toBe(1);
  });

  it('sends only the sections that changed', async () => {
    const { autosave, requests, initial } = setup();
    autosave.update({ ...initial, headline: 'Teacher' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests[0].sections).toEqual({});
    autosave.update({ ...initial, headline: 'Teacher', experiences: [{ job_title: 'Teacher' }] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(Object.keys(requests[1].sections)).toEqual(['experiences']);
    expect(requests[1].expectedVersion).toBe(2);
  });

  it('does not save when nothing changed', async () => {
    const { autosave, save, initial, statuses } = setup();
    autosave.update({ ...initial });
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toBe('saved');
  });

  it('never overlaps writes and saves the newest state after the one in flight', async () => {
    let release!: () => void;
    let calls = 0;
    const { autosave, requests, initial } = setup(async () => {
      calls += 1;
      if (calls === 1) await new Promise<void>((resolve) => { release = resolve; });
      return { id: 'p', version: calls + 1 };
    });
    autosave.update({ ...initial, full_name: 'First' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests).toHaveLength(1);
    autosave.update({ ...initial, full_name: 'Second' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests).toHaveLength(1); // still in flight: no second, overlapping write
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(requests).toHaveLength(2);
    expect(requests[1].profile.full_name).toBe('Second');
    expect(requests[1].expectedVersion).toBe(2); // based on the first save's confirmed version
  });

  it('stops on a version conflict instead of overwriting the other window', async () => {
    const { autosave, save, statuses, initial } = setup(async () => { throw new ConflictError('stale'); });
    autosave.update({ ...initial, full_name: 'X' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses.at(-1)).toBe('conflict');
    autosave.update({ ...initial, full_name: 'Y' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports an error and saves again on the next edit', async () => {
    let fail = true;
    const { autosave, save, statuses, initial } = setup(async () => {
      if (fail) throw new Error('network');
      return { id: 'p', version: 2 };
    });
    autosave.update({ ...initial, full_name: 'X' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses.at(-1)).toBe('error');
    fail = false;
    autosave.update({ ...initial, full_name: 'XY' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('flush saves immediately', async () => {
    const { autosave, save, initial } = setup();
    autosave.update({ ...initial, full_name: 'Now' });
    await autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('never sends read-only or list fields in the header', () => {
    const header = headerOf({ ...emptyProfile(), id: 'p', version: 3, updated_at: 'x', photo: '/media/x', skills: [{ name: 'a' }] });
    for (const key of ['id', 'version', 'updated_at', 'photo', 'skills', 'experiences']) expect(header).not.toHaveProperty(key);
    expect(header).toHaveProperty('template_id');
  });
});
