import type { WorkerPermission } from './financeClient';

export const WORKER_PERMISSIONS: { key: WorkerPermission; labelKey: string; fallback: string }[] = [
  { key: 'users', labelKey: 'permUsers', fallback: 'Utilizadores' },
  { key: 'approvals', labelKey: 'permApprovals', fallback: 'Aprovações' },
  { key: 'ai_credits', labelKey: 'permAiCredits', fallback: 'Créditos IA' },
  { key: 'leadership', labelKey: 'permLeadership', fallback: 'Liderança' },
];
