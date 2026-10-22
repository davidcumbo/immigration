import React from 'react';

/**
 * The heading of a booking step. It takes the focus when the step changes, so a screen reader
 * announces the step the customer has moved to, and the dialog's focus never stays on a control
 * that is no longer on screen.
 */
export function StepTitle({ titleRef, children }: { titleRef: React.RefObject<HTMLHeadingElement | null>; children: React.ReactNode }) {
  return (
    <h4 ref={titleRef} tabIndex={-1} className="ui-section-label mb-3 focus:outline-none">
      {children}
    </h4>
  );
}
