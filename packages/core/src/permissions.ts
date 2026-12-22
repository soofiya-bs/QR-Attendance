export const ROLES = ['owner', 'admin', 'branch_admin', 'trainer', 'student'] as const;
export type Role = (typeof ROLES)[number];
export const STAFF_ROLES = ['owner', 'admin', 'branch_admin', 'trainer'] as const;

export interface RoleGrant {
  role: Role;
  branchId: string | null;
}

export const PERMISSIONS = [
  'billing.manage',
  'settings.manage',
  'branch.create',
  'branch.update',
  'branch.read',
  'user.read',
  'user.manage',
  'audit.read',
  'class.read',
  'class.manage',
  'attendance.take',
  'attendance.read',
  'attendance.correct',
  'attendance.excuse',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const GRANTS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: PERMISSIONS.filter((p) => p !== 'billing.manage'),
  branch_admin: ['branch.read', 'branch.update', 'user.read', 'user.manage', 'class.read', 'class.manage', 'attendance.take', 'attendance.read', 'attendance.correct', 'attendance.excuse'],
  trainer: ['branch.read'],
  student: [],
};

/** What trainers may do, but only in batches they are assigned to. */
const IN_ASSIGNED_BATCHES: readonly Permission[] = ['class.read', 'attendance.take', 'attendance.read', 'attendance.correct'];

/** True when the person holds this permission through the batches they teach. */
export const viaAssignment = (grants: readonly RoleGrant[], permission: Permission) =>
  IN_ASSIGNED_BATCHES.includes(permission) && grants.some((g) => g.role === 'trainer');

const TENANT_WIDE: readonly Role[] = ['owner', 'admin'];

/**
 * Which branches a permission covers: 'all', or a list (empty means not allowed at all).
 * Every list query and every single-item check is built on this.
 */
export function scopeOf(grants: readonly RoleGrant[], permission: Permission): 'all' | string[] {
  const branches = new Set<string>();
  for (const g of grants) {
    if (!GRANTS[g.role].includes(permission)) continue;
    if (TENANT_WIDE.includes(g.role)) return 'all';
    if (g.branchId) branches.add(g.branchId);
  }
  return [...branches];
}

/** Without a branch, answers "anywhere at all?". Batch-level checks happen in the API's queries. */
export function can(grants: readonly RoleGrant[], permission: Permission, branchId?: string | null): boolean {
  const scope = scopeOf(grants, permission);
  if (scope === 'all') return true;
  if (branchId === undefined) return scope.length > 0 || viaAssignment(grants, permission);
  return branchId !== null && scope.includes(branchId);
}

/** May the actor give someone this role? Nobody can grant more than they hold. */
export function canGrant(actor: readonly RoleGrant[], target: RoleGrant): boolean {
  if (actor.some((g) => g.role === 'owner')) return true;
  if (actor.some((g) => g.role === 'admin')) return target.role !== 'owner';
  return target.role === 'trainer' && can(actor, 'user.manage', target.branchId);
}

/** May the actor change this person? Only if every role the person holds is one the actor could grant. */
export function canManage(actor: readonly RoleGrant[], targetGrants: readonly RoleGrant[]): boolean {
  if (!can(actor, 'user.manage')) return false;
  if (scopeOf(actor, 'user.manage') !== 'all' && targetGrants.length === 0) return false;
  return targetGrants.every((g) => canGrant(actor, g));
}
