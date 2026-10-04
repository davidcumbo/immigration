import { useBusinessT } from '../i18n';
import type { JobStatus } from './types';

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const { t } = useBusinessT();
  const tone = status === 'OPEN' ? 'border-biz-accent text-biz-accent-text' : status === 'CLOSED' ? 'border-biz-border text-biz-muted' : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`talent.status.${status}`)}</span>;
}

export function StageBadge({ stage }: { stage: string }) {
  const { t } = useBusinessT();
  const tone = stage === 'OFFER' || stage === 'HIRED' ? 'border-biz-accent text-biz-accent-text' : ['REJECTED', 'WITHDRAWN'].includes(stage) ? 'border-biz-border text-biz-muted' : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`talent.stage.${stage}`)}</span>;
}
