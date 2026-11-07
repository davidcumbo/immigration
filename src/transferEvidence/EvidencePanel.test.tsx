// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransferEvidencePanel, type EvidenceState, type EvidenceWords, type TransferEvidenceItem } from './EvidencePanel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const WORDS: EvidenceWords = {
  heading: 'Prova da transferência', when: 'Data e hora', where: 'Localização', accuracy: '±{m} m', openMap: 'Ver no mapa',
  noLocation: 'Sem localização', selfie: 'Selfie', noSelfie: 'Sem selfie', selfieDeleted: 'Selfie eliminada',
  selfieExpired: 'Selfie eliminada automaticamente', openSelfie: 'Ampliar a selfie', deleteSelfie: 'Eliminar selfie',
  confirmDelete: 'Eliminar esta selfie de vez?', confirm: 'Eliminar', cancel: 'Cancelar', close: 'Fechar',
  failed: 'Não foi possível. Tente de novo.', loadFailed: 'Não foi possível ler a prova desta transferência.', network: 'Rede: {country}',
  ref: {
    prefix: 'Prefixo', code: 'Código', name: 'Nome', time: 'Data e hora', place: 'Localização',
    prefixTitle: 'Produto (prefixo)', codeTitle: 'Código único', nameTitle: 'Nome completo', timeTitle: 'Data e hora (UTC)', placeTitle: 'Localização ~10 m',
  },
};
const ITEM: TransferEvidenceItem = {
  id: 'c4f6b4d0-3333-4a33-7777-abcdefabcdef', reference: 'HK-7F3K2Q-ANA-20261106153045S088383E0132344', created_at: '2026-11-06T15:30:40Z',
  latitude: -8.8383, longitude: 13.2344, accuracy_m: 12.4, located_at: '2026-11-06T15:30:30Z', has_photo: true,
  photo_taken_at: '2026-11-06T15:30:38Z', photo_deleted_at: null, photo_delete_reason: null, network_country: 'AO', can_delete: true,
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function show(reference: string, evidence: EvidenceState, extra: { onDeletePhoto?: (id: string) => Promise<void>; onChanged?: () => void } = {}) {
  await act(async () => {
    root.render(
      <TransferEvidencePanel reference={reference} evidence={evidence} words={WORDS} locale="pt-PT"
        photoSrc={async (id) => `/api/ads/transfer-evidence/photo?id=${id}`}
        onDeletePhoto={extra.onDeletePhoto ?? (async () => undefined)} onChanged={extra.onChanged ?? (() => undefined)}
        errorClassName="text-ads-danger" />,
    );
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const text = () => host.textContent ?? '';
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement;

describe('the staff panel', () => {
  it('shows where, how precise, the map link and the selfie', async () => {
    await show(ITEM.reference, ITEM);
    expect(text()).toContain('-8.8383, 13.2344');
    expect(text()).toContain('±12 m');
    expect(text()).toContain('Rede: AO');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('https://www.openstreetmap.org/?mlat=-8.8383&mlon=13.2344#map=17/-8.8383/13.2344');
    expect(host.querySelector('.te-photo img')?.getAttribute('src')).toBe(`/api/ads/transfer-evidence/photo?id=${ITEM.id}`);
  });

  it('says clearly what is missing, and reads the moment from an old-style or stamped reference', async () => {
    await show('HP-7F3K2Q-ANA-20261106153045', 'none');
    expect(text()).toContain('Sem localização');
    expect(text()).toContain('Sem selfie');
    expect(text()).toContain('06/11/2026');
    await show('HP-ANA-7F3K2Q', 'none');
    expect(text()).toContain('—');
    await show(ITEM.reference, { ...ITEM, has_photo: false, photo_deleted_at: '2027-02-04T00:00:00Z', photo_delete_reason: 'retention' });
    expect(text()).toContain('Selfie eliminada automaticamente');
    await show(ITEM.reference, 'failed');
    expect(host.querySelector('.text-ads-danger')?.textContent).toBe(WORDS.loadFailed);
  });

  it('"Ver no mapa" opens OpenStreetMap at the recorded point — from the record, or from the reference (south and west)', async () => {
    const opened: unknown[][] = [];
    vi.stubGlobal('open', (...args: unknown[]) => { opened.push(args); return {}; });
    await show(ITEM.reference, ITEM);
    act(() => (host.querySelector('[data-testid="evidence-map"]') as HTMLAnchorElement).click());
    await show('HP-ABCDEF-ANA-20261106153045S235505W0466333', 'none');
    act(() => (host.querySelector('[data-testid="evidence-map"]') as HTMLAnchorElement).click());
    vi.unstubAllGlobals();
    expect(opened).toEqual([
      ['https://www.openstreetmap.org/?mlat=-8.8383&mlon=13.2344#map=17/-8.8383/13.2344', '_blank', 'noopener,noreferrer'],
      ['https://www.openstreetmap.org/?mlat=-23.5505&mlon=-46.6333#map=17/-23.5505/-46.6333', '_blank', 'noopener,noreferrer'],
    ]);
    await show('HP-ABCDEF-ANA-20261106153045', 'none');
    expect(host.querySelector('[data-testid="evidence-map"]')).toBeNull();
  });

  it('offers no deletion to staff who may only look', async () => {
    await show(ITEM.reference, { ...ITEM, can_delete: false });
    expect(host.querySelector('.te-photo img')).not.toBeNull();
    expect(button('Eliminar selfie')).toBeUndefined();
  });

  it('deletes the selfie only after the confirmation, then asks the queue to read again', async () => {
    const onDeletePhoto = vi.fn(async () => undefined);
    const onChanged = vi.fn();
    await show(ITEM.reference, ITEM, { onDeletePhoto, onChanged });
    await act(async () => { button('Eliminar selfie').click(); });
    expect(onDeletePhoto).not.toHaveBeenCalled();
    expect(text()).toContain('Eliminar esta selfie de vez?');
    await act(async () => { button('Eliminar').click(); });
    expect(onDeletePhoto).toHaveBeenCalledWith(ITEM.id);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});
