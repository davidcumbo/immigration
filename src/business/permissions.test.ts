import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, roleAllows, type BusinessPermission } from './permissions';
import { ORG_ROLES } from './types';

/**
 * Parses public.business_role_allows from the LAST migration that defines it (a product that adds
 * permissions replaces the whole function), so the UI mirror cannot drift.
 */
function sqlRules(): Record<string, string[]> {
  const dir = path.join(process.cwd(), 'supabase/migrations');
  const marker = 'function public.business_role_allows(';
  const file = fs.readdirSync(dir).sort().reverse().find((name) => fs.readFileSync(path.join(dir, name), 'utf8').includes(marker));
  expect(file, 'a migration defining business_role_allows').toBeDefined();
  const sql = fs.readFileSync(path.join(dir, file!), 'utf8');
  const start = sql.indexOf(marker);
  const body = sql.slice(start, sql.indexOf('\n$$;', start));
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
