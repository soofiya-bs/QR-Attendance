import { scopeOf, viaAssignment, type Permission, type RoleGrant } from '@att/core';
import { sql, type SQL } from 'drizzle-orm';

/** SQL condition: may this person use `permission` on the batch row called `alias`? */
export function batchScope(actor: { id: string; roles: RoleGrant[] }, permission: Permission, alias = 'batches'): SQL {
  const b = sql.raw(alias);
  const scope = scopeOf(actor.roles, permission);
  if (scope === 'all') return sql`true`;
  const parts: SQL[] = [];
  if (scope.length) parts.push(sql`${b}.branch_id IN ${scope}`);
  if (viaAssignment(actor.roles, permission)) parts.push(sql`EXISTS (SELECT 1 FROM batch_trainers bt WHERE bt.batch_id = ${b}.id AND bt.user_id = ${actor.id})`);
  return parts.length ? sql`(${sql.join(parts, sql` OR `)})` : sql`false`;
}

/** Same for the student row called `alias`: their branch, or a batch the trainer teaches. */
export function studentScope(actor: { id: string; roles: RoleGrant[] }, permission: Permission, alias = 'students'): SQL {
  const s = sql.raw(alias);
  const scope = scopeOf(actor.roles, permission);
  if (scope === 'all') return sql`true`;
  const inBatches = sql`EXISTS (SELECT 1 FROM enrolments en JOIN batches sb ON sb.id = en.batch_id WHERE en.student_id = ${s}.id AND en.ended_at IS NULL AND ${batchScope(actor, permission, 'sb')})`;
  return scope.length ? sql`(${s}.branch_id IN ${scope} OR ${inBatches})` : inBatches;
}

/** Timestamps from hand-written SQL, as the ISO text the API returns. */
export const iso = (column: string) => sql.raw(`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
