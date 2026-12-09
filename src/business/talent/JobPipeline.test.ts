import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('JobPipeline reopen closed job', () => {
  const src = readSource('src/business/talent/JobPipeline.tsx');

  it('offers Abrir esta Vaga on CLOSED with a closes_at dialog via business_talent_reopen_job', () => {
    expect(src).toContain("talent.reopenJob");
    expect(src).toContain('business-talent-reopen');
    expect(src).toContain('business_talent_reopen_job');
    expect(src).toContain('ReopenJobDialog');
    expect(src).toContain("status === 'CLOSED'");
    // CLOSED stays out of the generic NEXT_STATUS map — reopen is its own confirm flow.
    expect(src).toMatch(/CLOSED:\s*\[\]/);
  });

  it('keeps edit available on a closed job so the org can fix the listing', () => {
    expect(src).toContain("to={`/jobs/${job.data.id}/edit`}");
    expect(src).not.toMatch(/status !== 'CLOSED' && <Link to=\{`\/jobs\/\$\{job\.data\.id\}\/edit`\}/);
  });
});
