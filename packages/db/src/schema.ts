import { sql } from 'drizzle-orm';
import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().default(sql`uuidv7()`);
const tenantId = () => uuid('tenant_id').notNull();
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const tenants = pgTable('tenants', {
  id: id(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  status: text('status').$type<'pending' | 'active' | 'suspended'>().notNull().default('pending'),
  timezone: text('timezone').notNull().default('Asia/Kolkata'),
  windowMinutes: integer('window_minutes').notNull().default(5),
  maxWindowMinutes: integer('max_window_minutes').notNull().default(15),
  rotateSeconds: integer('rotate_seconds').notNull().default(15),
  trialEndsAt: ts('trial_ends_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const branches = pgTable('branches', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  code: text('code'),
  address: text('address'),
  archivedAt: ts('archived_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: id(),
  tenantId: tenantId(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  status: text('status').$type<'invited' | 'active' | 'disabled'>().notNull().default('invited'),
  emailVerifiedAt: ts('email_verified_at'),
  lastLoginAt: ts('last_login_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const roleAssignments = pgTable('role_assignments', {
  id: id(),
  tenantId: tenantId(),
  userId: uuid('user_id').notNull(),
  role: text('role').$type<'owner' | 'admin' | 'branch_admin' | 'trainer' | 'student'>().notNull(),
  branchId: uuid('branch_id'),
});

export const authSessions = pgTable('auth_sessions', {
  id: id(),
  tenantId: tenantId(),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
});

export const authTokens = pgTable('auth_tokens', {
  id: id(),
  tenantId: tenantId(),
  userId: uuid('user_id').notNull(),
  purpose: text('purpose').$type<'verify_email' | 'reset_password' | 'invite'>().notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
});

export const emailOutbox = pgTable('email_outbox', {
  id: id(),
  tenantId: tenantId(),
  toEmail: text('to_email').notNull(),
  template: text('template').notNull(),
  payload: jsonb('payload').$type<Record<string, string>>().notNull(),
  status: text('status').$type<'pending' | 'sent' | 'failed'>().notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
  lastError: text('last_error'),
  createdAt: ts('created_at').notNull().defaultNow(),
  sentAt: ts('sent_at'),
});

export const auditLog = pgTable('audit_log', {
  id: id(),
  tenantId: tenantId(),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: uuid('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  ip: text('ip'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const courses = pgTable('courses', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  name: text('name').notNull(),
  department: text('department'),
  archivedAt: ts('archived_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const batches = pgTable('batches', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  courseId: uuid('course_id').notNull(),
  name: text('name').notNull(),
  archivedAt: ts('archived_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const batchTrainers = pgTable('batch_trainers', {
  tenantId: tenantId(),
  batchId: uuid('batch_id').notNull(),
  userId: uuid('user_id').notNull(),
});

export const students = pgTable('students', {
  id: id(),
  tenantId: tenantId(),
  branchId: uuid('branch_id').notNull(),
  rollNo: text('roll_no').notNull(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
  passwordHash: text('password_hash'),
  activationHash: text('activation_hash'),
  activationExpiresAt: ts('activation_expires_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const enrolments = pgTable('enrolments', {
  id: id(),
  tenantId: tenantId(),
  studentId: uuid('student_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  endedAt: ts('ended_at'),
});

export const deviceBindings = pgTable('device_bindings', {
  id: id(),
  tenantId: tenantId(),
  studentId: uuid('student_id').notNull(),
  keyX: text('key_x').notNull(),
  keyY: text('key_y').notNull(),
  thumbprint: text('thumbprint').notNull(),
  userAgent: text('user_agent'),
  boundAt: ts('bound_at').notNull().defaultNow(),
  revokedAt: ts('revoked_at'),
  revokedBy: uuid('revoked_by'),
  revokeReason: text('revoke_reason'),
});

export const studentSessions = pgTable('student_sessions', {
  id: id(),
  tenantId: tenantId(),
  studentId: uuid('student_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
});

export const attendanceSessions = pgTable('attendance_sessions', {
  id: id(),
  tenantId: tenantId(),
  batchId: uuid('batch_id').notNull(),
  subject: text('subject'),
  startedBy: uuid('started_by').notNull(),
  startedAt: ts('started_at').notNull(),
  endsAt: ts('ends_at').notNull(),
  rotateSeconds: integer('rotate_seconds').notNull(),
  closedAt: ts('closed_at'),
  closedBy: uuid('closed_by'),
});

export const sessionRoster = pgTable('session_roster', {
  tenantId: tenantId(),
  sessionId: uuid('session_id').notNull(),
  studentId: uuid('student_id').notNull(),
});

export const attendanceRecords = pgTable('attendance_records', {
  id: id(),
  tenantId: tenantId(),
  sessionId: uuid('session_id').notNull(),
  studentId: uuid('student_id').notNull(),
  status: text('status').$type<'present' | 'absent' | 'excused'>().notNull(),
  method: text('method').$type<'qr' | 'manual'>().notNull(),
  markedAt: ts('marked_at').notNull(),
  markedBy: uuid('marked_by'),
  reason: text('reason'),
  device: text('device'),
  ip: text('ip'),
});

export const attendanceChanges = pgTable('attendance_changes', {
  id: id(),
  tenantId: tenantId(),
  sessionId: uuid('session_id').notNull(),
  studentId: uuid('student_id').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  reason: text('reason').notNull(),
  changedBy: uuid('changed_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const scanAttempts = pgTable('scan_attempts', {
  id: id(),
  tenantId: tenantId(),
  sessionId: uuid('session_id'),
  studentId: uuid('student_id').notNull(),
  reason: text('reason').$type<'late' | 'expired' | 'invalid' | 'device' | 'batch' | 'geo' | 'overruled'>().notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  device: text('device'),
  createdAt: ts('created_at').notNull().defaultNow(),
});
