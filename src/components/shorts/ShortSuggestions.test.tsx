// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShortPeopleSuggestions, ShortCommunitySuggestions } from './ShortSuggestions';
const mocks = vi.hoisted(() => ({ peopleSeen: vi.fn(), groupsSeen: vi.fn() }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../../lib/peopleSuggestions', () => ({ markPeopleSuggestionsSeen: mocks.peopleSeen }));
vi.mock('../../lib/communitySuggestions', () => ({ markCommunitySuggestionsSeen: mocks.groupsSeen }));
vi.mock('../PeopleSuggestions', () => ({ SuggestedPersonCard: (p: any) => <li data-surface={p.surface} data-active={p.active}>{p.person.name}</li> }));
vi.mock('../CommunitySuggestions', () => ({ SuggestedCommunityCard: (p: any) => <li data-surface={p.surface} data-active={p.active}><button onClick={() => p.onJoin(p.community.id)}>join</button></li> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined, host: HTMLDivElement;
function mount(child: React.ReactNode) {
  if (!root) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); }
  act(() => root!.render(<MemoryRouter>{child}</MemoryRouter>));
}
afterEach(() => { act(() => root?.unmount()); root = undefined; host?.remove(); mocks.peopleSeen.mockClear(); mocks.groupsSeen.mockClear(); });
const person = {
  id: 'one',
  name: 'Person',
  avatarUrl: '',
  reason: 'recent' as const,
  proofCount: 0,
  proofAvatars: [] as string[],
};
describe('Shorts suggestion slides', () => {
  it('records people exposure only on the active slide and links discovery', () => {
    const render = (active: boolean) => mount(<ShortPeopleSuggestions people={[person]} viewerId="alice" active={active} onDismiss={vi.fn()} onContinue={vi.fn()} />);
    render(false); expect(mocks.peopleSeen).not.toHaveBeenCalled();
    expect(host.querySelector('li')?.getAttribute('data-active')).toBe('false');
    render(true); expect(mocks.peopleSeen).toHaveBeenCalledWith('alice');
    expect(host.querySelector('li')?.getAttribute('data-surface')).toBe('shorts');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/people');
  });
  it('pages people into a 2×2 board with swipe dots after four cards', () => {
    const people = Array.from({ length: 9 }, (_, i) => ({ ...person, id: `p${i}`, name: `P${i}` }));
    mount(<ShortPeopleSuggestions people={people} viewerId="alice" active onDismiss={vi.fn()} onContinue={vi.fn()} />);
    expect(host.querySelectorAll('.shorts-suggestion-page')).toHaveLength(3);
    expect(host.querySelectorAll('.shorts-suggestion-page')[0].querySelectorAll('li')).toHaveLength(4);
    expect(host.querySelectorAll('.shorts-suggestion-dot')).toHaveLength(3);
    expect(host.querySelector('.shorts-suggestion-dot--active')).not.toBeNull();
  });
  it('stories people rail shows one card per page without the 2×2 board', () => {
    const people = Array.from({ length: 2 }, (_, i) => ({ ...person, id: `p${i}`, name: `P${i}` }));
    mount(<ShortPeopleSuggestions people={people} viewerId="alice" active onDismiss={vi.fn()} onContinue={vi.fn()} surface="stories" pageSize={1} />);
    expect(host.querySelectorAll('.shorts-suggestion-page')).toHaveLength(2);
    expect(host.querySelectorAll('.shorts-suggestion-page--single')).toHaveLength(2);
    expect(host.querySelectorAll('.shorts-suggestion-page')[0].querySelectorAll('li')).toHaveLength(1);
    expect(host.querySelector('li')?.getAttribute('data-surface')).toBe('stories');
  });
  it('paints a colour-wash ambient layer behind the glass tiles', () => {
    mount(<ShortPeopleSuggestions people={[{ ...person, avatarUrl: 'https://cdn.example/a.jpg' }]} viewerId="alice" active onDismiss={vi.fn()} onContinue={vi.fn()} />);
    expect(host.querySelector('.shorts-suggestion-ambient')).not.toBeNull();
    expect(host.querySelector('.shorts-suggestion-ambient-blob')).not.toBeNull();
    expect(host.querySelector('.shorts-suggestion-foreground')).not.toBeNull();
  });
  it('tracks only visible communities and preserves the join action', () => {
    const join = vi.fn(); const group = { ...person, flag: '', bannerUrl: undefined, description: '', members: 5 };
    const render = (active: boolean) => mount(<ShortCommunitySuggestions communities={[group]} viewerId="alice" active={active} onDismiss={vi.fn()} onJoin={join} busy={false} onContinue={vi.fn()} />);
    render(false); expect(mocks.groupsSeen).not.toHaveBeenCalled();
    render(true); expect(mocks.groupsSeen).toHaveBeenCalledWith('alice');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/discover-communities');
    act(() => host.querySelector('li button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(join).toHaveBeenCalledWith('one');
  });
  it('keeps a way forward after all recommendations are removed', () => {
    const next = vi.fn(); mount(<ShortPeopleSuggestions people={[]} viewerId="alice" active onDismiss={vi.fn()} onContinue={next} />);
    expect(mocks.peopleSeen).not.toHaveBeenCalled();
    act(() => host.querySelector('button')!.click()); expect(next).toHaveBeenCalledOnce();
  });
});
