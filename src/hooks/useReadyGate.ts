import { useEffect, useState } from 'react';

/**
 * Holds a section on its skeleton until everything it draws is known — or until a deadline,
 * so a slow request can never keep it hidden.
 *
 * Once open, it stays open: a later refetch that briefly reports "not ready" must not put the
 * skeleton back over content the reader is already looking at.
 *
 * Returns true on the very render that `ready` becomes true (no extra frame of skeleton).
 */
export function useReadyGate(ready: boolean, deadlineMs: number): boolean {
  const [open, setOpen] = useState(ready);

  useEffect(() => {
    if (ready && !open) setOpen(true);
  }, [open, ready]);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setOpen(true), deadlineMs);
    return () => clearTimeout(timer);
  }, [deadlineMs, open]);

  return open || ready;
}
