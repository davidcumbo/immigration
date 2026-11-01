// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  reportPanfiloRequest: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/panfiloHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloHub')>()),
  reportPanfiloRequest: harness.reportPanfiloRequest,
}));
vi.mock('../ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title }, children, React.createElement('footer', null, footer)),
  };
});

import { PanfiloReportDialog } from './PanfiloReportDialog';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onClose = vi.fn();

function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(PanfiloReportDialog, { recipientId: 'r1', onClose }))));
}

const buttonWith = (text: string) => {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === text);
  if (!button) throw new Error(`no button ${text}`);
  return button;
};
const radios = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  harness.reportPanfiloRequest.mockReset();
  harness.addToast.mockReset();
  onClose.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('reporting a Panfilo.ai request', () => {
  it('offers the platform\'s reason codes without "other": nothing a specialist types reaches staff', () => {
    render();
    const labels = radios().map((radio) => radio.textContent);
    expect(labels.length).toBeGreaterThan(5);
    expect(labels).toContain('reportReasonSpam');
    expect(labels).not.toContain('reportReasonOther');
    expect(host!.querySelector('textarea, input')).toBeNull();
    expect(buttonWith('panfiloRequestReport').disabled).toBe(true);
  });

  it('brings the dashboard\'s tokens into the platform dialog: its content and its buttons', () => {
    render();
    expect(host!.querySelector('.dash.hubd-dialog .ui-chips')).not.toBeNull();
    const footer = host!.querySelector('footer');
    expect(footer?.querySelector('.dash.hubd-scope')).not.toBeNull();
    expect(Array.from(footer?.querySelectorAll('.dash-btn') ?? []).map((button) => button.textContent)).toEqual(['cancel', 'panfiloRequestReport']);
    expect(footer?.querySelector('.dash-btn--ink')?.textContent).toBe('panfiloRequestReport');
  });

  it('sends the chosen code for this request and says the report went to staff', async () => {
    harness.reportPanfiloRequest.mockResolvedValue(undefined);
    render();
    await click(radios().find((radio) => radio.textContent === 'reportReasonSpam')!);
    await click(buttonWith('panfiloRequestReport'));
    expect(harness.reportPanfiloRequest).toHaveBeenCalledWith('r1', 'spam');
    expect(harness.addToast).toHaveBeenCalledWith('panfiloReportSent', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('writes a refusal in red and stays open', async () => {
    harness.reportPanfiloRequest.mockRejectedValue({ code: '53400', message: 'Too many requests.' });
    render();
    await click(radios()[0]);
    await click(buttonWith('panfiloRequestReport'));
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('schedulingRateLimited');
    expect(alert?.className).toContain('text-error');
    expect(onClose).not.toHaveBeenCalled();
  });
});
