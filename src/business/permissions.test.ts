import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, roleAllows, type BusinessPermission } from './permissions';
import { ORG_ROLES } from './types';

/** Parses public.business_role_allows from the migration, so the UI mirror cannot drift. */
function sqlRules(): Record<string, string[]> {
  const sql = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261004200000_himmih_business_core.sql'), 'utf8');
  const body = sql.slice(sql.indexOf('function public.business_role_allows'), sql.indexOf('function public.business_member_role'));
  const rules: Record<string, string[]> = {};
  for (const match of body.matchAll(/when '([a-z.]+)'\s+then (.+)/g)) {
    const [, perm, expr] = match;
    if (/p_role is not null/.test(expr)) rules[perm] = [...ORG_ROLES];
    else rules[perm] = [...expr.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  }
  return rules;
}

describe('Business permissions mirror', () => {
  it('matches public.business_role_allows exactly', () => {
    const rules = sqlRules();
    expect(Object.keys(rules).sort()).toEqual(Object.keys(ROLE_PERMISSIONS).sort());
    for (const [perm, roles] of Object.entries(rules)) {
      expect([...ROLE_PERMISSIONS[perm as BusinessPermission]].sort(), perm).toEqual([...roles].sort());
    }
  });

  it('grants nothing without a role', () => {
    expect(roleAllows(null, 'org.read')).toBe(false);
    expect(roleAllows('MEMBER', 'members.manage')).toBe(false);
    expect(roleAllows('OWNER', 'taxid.manage')).toBe(true);
    expect(roleAllows('ADMIN', 'taxid.manage')).toBe(false);
  });
});
