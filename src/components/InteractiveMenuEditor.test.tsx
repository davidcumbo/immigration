// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import type { InteractiveMenuData } from './InteractiveMenu';

const mocks = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));

import { InteractiveMenuEditor } from './InteractiveMenuEditor';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SERVICE_ID = '11111111-1111-4111-8111-111111111111';
const MENTORIA_ID = '22222222-2222-4222-8222-222222222222';

const initial = (): InteractiveMenuData => ({
  business_id: 'b1',
  description: 'Acompanhamento humano e transparente.',
  color: '#2563eb',
  checklist: ['Passaporte válido'],
  immigrationFeatures: { showTimeline: true, requiredDocumentsHelper: false, embassyLinks: [{ label: 'Portal AIMA', url: 'https://aima.gov.pt' }] },
  services: [{
    id: SERVICE_ID, name: 'Consulta de visto', price: 250, currency: 'USD', description: 'Análise do perfil.',
    includes: ['Consultoria inicial'], steps: ['Triagem'], time: '30 dias', requirements: ['Passaporte'], urgencyLevel: 'standard',
  }],
  packages: [{ id: MENTORIA_ID, name: 'Mentoria', price: 900, currency: 'EUR', benefits: [], type: 'standard' }],
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onSave = vi.fn();
const onClose = vi.fn();
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  onSave.mockReset();
  onClose.mockReset();
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

async function render(data: InteractiveMenuData = initial(), isSaving = false) {
  await act(async () => { root.render(<InteractiveMenuEditor initialData={data} onSave={onSave} onClose={onClose} isSaving={isSaving} />); });
}

const dialogs = () => Array.from(document.body.querySelectorAll<HTMLElement>('[role="dialog"]'));
const front = () => dialogs()[dialogs().length - 1];
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
const click = async (element: Element | null | undefined) => { await act(async () => { (element as HTMLElement).click(); }); };
const row = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll<HTMLElement>('.ui-list-row')).find((node) => text(node.querySelector('.ui-list-title'))?.startsWith(label));
const button = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((node) => text(node) === label);
const fieldOf = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll('.ui-field')).find((node) => text(node.querySelector('.ui-field-label')) === label);

async function type(element: Element | null | undefined, value: string) {
  const input = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}

async function enter(input: Element | null | undefined) {
  await act(async () => { input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
}

async function publish() {
  await click(button(dialogs()[0], 'publishServiceMenu'));
  return onSave.mock.calls[onSave.mock.calls.length - 1][0] as InteractiveMenuData;
}

describe('the menu editor, laid out as Settings is', () => {
  it('opens as the platform dialog with groups of rows: style, services, plans, extras', async () => {
    await render();
    expect(dialogs()).toHaveLength(1);
    expect(text(dialogs()[0].querySelector('.ui-sheet-head'))).toContain('menuConfigurator');
    const labels = Array.from(dialogs()[0].querySelectorAll('h2.ui-section-label')).map((node) => text(node));
    expect(labels).toEqual(['flyerStyle', 'services', 'plans', 'migrationExtras']);
    const rows = Array.from(dialogs()[0].querySelectorAll('.ui-list-row')).map((node) => text(node.querySelector('.ui-list-title')));
    expect(rows).toEqual([
      'profileColorPalette', 'mainDescription', 'Consulta de visto', 'addNewServiceToFeed',
      'Consultoria', 'Mentoria', 'Assessoria', 'processTimeline', 'documentaryHelp', 'generalChecklist', 'officialPortalsEmbassies',
    ]);
  });

  it('shows what each row holds: the price and counts of a service, the stored price of a plan', async () => {
    await render();
    const dialog = dialogs()[0];
    expect(text(row(dialog, 'Consulta de visto')!.querySelector('.ui-list-desc'))).toBe('USD 250 · 1 included · 1 steps · 1 requirements');
    expect(text(row(dialog, 'Mentoria')!.querySelector('.ui-list-desc'))).toBe('EUR 900 · STANDARD');
    expect(text(row(dialog, 'Consultoria')!.querySelector('.ui-list-desc'))).toBe('USD 250 · BASIC');
    expect(text(row(dialog, 'generalChecklist')!.querySelector('.ui-list-value'))).toBe('1');
  });

  it('keeps no palette colour, amber or hand-rolled box in its own markup', () => {
    const source = readSource('src/components/InteractiveMenuEditor.tsx');
    expect(source).not.toMatch(/\b(?:bg|text|border|ring)-(?:blue|amber|red|yellow|slate|gray|zinc)-\d/);
    expect(source).not.toMatch(/rounded-(?:sm|md|lg|xl|2xl)\b/);
    expect(source).not.toContain('HelpTooltip');
  });

  it('closes without saving from the exit button, and publishes what was edited from the other', async () => {
    await render();
    await click(button(dialogs()[0], 'exitWithoutSaving'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect((await publish()).description).toBe('Acompanhamento humano e transparente.');
  });

  it('disables publishing while a save is under way', async () => {
    await render(initial(), true);
    expect(button(dialogs()[0], 'publishServiceMenu')!.disabled).toBe(true);
    expect(dialogs()[0].querySelector('.animate-spin')).not.toBeNull();
  });

  it('merges the three fixed plans with the stored ones, keeping a stored id and price', async () => {
    await render();
    const data = await publish();
    expect(data.packages.map((pkg) => [pkg.name, pkg.price, pkg.currency])).toEqual([['Consultoria', 250, 'USD'], ['Mentoria', 900, 'EUR'], ['Assessoria', 1500, 'USD']]);
    expect(data.packages[1].id).toBe(MENTORIA_ID);
    expect(data.packages[0].id.length).toBeLessThanOrEqual(10);
  });
});

describe('the sheets the rows open', () => {
  it('picks the flyer colour from the palette: one check on the chosen colour, the choice is published', async () => {
    await render();
    await click(row(dialogs()[0], 'profileColorPalette'));
    expect(dialogs()).toHaveLength(2);
    const swatches = Array.from(front().querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
    expect(swatches).toHaveLength(20);
    expect(swatches.filter((swatch) => swatch.getAttribute('aria-pressed') === 'true').map((swatch) => swatch.getAttribute('aria-label'))).toEqual(['#2563eb']);
    expect(front().querySelectorAll('button[aria-pressed] svg')).toHaveLength(1);
    await click(swatches.find((swatch) => swatch.getAttribute('aria-label') === '#10b981'));
    expect(front().querySelector('button[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('#10b981');
    expect((await publish()).color).toBe('#10b981');
  });

  it('edits the description in a field row, and the list row shows it', async () => {
    await render();
    await click(row(dialogs()[0], 'mainDescription'));
    const field = fieldOf(front(), 'mainDescription')!;
    await type(field.querySelector('textarea'), 'Nova descrição');
    await click(front().querySelector('.ui-sheet-head .ui-control'));
    expect(dialogs()).toHaveLength(1);
    expect(text(row(dialogs()[0], 'mainDescription')!.querySelector('.ui-list-desc'))).toBe('Nova descrição');
    expect((await publish()).description).toBe('Nova descrição');
  });

  it('closes only the sheet on Escape, and the editor itself with the next one', async () => {
    await render();
    await click(row(dialogs()[0], 'mainDescription'));
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(dialogs()).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('edits a service as label-and-control rows and publishes the changes', async () => {
    await render();
    await click(row(dialogs()[0], 'Consulta de visto'));
    const sheet = front();
    await type(fieldOf(sheet, 'serviceName')!.querySelector('input'), 'Visto D7');
    await type(fieldOf(sheet, 'price')!.querySelector('input'), '300');
    await type(fieldOf(sheet, 'currency')!.querySelector('select'), 'EUR');
    await type(fieldOf(sheet, 'urgency')!.querySelector('select'), 'urgent');
    await type(fieldOf(sheet, 'deadline')!.querySelector('input'), '2 meses');
    await type(fieldOf(sheet, 'description')!.querySelector('textarea'), 'Novo texto');
    await click(sheet.querySelector('.ui-sheet-head .ui-control'));
    const [service] = (await publish()).services;
    expect(service).toMatchObject({ id: SERVICE_ID, name: 'Visto D7', price: 300, currency: 'EUR', urgencyLevel: 'urgent', time: '2 meses', description: 'Novo texto' });
  });

  it('reads a price that is not a number as 0, as it always did', async () => {
    await render();
    await click(row(dialogs()[0], 'Consulta de visto'));
    await type(fieldOf(front(), 'price')!.querySelector('input'), '');
    await click(front().querySelector('.ui-sheet-head .ui-control'));
    expect((await publish()).services[0].price).toBe(0);
  });

  it('adds to a service list with Enter or with the round control, ignores blanks, and removes an item', async () => {
    await render();
    await click(row(dialogs()[0], 'Consulta de visto'));
    const sheet = front();
    const inputs = Array.from(sheet.querySelectorAll<HTMLInputElement>('.ui-card input.ui-input'));
    expect(inputs).toHaveLength(3);
    const [includesInput, stepsInput, requirementsInput] = inputs;
    await type(includesInput, '  Revisão final  ');
    await enter(includesInput);
    await type(stepsInput, '   ');
    await enter(stepsInput);
    await type(requirementsInput, 'Foto');
    await click(requirementsInput.parentElement!.querySelector('.ui-control--primary'));
    const stepRows = (index: number) => Array.from(sheet.querySelectorAll('.ui-card')).filter((card) => card.querySelector('input.ui-input'))[index].querySelectorAll('.ui-row-title');
    expect(Array.from(stepRows(0)).map((node) => text(node))).toEqual(['Consultoria inicial', 'Revisão final']);
    expect(Array.from(stepRows(1)).map((node) => text(node))).toEqual(['1. Triagem']);
    expect(Array.from(stepRows(2)).map((node) => text(node))).toEqual(['Passaporte', 'Foto']);
    await click(sheet.querySelector('button[aria-label="remove: Triagem"]'));
    const [service] = (await publish()).services;
    expect(service.includes).toEqual(['Consultoria inicial', 'Revisão final']);
    expect(service.steps).toEqual([]);
    expect(service.requirements).toEqual(['Passaporte', 'Foto']);
  });

  it('adds a service from the list, opens its own sheet, and publishes it with a client-side id', async () => {
    await render();
    await click(row(dialogs()[0], 'addNewServiceToFeed'));
    expect(dialogs()).toHaveLength(2);
    await type(fieldOf(front(), 'serviceName')!.querySelector('input'), 'Novo serviço');
    await click(front().querySelector('.ui-sheet-head .ui-control'));
    expect(row(dialogs()[0], 'Novo serviço')).toBeDefined();
    const data = await publish();
    expect(data.services).toHaveLength(2);
    expect(data.services[1]).toMatchObject({ name: 'Novo serviço', price: 0, currency: 'USD', urgencyLevel: 'standard', includes: [], steps: [], requirements: [] });
    // The saver tells a row made here from a stored one by an id of 10 characters or fewer.
    expect(data.services[1].id.length).toBeLessThanOrEqual(10);
  });

  it('deletes a service from its own sheet and closes the sheet', async () => {
    await render();
    await click(row(dialogs()[0], 'Consulta de visto'));
    await click(button(front(), 'delete'));
    expect(dialogs()).toHaveLength(1);
    expect(row(dialogs()[0], 'Consulta de visto')).toBeUndefined();
    expect((await publish()).services).toEqual([]);
  });

  it('changes a plan\'s currency and price, and lists its benefits without any field to edit them', async () => {
    await render();
    await click(row(dialogs()[0], 'Mentoria'));
    const sheet = front();
    expect(text(sheet.querySelector('.ui-sheet-head'))).toContain('Mentoria');
    await type(fieldOf(sheet, 'configureCurrency')!.querySelector('select'), 'BRL');
    await type(fieldOf(sheet, 'adjustPriceFees')!.querySelector('input'), '1200');
    expect(sheet.querySelectorAll('ul.ui-card > li')).toHaveLength(22);
    expect(sheet.querySelectorAll('ul.ui-card input, ul.ui-card textarea')).toHaveLength(0);
    await click(sheet.querySelector('.ui-sheet-head .ui-control'));
    const mentoria = (await publish()).packages.find((pkg) => pkg.name === 'Mentoria');
    expect(mentoria).toMatchObject({ currency: 'BRL', price: 1200, id: MENTORIA_ID });
  });

  it('flips the two public-page switches from the list', async () => {
    await render();
    const switches = Array.from(dialogs()[0].querySelectorAll<HTMLButtonElement>('button[role="switch"]'));
    expect(switches.map((node) => [node.getAttribute('aria-label'), node.getAttribute('aria-checked')])).toEqual([['processTimeline', 'true'], ['documentaryHelp', 'false']]);
    await click(switches[0]);
    await click(switches[1]);
    const features = (await publish()).immigrationFeatures;
    expect([features.showTimeline, features.requiredDocumentsHelper]).toEqual([false, true]);
  });

  it('edits the general checklist as rows', async () => {
    await render();
    await click(row(dialogs()[0], 'generalChecklist'));
    const input = front().querySelector<HTMLInputElement>('input.ui-input')!;
    await type(input, 'Certidão de nascimento');
    await enter(input);
    expect(Array.from(front().querySelectorAll('.ui-row-title')).map((node) => text(node))).toEqual(['Passaporte válido', 'Certidão de nascimento']);
    await click(front().querySelector('button[aria-label="remove: Passaporte válido"]'));
    expect((await publish()).checklist).toEqual(['Certidão de nascimento']);
  });
});

describe('the official links sheet', () => {
  const linkInputs = () => Array.from(front().querySelectorAll<HTMLInputElement>('.ui-field input'));

  it('shows a link that cannot be opened in red, never one that can', async () => {
    await render();
    await click(row(dialogs()[0], 'officialPortalsEmbassies'));
    expect(front().querySelector('[role="alert"]')).toBeNull();
    const url = linkInputs()[1];
    expect(url.getAttribute('aria-invalid')).toBeNull();
    await type(url, 'javascript:alert(1)');
    expect(url.getAttribute('aria-invalid')).toBe('true');
    const alert = front().querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('menuLinkInvalid');
    expect(alert?.className).toContain('text-error');
    await type(url, 'https://aima.gov.pt/pt');
    expect(front().querySelector('[role="alert"]')).toBeNull();
  });

  it('adds, edits and removes links without touching the others', async () => {
    await render();
    await click(row(dialogs()[0], 'officialPortalsEmbassies'));
    await click(button(front(), 'addLink'));
    const [, , label, url] = linkInputs();
    await type(label, 'Consulado');
    await type(url, 'https://consulado.example/pt');
    await click(button(front(), 'delete'));
    expect((await publish()).immigrationFeatures.embassyLinks).toEqual([{ label: 'Consulado', url: 'https://consulado.example/pt' }]);
  });
});
