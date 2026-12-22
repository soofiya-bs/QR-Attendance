import type { Permission, Role, RoleGrant } from './permissions.ts';

/** Shapes returned by the API and used by the web app. */
export interface TenantPublic {
  slug: string;
  name: string;
}
export interface Me {
  user: { id: string; name: string; email: string; roles: RoleGrant[] };
  permissions: Permission[];
  tenant: { slug: string; name: string; timezone: string; createdAt: string; trialEndsAt: string | null; windowMinutes: number; maxWindowMinutes: number; rotateSeconds: number };
}
export interface Branch {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  createdAt: string;
}
export interface Member {
  id: string;
  name: string;
  email: string;
  status: 'invited' | 'active' | 'disabled';
  role: Role;
  branchId: string | null;
  lastLoginAt: string | null;
  canManage: boolean;
}
export interface AuditEntry {
  id: string;
  action: string;
  actorName: string | null;
  targetName: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}
export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export interface Course { id: string; name: string; department: string | null; branchId: string; branchName: string; batches: number }
export interface Batch {
  id: string; name: string; courseId: string; courseName: string; branchId: string; branchName: string;
  students: number; trainers: { id: string; name: string }[]; openSessionId: string | null; canManage: boolean;
}
export interface Student {
  id: string; rollNo: string; name: string; email: string | null; phone: string | null; branchId: string;
  status: 'active' | 'disabled'; activated: boolean; deviceBound: boolean; batches: { id: string; name: string }[]; canManage: boolean;
}
export interface ActivationCode { rollNo: string; name: string; code: string }
export interface SessionSummary {
  id: string; subject: string | null; batchId: string; batchName: string; courseName: string; trainerName: string;
  startedAt: string; endsAt: string; closedAt: string | null; open: boolean; total: number; present: number; excused: number;
}
export interface SessionLive {
  session: SessionSummary; serverNow: string; rejected: number;
  recent: { id: string; name: string; at: string }[];
  code: { url: string; window: number; nextAt: string; rotateSeconds: number } | null;
}
export type AttendanceStatus = 'present' | 'absent' | 'excused';
export interface RosterRow {
  studentId: string; rollNo: string; name: string; status: AttendanceStatus | 'waiting'; method: 'qr' | 'manual' | null;
  markedAt: string | null; markedBy: string | null; reason: string | null; changes: number;
}
export interface RejectedScan { id: string; at: string; reason: string; studentName: string; rollNo: string; batchName: string | null; sessionId: string | null; ip: string | null; userAgent: string | null }
export interface SessionDetail { session: SessionSummary; roster: RosterRow[]; rejected: RejectedScan[]; canCorrect: boolean; canExcuse: boolean }
export interface DashboardData {
  students: number; sessionsThisMonth: number; averagePercent: number | null;
  period: { present: number; excused: number; absent: number; sessions: number };
  sessions: SessionSummary[]; live: { sessionId: string; trainerName: string }[];
}
export type FeedItem =
  | { kind: 'present'; id: string; at: string; name: string; batchName: string }
  | { kind: 'rejected'; id: string; at: string; name: string; batchName: string | null; reason: string }
  | { kind: 'started' | 'closed'; id: string; at: string; name: string; batchName: string; present: number; total: number }
  | { kind: 'audit'; id: string; at: string; name: string | null; action: string; targetName: string | null };
export interface StudentHome {
  student: { name: string; rollNo: string; batches: string[] }; institution: string; timezone: string;
  stats: { present: number; excused: number; absent: number; percent: number | null };
  open: { batchName: string; subject: string | null; endsAt: string }[];
  history: { id: string; batchName: string; courseName: string; subject: string | null; startedAt: string; markedAt: string | null; status: AttendanceStatus | 'waiting' }[];
}
export interface ScanResponse { result: import('./scan.ts').ScanResult; batchName: string | null; subject: string | null; at: string | null }
export interface ImportIssue { row: number; column: string; code: 'required' | 'too_long' | 'bad_email' | 'unknown_branch' | 'branch_denied' | 'duplicate' | 'name_mismatch' | 'already_enrolled' | 'student_disabled'; value: string }
export interface ImportResult { issues: ImportIssue[]; newStudents: number; newCourses: string[]; newBatches: string[]; enrolments: number; committed: boolean; codes: ActivationCode[] }
