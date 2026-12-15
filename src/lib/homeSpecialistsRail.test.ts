import { describe, expect, it } from 'vitest';
import {
  HOME_SPECIALISTS_RAIL_ID,
  HOME_SPECIALISTS_RAIL_TYPE,
  withHomeSpecialistsRail,
} from './homeSpecialistsRail';

describe('withHomeSpecialistsRail', () => {
  it('leaves the list alone on a wide layout', () => {
    const items = [{ id: 'p0', type: 'post' }, { id: 's', type: 'viral_shorts' }];
    expect(withHomeSpecialistsRail(items, { narrow: false, hasSpecialists: true })).toEqual(items);
  });

  it('leaves the list alone when there are no specialists', () => {
    const items = [{ id: 'p0', type: 'post' }, { id: 's', type: 'viral_shorts' }];
    expect(withHomeSpecialistsRail(items, { narrow: true, hasSpecialists: false })).toEqual(items);
  });

  it('keeps at least one feed block between Shorts and specialists', () => {
    const items = [
      { id: 'p0', type: 'post' },
      { id: 's', type: 'viral_shorts' },
      { id: 'p1', type: 'post' },
      { id: 'p2', type: 'post' },
    ];
    const out = withHomeSpecialistsRail(items, { narrow: true, hasSpecialists: true });
    expect(out.map((row) => row.type)).toEqual([
      'post', 'viral_shorts', 'post', HOME_SPECIALISTS_RAIL_TYPE, 'post',
    ]);
    expect(out[3]?.id).toBe(HOME_SPECIALISTS_RAIL_ID);
  });

  it('does not sit directly under Shorts on a thin feed', () => {
    const items = [
      { id: 's', type: 'viral_shorts' },
      { id: 'p1', type: 'post' },
    ];
    const out = withHomeSpecialistsRail(items, { narrow: true, hasSpecialists: true });
    expect(out.map((row) => row.type)).toEqual([
      'viral_shorts', 'post', HOME_SPECIALISTS_RAIL_TYPE,
    ]);
  });

  it('does not insert twice', () => {
    const once = withHomeSpecialistsRail(
      [{ id: 'p0', type: 'post' }, { id: 's', type: 'viral_shorts' }, { id: 'p1', type: 'post' }],
      { narrow: true, hasSpecialists: true },
    );
    expect(withHomeSpecialistsRail(once, { narrow: true, hasSpecialists: true })).toEqual(once);
  });
});
