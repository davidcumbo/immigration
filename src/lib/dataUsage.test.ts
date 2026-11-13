// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dataSaverChosen, dataSaverOn, setDataSaver, subscribeDataUsage, systemSaveData } from './dataUsage';

describe('data saver', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    setDataSaver(false);
    localStorage.clear();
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
