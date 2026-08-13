import type { WorkerPermission } from './financeClient';

// One entry per admin tab that can be delegated to a worker (see
// WORKER_TAB_PERMISSION in AdminPage.tsx for the tab <-> permission mapping,
// and supabase/migrations/20260814100000_workers_all_admin_tabs.sql for the
// RLS grants each one unlocks). 'financial' and 'home' are deliberately
// excluded — see that migration's header comment for why.
export const WORKER_PERMISSIONS: { key: WorkerPermission; labelKey: string; fallback: string }[] = [
  { key: 'geral', labelKey: 'permGeral', fallback: 'Análises Gerais' },
  { key: 'users', labelKey: 'permUsers', fallback: 'Utilizadores' },
  { key: 'businesses', labelKey: 'permBusinesses', fallback: 'Negócios' },
  { key: 'approvals', labelKey: 'permApprovals', fallback: 'Aprovações' },
  { key: 'leadership', labelKey: 'permLeadership', fallback: 'Liderança' },
  { key: 'activations', labelKey: 'permActivations', fallback: 'Ativações' },
  { key: 'deactivated', labelKey: 'permDeactivated', fallback: 'Desativados' },
  { key: 'publicity', labelKey: 'permPublicity', fallback: 'Publicidade' },
  { key: 'scholarships', labelKey: 'permScholarships', fallback: 'Bolsas' },
  { key: 'blog', labelKey: 'permBlog', fallback: 'Blog da Emigração' },
  { key: 'messages', labelKey: 'permMessages', fallback: 'Mensagens' },
  { key: 'reports', labelKey: 'permReports', fallback: 'Denúncias' },
  { key: 'panfiloai', labelKey: 'permPanfiloAi', fallback: 'Panfilo.ai Intelligence' },
  { key: 'badreviews', labelKey: 'permBadreviews', fallback: 'Más Avaliações' },
  { key: 'ai_credits', labelKey: 'permAiCredits', fallback: 'Créditos IA' },
];
