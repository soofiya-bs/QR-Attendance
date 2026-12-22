import { can, canGrant, canManage, isUsableSlug, scopeOf, slugFromHost, suggestSlug, type RoleGrant } from '@att/core';
import { describe, expect, it } from 'vitest';

const A = 'branch-a';
const B = 'branch-b';
const g = (role: RoleGrant['role'], branchId: string | null = null): RoleGrant[] => [{ role, branchId }];

describe('permissions', () => {
  it('keeps billing for owners', () => {
    expect(can(g('owner'), 'billing.manage')).toBe(true);
    expect(can(g('admin'), 'billing.manage')).toBe(false);
    expect(can(g('admin'), 'settings.manage')).toBe(true);
  });
  it('limits branch admins to their branch', () => {
    expect(scopeOf(g('branch_admin', A), 'branch.update')).toEqual([A]);
    expect(can(g('branch_admin', A), 'branch.update', A)).toBe(true);
    expect(can(g('branch_admin', A), 'branch.update', B)).toBe(false);
    expect(can(g('branch_admin', A), 'branch.update', null)).toBe(false);
    expect(can(g('branch_admin', A), 'audit.read')).toBe(false);
  });
  it('gives students and people without a role nothing', () => {
    expect(can(g('student'), 'branch.read')).toBe(false);
    expect(can([], 'branch.read')).toBe(false);
  });
  it('never lets anyone grant more than they hold', () => {
    expect(canGrant(g('admin'), { role: 'owner', branchId: null })).toBe(false);
    expect(canGrant(g('admin'), { role: 'admin', branchId: null })).toBe(true);
    expect(canGrant(g('branch_admin', A), { role: 'trainer', branchId: A })).toBe(true);
    expect(canGrant(g('branch_admin', A), { role: 'trainer', branchId: B })).toBe(false);
    expect(canGrant(g('branch_admin', A), { role: 'trainer', branchId: null })).toBe(false);
    expect(canGrant(g('branch_admin', A), { role: 'branch_admin', branchId: A })).toBe(false);
    expect(canGrant(g('trainer', A), { role: 'trainer', branchId: A })).toBe(false);
  });
  it('protects people with higher roles', () => {
    expect(canManage(g('admin'), g('owner'))).toBe(false);
    expect(canManage(g('owner'), g('owner'))).toBe(true);
    expect(canManage(g('branch_admin', A), g('trainer', A))).toBe(true);
    expect(canManage(g('branch_admin', A), [...g('trainer', A), ...g('trainer', B)])).toBe(false);
    expect(canManage(g('branch_admin', A), [])).toBe(false);
  });
});

describe('web addresses', () => {
  it.each(['abc', 'st-marys', 'a1b2'])('accepts %s', (s) => expect(isUsableSlug(s)).toBe(true));
  it.each(['ab', '-abc', 'abc-', 'a--b', 'ABC', 'a.b', 'admin', 'www', 'x'.repeat(41), ''])('refuses "%s"', (s) => expect(isUsableSlug(s)).toBe(false));
  it('suggests an address from a name', () => {
    expect(suggestSlug('St. Mary’s Académy, Kochi')).toBe('st-mary-s-academy-kochi');
    expect(suggestSlug('മലയാളം')).toBe('');
  });
  it('reads the institution from the host', () => {
    expect(slugFromHost('acme.example.com', 'example.com')).toBe('acme');
    expect(slugFromHost('ACME.localhost:3000', 'localhost:3000')).toBe('acme');
    expect(slugFromHost('example.com', 'example.com')).toBeNull();
    expect(slugFromHost('acme.evil.com', 'example.com')).toBeNull();
    expect(slugFromHost('a.b.example.com', 'example.com')).toBeNull();
    expect(slugFromHost('acmeexample.com', 'example.com')).toBeNull();
  });
});
