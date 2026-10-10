import { useEffect, useState } from 'react';

/**
 * Holds a section on its skeleton until everything it draws is known — or until a deadline,
 * so a slow request can never keep it hidden.
 *
 * Once open, it stays open: a later refetch that briefly reports "not ready" must not put the
 * skeleton back over content the reader is already looking at.
 *
 * Returns true on the very render that `ready` becomes true (no extra frame of skeleton).
 *
 * `armed` (default true) holds the deadline back: the clock only starts once it is true, so a
 * section that is itself waiting for something else first (the Home strips waiting for the
 * feed's first answer) gets its full deadline from that moment, not from mount.
 */
export function useReadyGate(ready: boolean, deadlineMs: number, armed: boolean = true): boolean {
  const [open, setOpen] = useState(ready);

  useEffect(() => {
    if (ready && !open) setOpen(true);
  }, [open, ready]);

  useEffect(() => {
    if (open || !armed) return;
    const timer = setTimeout(() => setOpen(true), deadlineMs);
    return () => clearTimeout(timer);
  }, [armed, deadlineMs, open]);

  return open || ready;
}
