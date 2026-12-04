import { afterEach, describe, expect, it, vi } from 'vitest';
import { adDetailPath, adDetailState, openAdTarget, unitFromAdDetailState } from './adDetailNav';
import { testUnit } from './testFixtures';

vi.mock('../desktopMessages', () => ({
  openMessages: vi.fn(),
}));
vi.mock('../openSafeExternalUrl', () => ({
  openSafeExternalUrl: vi.fn(() => true),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('adDetailNav', () => {
  it('builds the publicidade path with placement', () => {
    expect(adDetailPath('0b8c3a52-1111-4c4c-9a9a-123456789abc', 'STORIES')).toBe(
      '/publicidade/0b8c3a52-1111-4c4c-9a9a-123456789abc?p=STORIES',
    );
  });

  it('carries the unit so the detail page can draw without a wait skeleton', () => {
    const unit = testUnit();
    const state = adDetailState({ unit, reasons: [{ kind: 'broad' }] });
    expect(unitFromAdDetailState(state, unit.id)).toEqual(unit);
    expect(unitFromAdDetailState(state, '00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(unitFromAdDetailState({ adUnit: { ...unit, destinationUrl: 'javascript:alert(1)' } }, unit.id)).toBeNull();
  });

  it('opens SEND_MESSAGE ads in messages directly', async () => {
    const { openMessages } = await import('../desktopMessages');
    const unit = testUnit();
    unit.cta = 'SEND_MESSAGE';
    unit.advertiser.messageUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    openAdTarget({ unit, placement: 'FEED', preview: false, reasons: [{ kind: 'broad' }] }, 'viewer-1', vi.fn() as any);
    expect(openMessages).toHaveBeenCalledWith(expect.any(Function), '/messages?type=user&id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  it('opens website CTAs directly with a click id on the destination URL', async () => {
    const { openSafeExternalUrl } = await import('../openSafeExternalUrl');
    const unit = testUnit();
    openAdTarget({ unit, placement: 'FEED', preview: false, reasons: [{ kind: 'broad' }] }, 'viewer-1', vi.fn() as any);
    expect(openSafeExternalUrl).toHaveBeenCalledWith(expect.stringContaining('himmih_click='));
  });
});
