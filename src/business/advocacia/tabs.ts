/**
 * Advocacia (HIMMIH Business) — immigration practice surface.
 * Same Panfilo.ai agent as /panfilo; tabs keep the Sala do Caso and related tools in one place.
 */

export type AdvocaciaTabId =
  | 'panfilo'
  | 'sala'
  | 'casos'
  | 'passaporte'
  | 'formularios'
  | 'clientes';

export interface AdvocaciaTab {
  id: AdvocaciaTabId;
  /** Route under /advocacia */
  to: string;
  /** i18n key */
  label: string;
  /** Match with end for index-like tabs */
  end?: boolean;
}

export const ADVOCACIA_TABS: readonly AdvocaciaTab[] = [
  { id: 'panfilo', to: '/advocacia/panfilo', label: 'advocacia.tab.panfilo', end: true },
  { id: 'sala', to: '/advocacia/sala', label: 'advocacia.tab.sala', end: true },
  { id: 'casos', to: '/advocacia/casos', label: 'advocacia.tab.casos' },
  { id: 'passaporte', to: '/advocacia/passaporte', label: 'advocacia.tab.passaporte', end: true },
  { id: 'formularios', to: '/advocacia/formularios', label: 'advocacia.tab.formularios', end: true },
  { id: 'clientes', to: '/advocacia/clientes', label: 'advocacia.tab.clientes', end: true },
];
