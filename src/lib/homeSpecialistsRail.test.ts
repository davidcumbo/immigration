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

  it('inserts the specialists rail right after Shorts on a phone', () => {
    const items = [
      { id: 'p0', type: 'post' },
      { id: 's', type: 'viral_shorts' },
      { id: 'p1', type: 'post' },
    ];
    const out = withHomeSpecialistsRail(items, { narrow: true, hasSpecialists: true });
    expect(out.map((row) => row.type)).toEqual([
      'post', 'viral_shorts', HOME_SPECIALISTS_RAIL_TYPE, 'post',
    ]);
    expect(out[2]?.id).toBe(HOME_SPECIALISTS_RAIL_ID);
  });

  it('does not insert twice', () => {
    const once = withHomeSpecialistsRail(
      [{ id: 'p0', type: 'post' }, { id: 's', type: 'viral_shorts' }],
      { narrow: true, hasSpecialists: true },
    );
    expect(withHomeSpecialistsRail(once, { narrow: true, hasSpecialists: true })).toEqual(once);
  });
});
