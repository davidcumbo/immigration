import React from 'react';

/**
 * A validation or server message under a field, or at the top of an editor. Errors are always red
 * text (owner's rule, AGENTS.md): the colour token, never a fill. `role="alert"` announces it when it
 * appears, and it draws nothing when there is no message, so a caller can render it unconditionally.
 */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p role="alert" className="text-xs font-semibold text-error">{message}</p>;
}
