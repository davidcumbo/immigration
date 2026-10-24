/**
 * A bar that is stuck stays stuck when what is under it changes (the owner, 2026-10-24: tapping a
 * tab on a stuck bar "não pode mexer nada"). Used by the profile's row of circles and the Home's
 * mode bar: after the content under the bar is swapped, the page goes back to where the bar
 * sticks — the new content from its start, under a bar that has not moved.
 *
 * `naturalTop` is where the bar would sit in the document if it were not sticky, `stickyTop` its
 * sticky `top`. Returns the scroll that keeps it stuck (the next whole pixel), or null when the
 * bar is not stuck and nothing should move.
 */
export function stuckScrollTop(scrollY: number, naturalTop: number, stickyTop: number): number | null {
  const stick = naturalTop - stickyTop;
  return scrollY > stick ? Math.ceil(stick) : null;
}
