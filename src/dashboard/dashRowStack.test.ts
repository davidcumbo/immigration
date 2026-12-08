import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Side-by-side Approve / Reject must not squeeze multi-line copy into a thin
 * column. dash-row--wrap / --stack keep the main block full-width so actions
 * wrap under the text (same rule as reloc-row--stack).
 */
describe('dash-row action stack', () => {
  const css = readFileSync(new URL('./dashboard.css', import.meta.url), 'utf8');
  const te = readFileSync(new URL('../transferEvidence/transferEvidence.css', import.meta.url), 'utf8');
  const biz = readFileSync(new URL('../business/business.css', import.meta.url), 'utf8');
  const ads = readFileSync(new URL('../ads/ads.css', import.meta.url), 'utf8');

  it('forces dash-row--wrap main to full width so actions sit under copy', () => {
    expect(css).toMatch(/\.dash-row--wrap[^}]*\.dash-row-main[^}]*flex:\s*1\s+1\s+100%/s);
    expect(css).toMatch(/\.dash-row--wrap[^}]*\.dash-row-actions[^}]*width:\s*100%/s);
  });

  it('stacks transfer evidence Approve/Reject under the head', () => {
    expect(te).toMatch(/\.te-item-head\s*\{[^}]*flex-direction:\s*column/s);
    expect(te).toMatch(/\.te-item-actions[^}]*width:\s*100%/s);
  });

  it('defines Business and Ads action-row stacks for invites', () => {
    expect(biz).toMatch(/\.biz-action-row\s*\{[^}]*flex-direction:\s*column/s);
    expect(ads).toMatch(/\.ads-action-row\s*\{[^}]*flex-direction:\s*column/s);
  });
});
