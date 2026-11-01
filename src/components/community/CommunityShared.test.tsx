// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }));
vi.mock('../../lib/communityClient', () => ({ CommunityError: class extends Error {} }));

import { Badge, EmptyState, FactRows, ListRow, Pagination, SectionCard } from './CommunityShared';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('a section is a heading over one card of rows', () => {
  it('draws the heading, then the card, and no icon beside the heading', () => {
    render(<SectionCard title="Membros" icon={<svg data-testid="icon" />}><div className="ui-list-row">x</div></SectionCard>);
    const heading = host.querySelector('h2.ui-list-heading')!;
    expect(heading.textContent).toBe('Membros');
    expect(host.querySelector('[data-testid="icon"]')).toBeNull();
    expect(host.querySelectorAll('.ui-card')).toHaveLength(1);
    expect(host.querySelector('.ui-card')!.previousElementSibling).toBe(heading.parentElement);
  });

  it('puts the filters between the heading and the card, and a link at the end of the heading', () => {
    render(<SectionCard title="Eventos" right={<button className="ui-list-link">Ver tudo</button>} toolbar={<div data-testid="filters" />}><span /></SectionCard>);
    expect(host.querySelector('.ui-list-heading-row .ui-list-link')?.textContent).toBe('Ver tudo');
    expect(host.querySelector('[data-testid="filters"]')!.parentElement!.nextElementSibling).toBe(host.querySelector('.ui-card'));
  });
});

describe('a row of the list', () => {
  it('is a link with a chevron when it leads to a screen', () => {
    render(<ListRow to="/eventos/1" title="Jantar" hints={['Porto · 12 nov', false, null]} />);
    const row = host.querySelector('a.ui-list-row')!;
    expect(row.getAttribute('href')).toBe('/eventos/1');
    expect(row.querySelector('.ui-list-title')!.textContent).toBe('Jantar');
    expect(row.querySelectorAll('.ui-list-desc')).toHaveLength(1);
    expect(row.querySelector('.ui-list-chevron')).not.toBeNull();
  });

  it('is a button that runs its handler when it opens a dialog, and a plain row when it opens nothing', () => {
    const open = vi.fn();
    render(<><ListRow title="Ocorrência" onClick={open} /><ListRow title="Só leitura" /></>);
    const [button, plain] = Array.from(host.querySelectorAll('.ui-list-row'));
    expect(button.tagName).toBe('BUTTON');
    act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(open).toHaveBeenCalledTimes(1);
    expect(plain.tagName).toBe('DIV');
    expect(plain.querySelector('.ui-list-chevron')).toBeNull();
  });

  it('keeps the status chips and the actions under its words, and the value in its own cell', () => {
    render(<ListRow title="Ana" badges={<Badge tone="danger">Suspenso</Badge>} actions={<button>Aprovar</button>} trailing={<span>€ 12</span>} />);
    const main = host.querySelector('.ui-list-main')!;
    expect(main.querySelector('.cm-badges .ui-chip.cm-chip--danger')?.textContent).toBe('Suspenso');
    expect(main.querySelector('.cm-actions button')?.textContent).toBe('Aprovar');
    expect(host.querySelector('.ui-list-value')?.textContent).toBe('€ 12');
  });
});

describe('figures as rows', () => {
  it('shows the name and the number, and a chevron only where the host gave a way to the screen', () => {
    const open = vi.fn();
    render(<FactRows rows={[{ label: 'Membros', value: '1.284', onOpen: open }, { label: 'Cidades', value: 9 }]} />);
    const rows = Array.from(host.querySelectorAll('.ui-list-row'));
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.ui-list-value')!.textContent).toBe('1.284');
    expect(rows[0].querySelector('.ui-list-chevron')).not.toBeNull();
    expect(rows[1].querySelector('.ui-list-chevron')).toBeNull();
    act(() => rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('a list that ends or is empty', () => {
  it('says nothing is here inside the card, flat', () => {
    render(<EmptyState message="Sem membros" />);
    expect(host.querySelector('.cm-empty p')!.textContent).toBe('Sem membros');
    expect(host.querySelector('.ui-card')).toBeNull();
  });

  it('pages only when there is more than a page, with the range and two 38px pills', () => {
    const labels = { previous: 'Anterior', next: 'Seguinte', range: (from: number, to: number, total: number) => `${from}–${to} / ${total}` };
    const change = vi.fn();
    render(<Pagination offset={0} limit={25} total={25} onChange={change} labels={labels} />);
    expect(host.querySelector('.cm-pager')).toBeNull();
    render(<Pagination offset={0} limit={25} total={60} onChange={change} labels={labels} />);
    expect(host.querySelector('.cm-pager .ui-row-desc')!.textContent).toBe('1–25 / 60');
    const [previous, next] = Array.from(host.querySelectorAll<HTMLButtonElement>('.cm-pager .ui-pill'));
    expect(previous.disabled).toBe(true);
    act(() => next.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(change).toHaveBeenCalledWith(25);
  });
});
