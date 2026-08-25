import { normalizeUserText, TEXT_LIMITS } from './textSecurity';

const PROTECTED_INPUT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url']);

function inputLimit(element: HTMLInputElement | HTMLTextAreaElement): number | null {
  const explicit = Number(element.dataset.textLimit);
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(explicit, TEXT_LIMITS.rich);
  if (element instanceof HTMLTextAreaElement) return TEXT_LIMITS.message;
  switch (element.type) {
    case 'email': return 320;
    case 'tel': return 64;
    case 'url': return TEXT_LIMITS.url;
    case 'text':
    case 'search': return TEXT_LIMITS.short;
    default: return null;
  }
}

function protectElement(element: Element): void {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
  if (element instanceof HTMLInputElement && !PROTECTED_INPUT_TYPES.has(element.type)) return;
  const limit = inputLimit(element);
  if (limit && (element.maxLength < 0 || element.maxLength > limit)) element.maxLength = limit;
}

export function installTextInputSecurity(root: Document = document): () => void {
  root.querySelectorAll('input, textarea').forEach(protectElement);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof Element)) continue;
        protectElement(node);
        node.querySelectorAll('input, textarea').forEach(protectElement);
      }
    }
  });
  observer.observe(root.documentElement, { childList: true, subtree: true });

  const onInput = (event: Event) => {
    if (event instanceof InputEvent && event.isComposing) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const limit = inputLimit(target);
    if (!limit) return;
    const safeValue = normalizeUserText(target.value, limit);
    if (safeValue !== target.value) target.value = safeValue;
  };
  root.addEventListener('input', onInput, true);

  return () => {
    observer.disconnect();
    root.removeEventListener('input', onInput, true);
  };
}
