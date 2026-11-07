import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * A voice note in a group holds the member's microphone from the first tap until it is stopped.
 * Leaving the page while it was recording or paused used to keep the tracks live — the browser's
 * recording indicator stayed on with nobody looking — and every finished recording's blob URL
 * outlived the page. There is no component-rendering harness here (see readSource), so the
 * release is checked in the page's own code: where it sits, and what it does, in order.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const COMPONENT = PAGE.slice(PAGE.indexOf('export function ChatGroupPage()'));

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `missing: ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `missing the end of: ${start}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('group voice notes — the microphone never outlives the page', () => {
  it('releases on unmount, from an effect that runs before the page can return anything', () => {
    // Hooks below an early return are skipped on that render, so the release must come first.
    // Both shapes: "  if (x) return …" and "  if (x) {\n    return …".
    const firstReturn = COMPONENT.search(/^ {2}(?:if \([^\n]*\) (?:\{\n {4})?)?return\b/m);
    expect(firstReturn).toBeGreaterThan(-1);
    for (const marker of ['pageMountedRef.current = false;', 'return () => URL.revokeObjectURL(audioUrl);']) {
      const at = COMPONENT.indexOf(marker);
      expect(at, marker).toBeGreaterThan(-1);
      expect(at, marker).toBeLessThan(firstReturn);
    }
  });

  it('stops the timer, the recorder and every track, with the stop handler detached first', () => {
    const release = block(COMPONENT, 'pageMountedRef.current = false;', '}, []);');
    expect(release).toContain('clearInterval(timerRef.current)');
    expect(release).toContain('recorder.stream.getTracks().forEach((track) => track.stop());');
    // Detached BEFORE stop(): a stop fired by the cleanup would otherwise create a blob URL nobody revokes.
    const detach = release.indexOf('recorder.onstop = null;');
    const stop = release.indexOf("if (recorder.state !== 'inactive') recorder.stop();");
    expect(detach).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(detach);
    expect(release.indexOf('recorder.stream.getTracks()')).toBeGreaterThan(stop);
  });

  it('closes a microphone that was granted after the page was left, or that the recorder could not use', () => {
    const start = block(COMPONENT, 'const startRecording = async () => {', 'const pauseRecording = () => {');
    const granted = start.indexOf('await requestUserMedia({ audio: true });');
    const check = start.indexOf('if (!pageMountedRef.current) {');
    expect(granted).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(granted);
    expect(start.indexOf('stream.getTracks().forEach((track) => track.stop());', check)).toBeGreaterThan(check);
    expect(start.indexOf('new MediaRecorder(stream')).toBeGreaterThan(check);
    expect(block(start, '} catch (err) {', "addToast(t('toastErrMicrophone')")).toContain('stream?.getTracks().forEach((track) => track.stop());');
  });

  it('revokes each preview URL once it is no longer the one shown, and on unmount', () => {
    expect(COMPONENT).toMatch(/useEffect\(\(\) => \{\n\s+if \(!audioUrl\) return;\n\s+return \(\) => URL\.revokeObjectURL\(audioUrl\);\n\s+\}, \[audioUrl\]\);/);
  });
});
