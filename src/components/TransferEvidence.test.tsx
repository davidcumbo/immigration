// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * immitrip.com staff — Admin › Créditos (plans, packs) and Finanças › Pagamentos show each request's transfer evidence
 * through AdminTransferEvidence, and the admin's user page lists the member's payments through
 * AdminMemberTransferEvidence; "Ver no mapa" opens OpenStreetMap at the recorded point in each.
 */
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
const client = vi.hoisted(() => ({
  listMemberTransferEvidence: vi.fn(),
  listTransferEvidence: vi.fn(),
  transferEvidencePhotoUrl: vi.fn(async (id: string) => `/photo/${id}`),
  deleteTransferEvidencePhoto: vi.fn(async () => undefined),
}));
vi.mock('../lib/transferEvidenceClient', () => client);

import { AdminMemberTransferEvidence, AdminTransferEvidence, AdminTransferEvidenceRow } from './TransferEvidence';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const ITEM = {
  id: 'c4f6b4d0-3333-4a33-7777-abcdefabcdef', reference: 'HK-7F3K2Q-ANA-20261106153045S088383E0132344', created_at: '2026-11-06T15:30:40Z',
  latitude: -8.8383, longitude: 13.2344, accuracy_m: 12.4, located_at: '2026-11-06T15:30:30Z', has_photo: true,
  photo_taken_at: '2026-11-06T15:30:38Z', photo_deleted_at: null, photo_delete_reason: null, network_country: 'AO', can_delete: false,
};
const MAP = 'https://www.openstreetmap.org/?mlat=-8.8383&mlon=13.2344#map=17/-8.8383/13.2344';
let host: HTMLDivElement;
let root: Root;
const opened: unknown[][] = [];
beforeEach(() => {
  opened.length = 0;
  vi.stubGlobal('open', (...args: unknown[]) => { opened.push(args); return {}; });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const settle = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

function clickMap(expected: string) {
  const map = host.querySelector('[data-testid="evidence-map"]') as HTMLAnchorElement;
  expect(map.getAttribute('href')).toBe(expected);
  act(() => map.click());
  expect(opened).toEqual([[expected, '_blank', 'noopener,noreferrer']]);
}

describe('immitrip.com staff surfaces', () => {
  it('the queues\' panel (Créditos, Finanças): the evidence, the map at the recorded point, no deletion for a viewer', async () => {
    await act(async () => { root.render(createElement(AdminTransferEvidence, { reference: ITEM.reference, state: ITEM, onChanged: () => undefined })); });
    await settle();
    expect(host.textContent).toContain('-8.8383, 13.2344');
    expect(host.textContent).not.toContain('evidenceDeleteSelfie');
    clickMap(MAP);
  });

  it('a request whose reference has a place but no record yet: the map from the reference (south and west)', async () => {
    const reference = 'HP-ABCDEF-ANA-20261106153045S235505W0466333';
    await act(async () => { root.render(createElement(AdminTransferEvidence, { reference, state: 'none', onChanged: () => undefined })); });
    clickMap('https://www.openstreetmap.org/?mlat=-23.5505&mlon=-46.6333#map=17/-23.5505/-46.6333');
  });

  it('a request without a place: "Sem localização" and no button', async () => {
    await act(async () => { root.render(createElement(AdminTransferEvidence, { reference: 'HP-ABCDEF-ANA-20261106153045', state: 'none', onChanged: () => undefined })); });
    expect(host.textContent).toContain('evidenceNoLocation');
    expect(host.querySelector('[data-testid="evidence-map"]')).toBeNull();
  });

  it('the admin\'s user page: the member\'s payments, each with its map', async () => {
    client.listMemberTransferEvidence.mockResolvedValue([ITEM]);
    await act(async () => { root.render(createElement(AdminMemberTransferEvidence, { userId: 'u1' })); });
    await settle();
    expect(client.listMemberTransferEvidence).toHaveBeenCalledWith('u1');
    expect(host.textContent).toContain(ITEM.reference);
    expect(host.querySelector('[data-testid="transfer-evidence"]')).toBeNull();
    await act(async () => { (host.querySelector('button.te-item-toggle') as HTMLButtonElement).click(); });
    await settle();
    clickMap(MAP);
  });

  it('a queue row: collapsed with the chips and the actions, the panel on opening', async () => {
    await act(async () => {
      root.render(createElement('ul', null, createElement(AdminTransferEvidenceRow, {
        reference: ITEM.reference, state: ITEM, onChanged: () => undefined,
        head: createElement('span', { className: 'dash-row-title' }, 'Maria Santos'),
        actions: createElement('button', { type: 'button' }, 'Ativar'),
      })));
    });
    await settle();
    expect(host.textContent).toContain('Maria Santos');
    expect(host.textContent).toContain('Ativar');
    expect(host.querySelector('[data-testid="chip-selfie"]')?.textContent).toBe('evidenceSelfie ✓');
    expect(host.querySelector('[data-testid="chip-location"]')?.textContent).toBe('evidenceWhere ✓');
    expect(host.querySelector('[data-testid="transfer-evidence"]')).toBeNull();
    await act(async () => { (host.querySelector('button.te-item-toggle') as HTMLButtonElement).click(); });
    await settle();
    expect(host.querySelector('[data-testid="transfer-evidence"]')).not.toBeNull();
    clickMap(MAP);
  });

  it('every queue mounts the row for its requests', () => {
    const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    expect(read('src/pages/AdminPage.tsx').match(/<AdminTransferEvidenceRow key=\{req\.id\} reference=\{req\.reference\}/g)).toHaveLength(2);
    expect(read('src/components/AdminFinancialDashboard.tsx')).toContain('<AdminTransferEvidenceRow key={claim.id} reference={claim.reference}');
    expect(read('src/components/AdminServicePayments.tsx')).toContain('<AdminTransferEvidenceRow');
    expect(read('src/components/AdminServicePayments.tsx')).toContain('useAdminTransferEvidence');
    expect(read('src/components/AdminUserDetail.tsx')).toContain('<AdminMemberTransferEvidence userId={userId} />');
    expect(read('src/components/AdminUserDetail.tsx')).toContain('<EvidenceLocationPanel');
  });
});
