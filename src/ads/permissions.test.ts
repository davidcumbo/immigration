import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountAllows, roleAllows, type AdsPermission } from './permissions';

const ROLES = ['OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'BILLING_MANAGER', 'ANALYST'];

/** The authoritative matrix, read from the SQL function the database actually enforces. */
function sqlMatrix(): Map<string, string[]> {
  const sql = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20260924120000_himmih_ads_core.sql'), 'utf8');
  const start = sql.indexOf('create or replace function public.ads_role_allows');
  const body = sql.slice(start, sql.indexOf('$$;', start));
  const matrix = new Map<string, string[]>();
  for (const match of body.matchAll(/when '([a-z.]+)'\s+then p_role in \(([^)]*)\)/g)) {
    matrix.set(match[1], [...match[2].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]));
  }
  return matrix;
}

describe('Ads permission mirror', () => {
  const matrix = sqlMatrix();

  it('covers every role-restricted permission in public.ads_role_allows', () => {
    expect([...matrix.keys()].sort()).toEqual([
      'account.manage', 'audit.read', 'billing.read', 'billing.write', 'campaigns.write', 'creatives.write', 'members.manage', 'reports.read',
    ]);
  });

  it('matches the SQL matrix for every role and permission', () => {
    for (const [permission, allowed] of matrix) {
      for (const role of ROLES) {
        expect(roleAllows(role, permission as AdsPermission), `${role} ${permission}`).toBe(allowed.includes(role));
      }
    }
  });

  it('offers nothing without a role and nothing that writes on a suspended account', () => {
    expect(roleAllows(null, 'reports.read')).toBe(false);
    expect(accountAllows(null, 'reports.read')).toBe(false);
    const suspended = { role: 'OWNER', verification_level: 'SUSPENDED' };
    expect(accountAllows(suspended, 'campaigns.write')).toBe(false);
    expect(accountAllows(suspended, 'billing.write')).toBe(false);
    expect(accountAllows(suspended, 'reports.read')).toBe(true);
    expect(accountAllows({ role: 'ANALYST', verification_level: 'UNVERIFIED' }, 'campaigns.write')).toBe(false);
  });
});
