/**
 * Keep a modal sheet inside the visual viewport while the soft keyboard is
 * open (iOS Safari especially). Without this, focusing a field scrolls the
 * layout so the dialog title slides under the browser chrome.
 *
 * Pins the backdrop to `visualViewport` and scrolls only the modal body so the
 * focused control stays visible under a fixed header.
 */
export function bindModalKeyboardFit(opts: {
  backdrop: HTMLElement;
  panel: HTMLElement;
  body: HTMLElement | null;
}): () => void {
  const { backdrop, panel, body } = opts;

  const clear = () => {
    backdrop.style.removeProperty('top');
    backdrop.style.removeProperty('bottom');
    backdrop.style.removeProperty('height');
    backdrop.style.removeProperty('max-height');
    panel.style.removeProperty('max-height');
  };

  const apply = () => {
    const vv = window.visualViewport;
    if (!vv) {
      clear();
      return;
    }
    const top = Math.max(0, Math.round(vv.offsetTop));
    const height = Math.max(0, Math.round(vv.height));
    // Override `inset-0` so the sheet cannot sit under the keyboard.
    backdrop.style.top = `${top}px`;
    backdrop.style.bottom = 'auto';
    backdrop.style.height = `${height}px`;
    backdrop.style.maxHeight = `${height}px`;
    panel.style.maxHeight = `${height}px`;
  };

  const scrollFieldIntoBody = (target: HTMLElement) => {
    if (!body || !body.contains(target)) return;
    // Prefer scrolling the modal body — never the document behind the lock.
    const bodyRect = body.getBoundingClientRect();
    const fieldRect = target.getBoundingClientRect();
    const pad = 12;
    if (fieldRect.top < bodyRect.top + pad) {
      body.scrollTop -= bodyRect.top + pad - fieldRect.top;
    } else if (fieldRect.bottom > bodyRect.bottom - pad) {
      body.scrollTop += fieldRect.bottom - (bodyRect.bottom - pad);
    }
  };

  let focusTimer: ReturnType<typeof setTimeout> | null = null;
  const onFocusIn = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (focusTimer) clearTimeout(focusTimer);
    // Wait for the keyboard animation / visualViewport settle.
    focusTimer = setTimeout(() => {
      apply();
      scrollFieldIntoBody(target);
      // Second pass after iOS finishes shifting the visual viewport.
      focusTimer = setTimeout(() => {
        apply();
        scrollFieldIntoBody(target);
      }, 120);
    }, 60);
  };

  apply();
  const vv = window.visualViewport;
  vv?.addEventListener('resize', apply);
  vv?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
  panel.addEventListener('focusin', onFocusIn);

  return () => {
    if (focusTimer) clearTimeout(focusTimer);
    vv?.removeEventListener('resize', apply);
    vv?.removeEventListener('scroll', apply);
    window.removeEventListener('resize', apply);
    panel.removeEventListener('focusin', onFocusIn);
    clear();
  };
}
