// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autoDataManage, dataSaverChosen, dataSaverOfferDismissed, dataSaverOn, dismissDataSaverOffer, meteredNetwork, resetDataSaverOfferForTests, setAutoDataManage, setDataSaver, shouldOfferDataSaver, slowLink, subscribeDataUsage, systemSaveData } from './dataUsage';

describe('data saver', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    setDataSaver(false);
    localStorage.clear();
    sessionStorage.clear();
    resetDataSaverOfferForTests();
    Object.defineProperty(navigator, 'connection', { configurable: true, value: undefined });
  });

  it('stays off until the member turns it on, and only the exact stored value counts', () => {
    expect(dataSaverChosen()).toBe(false);
    expect(dataSaverOn()).toBe(false);
    setDataSaver(true);
    expect(localStorage.getItem('himmih-data-saver')).toBe('true');
    expect(dataSaverChosen()).toBe(true);
    localStorage.setItem('himmih-data-saver', '<script>');
    expect(dataSaverChosen()).toBe(false);
    localStorage.setItem('himmih-data-saver', '1');
    expect(dataSaverChosen()).toBe(false);
  });

  it('follows the browser Save-Data hint without treating other values as on', () => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
    expect(systemSaveData()).toBe(true);
    expect(dataSaverChosen()).toBe(false);
    expect(dataSaverOn()).toBe(true);
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: 'true' } });
    expect(systemSaveData()).toBe(false);
    Object.defineProperty(navigator, 'connection', { configurable: true, value: undefined });
  });

  it('tells listeners when the switch changes', () => {
    let calls = 0;
    const stop = subscribeDataUsage(() => { calls += 1; });
    setDataSaver(true);
    expect(calls).toBe(1);
    stop();
    setDataSaver(false);
    expect(calls).toBe(1);
  });
});

describe('slow link offer', () => {
  afterEach(() => {
    setDataSaver(false);
    sessionStorage.clear();
    resetDataSaverOfferForTests();
  });

  it('treats 2G, 3G and a slow 4G as slow, and ignores unknown or fast links', () => {
    expect(slowLink(undefined)).toBe(false);
    expect(slowLink({ effectiveType: '4g', downlink: 10 })).toBe(false);
    expect(slowLink({ effectiveType: '4g' })).toBe(false);
    expect(slowLink({ effectiveType: '4g', downlink: 0 })).toBe(false);
    expect(slowLink({ effectiveType: '<img>' })).toBe(false);
    expect(slowLink({ effectiveType: '3g' })).toBe(true);
    expect(slowLink({ effectiveType: '2g' })).toBe(true);
    expect(slowLink({ effectiveType: '4g', downlink: 0.4 })).toBe(true);
    expect(slowLink({ effectiveType: '4g', rtt: 1600 })).toBe(true);
    expect(slowLink({ effectiveType: '4g', downlink: 10, rtt: 2000 })).toBe(false);
    expect(meteredNetwork()).toBe(false);
  });

  it('offers the switch only while the link is slow and the member has not chosen', () => {
    const slow = { effectiveType: '3g' as const };
    expect(shouldOfferDataSaver(slow, false, false, false)).toBe(true);
    expect(shouldOfferDataSaver(slow, false, false, true)).toBe(false);
    expect(shouldOfferDataSaver(slow, true, false, false)).toBe(false);
    expect(shouldOfferDataSaver(slow, false, true)).toBe(false);
    expect(shouldOfferDataSaver({ saveData: true, effectiveType: '3g' }, false, false)).toBe(false);
    expect(shouldOfferDataSaver({ effectiveType: '4g', downlink: 12 }, false, false)).toBe(false);
  });

  it('dismisses with one fixed word and ignores any other stored value', () => {
    expect(dataSaverOfferDismissed()).toBe(false);
    sessionStorage.setItem('himmih-data-saver-offer', '<script>');
    expect(dataSaverOfferDismissed()).toBe(false);
    dismissDataSaverOffer();
    expect(sessionStorage.getItem('himmih-data-saver-offer')).toBe('dismissed');
    expect(dataSaverOfferDismissed()).toBe(true);
    expect(dataSaverChosen()).toBe(false);
  });

  it('follows a slow link while automatic management is on, and only the exact off value disables it', () => {
    expect(autoDataManage()).toBe(true);
    expect(dataSaverOn()).toBe(false);
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: '3g' } });
    expect(dataSaverOn()).toBe(true);
    localStorage.setItem('himmih-data-auto', '<script>');
    expect(autoDataManage()).toBe(true);
    setAutoDataManage(false);
    expect(localStorage.getItem('himmih-data-auto')).toBe('false');
    expect(dataSaverOn()).toBe(false);
    setDataSaver(true);
    expect(dataSaverOn()).toBe(true);
    setAutoDataManage(true);
    expect(localStorage.getItem('himmih-data-auto')).toBeNull();
    expect(autoDataManage()).toBe(true);
    Object.defineProperty(navigator, 'connection', { configurable: true, value: undefined });
  });
});
