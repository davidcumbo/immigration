/**
 * The screens of a community group's page (/chat-group/:id), addressed by `?section=` as Settings addresses its own
 * (hooks/useSectionScreen): the page is the group and its topics, and the group's information, its members and its
 * rules are screens of their own. Back returns to the page, and any other surface can link straight to a screen. A
 * value the page does not know is ignored, so a stale link lands on the group instead of on a blank page.
 */
export const GROUP_SCREENS = {
  info: { labelKey: 'groupOptions' },
  members: { labelKey: 'manageMembers' },
  rules: { labelKey: 'communityRules' },
} as const;
export type GroupScreen = keyof typeof GROUP_SCREENS;
export const GROUP_SECTIONS = ['info', 'members', 'rules'] as const satisfies readonly GroupScreen[];

/**
 * The screen the page shows for the one the address names. The member list is the group creator's (and the platform
 * admin's) to manage, so for anyone else a link to it lands on the group's information — the answer the old menu gave
 * by not offering the row.
 */
export function visibleGroupScreen(screen: GroupScreen | null, canManageMembers: boolean): GroupScreen | null {
  return screen === 'members' && !canManageMembers ? 'info' : screen;
}
