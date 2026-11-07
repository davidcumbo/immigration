// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EvidenceRow } from './EvidenceRow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function render(open = 0) {
  act(() => {
    root.render(
      <ul>
        <EvidenceRow label="Prova da transferência" head={<span className="dash-row-title">Maria Santos</span>} chips={<span className="dash-chip">Selfie ✓</span>}
          actions={<button type="button" className="dash-btn">Ativar</button>} testId="row">
          <p data-testid="body">a prova</p>
        </EvidenceRow>
      </ul>,
    );
  });
  const toggle = host.querySelector('button.te-item-toggle') as HTMLButtonElement;
  for (let i = 0; i < open; i += 1) act(() => toggle.click());
  return toggle;
}

describe('EvidenceRow', () => {
  it('is a collapsed row with the head, the chips and the actions; the body is drawn only when first opened', () => {
    render();
    const row = host.querySelector('[data-testid="row"]') as HTMLElement;
    expect(row.dataset.open).toBe('false');
    expect(host.querySelector('button.te-item-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).toContain('Maria Santos');
    expect(host.textContent).toContain('Selfie ✓');
    expect(host.textContent).toContain('Ativar');
    expect(host.querySelector('[data-testid="body"]')).toBeNull();
    // The action is not inside the control (no nested buttons).
    expect(host.querySelector('button.te-item-toggle button')).toBeNull();
  });

  it('opens in place with aria-expanded and aria-controls, and the body stays drawn when it closes again', () => {
    const toggle = render(1);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(body.getAttribute('aria-hidden')).toBe('false');
    expect(body.textContent).toContain('a prova');
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.getAttribute('aria-hidden')).toBe('true');
    expect(body.textContent).toContain('a prova');
    expect((host.querySelector('[data-testid="row"]') as HTMLElement).dataset.open).toBe('false');
  });

  it('names what it opens for the screen reader', () => {
    const toggle = render();
    expect(toggle.textContent).toContain('Prova da transferência');
  });
});
