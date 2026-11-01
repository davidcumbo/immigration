// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }));

import { GroupAboutCard, GroupInfoScreen, GroupMembersScreen, GroupRow, GroupRulesScreen } from './GroupScreens';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(node));
const click = (element: Element | null | undefined) => act(() => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const row = (label: string) => Array.from(host.querySelectorAll('.ui-list-row')).find((r) => r.querySelector('.ui-list-title')?.textContent?.startsWith(label));

describe('a row of a group screen', () => {
  it('is a button with a chevron when it opens something, and a plain row when it does not', () => {
    const open = vi.fn();
    render(<><GroupRow label="Regras" onClick={open} /><GroupRow label="Temas" value="4" /></>);
    const [button, plain] = Array.from(host.querySelectorAll('.ui-list-row'));
    expect(button.tagName).toBe('BUTTON');
    expect(button.querySelector('.ui-list-chevron')).not.toBeNull();
    click(button);
    expect(open).toHaveBeenCalledTimes(1);
    expect(plain.tagName).toBe('DIV');
    expect(plain.querySelector('.ui-list-chevron')).toBeNull();
    expect(plain.querySelector('.ui-list-value')!.textContent).toBe('4');
  });

  it('colours the icon of a row that adds something, and waits while it works', () => {
    const Icon = (props: { className?: string }) => <svg data-testid="icon" className={props.className} />;
    render(<GroupRow icon={Icon as never} accent label="Novo tema" onClick={() => {}} disabled />);
    expect(host.querySelector('[data-testid="icon"]')!.getAttribute('class')).toContain('ui-list-icon--accent');
    expect((host.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('what the group is', () => {
  it('shows the description, then the figures as rows, and the way to the members only when it is given', () => {
    const open = vi.fn();
    render(<GroupAboutCard membersCount={1842} topicsCount={4} createdAt="2026-03-31T10:00:00Z" onOpenMembers={open}>Um espaço para angolanos</GroupAboutCard>);
    expect(host.querySelector('.ui-card .ui-list-desc')!.textContent).toBe('Um espaço para angolanos');
    expect(row('groupInfoMembers')!.querySelector('.ui-list-value')!.textContent).toBe((1842).toLocaleString('pt'));
    expect(row('groupInfoTopics')!.querySelector('.ui-list-value')!.textContent).toBe('4');
    expect(row('createdOn')!.querySelector('.ui-list-value')!.textContent).toBe('31/03/2026');
    click(row('groupInfoMembers'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('shows no members figure as a dash while it is unknown, and no row for a group with no date', () => {
    render(<GroupAboutCard membersCount={null} topicsCount={1} createdAt={null}>x</GroupAboutCard>);
    expect(row('groupInfoMembers')!.querySelector('.ui-list-value')!.textContent).toBe('—');
    expect(row('groupInfoMembers')!.tagName).toBe('DIV');
    expect(row('createdOn')).toBeUndefined();
  });
});

describe('the group information screen', () => {
  const props = {
    avatar: <span>A</span>, color: '#1d9bf0', name: 'Angolanos em Portugal', membersCount: 842, topicsCount: 4,
    description: 'Descrição', createdAt: null, canManageMembers: false, canLeave: true,
    onOpenMembers: vi.fn(), onOpenRules: vi.fn(), onShare: vi.fn(), onLeave: vi.fn(),
  };

  it('is a summary card, then groups of rows under bold headings, with leaving as the last group', () => {
    render(<GroupInfoScreen {...props} />);
    expect(host.querySelector('.ui-list-page > .ui-card .settings-name')!.textContent).toBe('Angolanos em Portugal');
    expect(Array.from(host.querySelectorAll('h2.ui-list-heading')).map((h) => h.textContent)).toEqual(['aboutTheCommunity', 'community', 'dangerZone']);
    const sections = Array.from(host.querySelectorAll('.ui-list-page > section'));
    expect(sections.at(-1)!.querySelector('.ui-list-title')!.textContent).toBe('leaveGroupBtn');
  });

  it('runs the action of the row that is pressed', () => {
    render(<GroupInfoScreen {...props} />);
    click(row('viewGroupRules'));
    click(row('groupShare'));
    click(row('leaveGroupBtn'));
    expect(props.onOpenRules).toHaveBeenCalledTimes(1);
    expect(props.onShare).toHaveBeenCalledTimes(1);
    expect(props.onLeave).toHaveBeenCalledTimes(1);
  });

  it('offers the members only to whoever manages the group, and leaving only to a member who is not its creator', () => {
    render(<GroupInfoScreen {...props} canManageMembers canLeave={false} />);
    click(row('manageMembers'));
    expect(props.onOpenMembers).toHaveBeenCalledTimes(1);
    expect(row('leaveGroupBtn')).toBeUndefined();
    expect(host.querySelectorAll('h2.ui-list-heading')).toHaveLength(2);
    render(<GroupInfoScreen {...props} />);
    expect(row('manageMembers')).toBeUndefined();
  });
});

describe('the member list screen', () => {
  const members = [
    { id: 'm1', user_id: 'u1', joined_at: '2026-04-02T10:00:00Z', profile: { full_name: 'Daniel Paulo', avatar_url: null } },
    { id: 'm2', user_id: 'u2', joined_at: '2026-05-02T10:00:00Z', profile: { full_name: 'Ana Ferreira', avatar_url: null } },
    { id: 'm3', user_id: 'u3', joined_at: null, profile: null },
  ];
  const base = { members, loading: false, loadingMore: false, hasMore: false, creatorId: 'u1', viewerId: 'u9', onOpenProfile: vi.fn(), onRemove: vi.fn(), onMore: vi.fn() };

  it('is one row per member, the creator marked, and a remove control for every member but the creator and the viewer', () => {
    render(<GroupMembersScreen {...base} viewerId="u3" />);
    expect(host.querySelectorAll('.ui-card .ui-list-row')).toHaveLength(3);
    expect(row('Daniel Paulo')!.querySelector('.ui-chip')!.textContent).toBe('creator');
    expect(row('Daniel Paulo')!.querySelector('.ui-control')).toBeNull();
    expect(row('Ana Ferreira')!.querySelector('.ui-control')).not.toBeNull();
    expect(row('groupMemberFallback')!.querySelector('.ui-control')).toBeNull();
    expect(host.querySelectorAll('.ui-card .ui-control')).toHaveLength(1);
  });

  it('opens a profile from the person, and asks to remove from the control', () => {
    render(<GroupMembersScreen {...base} />);
    click(row('Ana Ferreira')!.querySelector('button.flex'));
    expect(base.onOpenProfile).toHaveBeenCalledWith('u2');
    click(row('Ana Ferreira')!.querySelector('.ui-control'));
    expect(base.onRemove).toHaveBeenCalledWith('u2', 'Ana Ferreira');
  });

  it('writes a member without a name as "member" and a missing join date as nothing', () => {
    render(<GroupMembersScreen {...base} />);
    expect(row('groupMemberFallback')!.querySelector('.ui-list-desc')).toBeNull();
    // The mocked t() answers with the key, so the date is checked where it is built: a joined member has a line.
    expect(row('Ana Ferreira')!.querySelector('.ui-list-desc')!.textContent).toBe('groupMemberSince');
  });

  it('shows rows in the shape of the real ones while it loads, and says so when there is nobody', () => {
    render(<GroupMembersScreen {...base} loading />);
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(host.querySelectorAll('.ui-card .ui-list-row')).toHaveLength(4);
    render(<GroupMembersScreen {...base} members={[]} />);
    expect(host.querySelector('.ui-card')!.textContent).toBe('noOtherMemberFound');
  });

  it('asks for the next page only when there is one, and waits while it is read', () => {
    render(<GroupMembersScreen {...base} />);
    expect(host.querySelector('.ui-pill')).toBeNull();
    render(<GroupMembersScreen {...base} hasMore />);
    click(host.querySelector('.ui-pill'));
    expect(base.onMore).toHaveBeenCalledTimes(1);
    render(<GroupMembersScreen {...base} hasMore loadingMore />);
    expect((host.querySelector('.ui-pill') as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders a name a member wrote as text, never as markup', () => {
    render(<GroupMembersScreen {...base} members={[{ id: 'x', user_id: 'u5', profile: { full_name: '<img src=x onerror=alert(1)>' } }]} />);
    expect(host.querySelector('img')).toBeNull();
    expect(row('<img')!.querySelector('.ui-list-title')!.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});

describe('the rules screen', () => {
  it('numbers the four rules, each with what it asks', () => {
    render(<GroupRulesScreen />);
    const titles = Array.from(host.querySelectorAll('.ui-card .ui-list-title')).map((t) => t.textContent);
    expect(titles).toEqual(['1. mutualRespect', '2. noSpamSelfPromotion', '3. helpAndSharing', '4. relevantTopics']);
    expect(Array.from(host.querySelectorAll('.ui-card .ui-list-desc')).map((d) => d.textContent)).toEqual(['ruleRespectBody', 'ruleSpamBody', 'ruleHelpBody', 'ruleRelevantBody']);
  });
});
