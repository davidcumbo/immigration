/**
 * The chip of a person's or a page's status in the staff console: green when live, orange when
 * someone has to look (waiting for approval), plain for the rest — the dashboards' colours, which
 * carry a meaning (AGENTS.md, the dashboards' exception).
 */
export function statusChipClass(status: string): string {
  if (status === 'active') return 'dash-chip dash-chip--good';
  if (status === 'pending') return 'dash-chip dash-chip--accent';
  return 'dash-chip';
}
