/** The strict attendance rules. No clock, database or network here: the caller supplies the facts. */
export type RejectReason = 'late' | 'expired' | 'invalid' | 'device' | 'batch' | 'geo' | 'overruled';
export type ScanResult = 'present' | 'already' | RejectReason;

export interface ScanFacts {
  /** The code was issued by us for this institution and has not been altered. */
  codeValid: boolean;
  /** The scan was signed by the phone bound to this student. */
  deviceMatches: boolean;
  /** null when the session does not exist in this institution. */
  session: { endsAt: Date; closedAt: Date | null; rotateSeconds: number } | null;
  current: { status: 'present' | 'absent' | 'excused' } | null;
  onRoster: boolean;
  codeWindow: number;
  /** This phone already marked a different student in this session. */
  deviceUsedByOther: boolean;
  /** Database time at which the scan reached the server. */
  now: Date;
}

export const windowAt = (t: Date, rotateSeconds: number) => Math.floor(t.getTime() / (rotateSeconds * 1000));

/** The order matters: it decides which message a student sees when several things are wrong. */
export function decideScan(f: ScanFacts): ScanResult {
  if (!f.codeValid) return 'invalid';
  if (!f.deviceMatches) return 'device';
  if (!f.session) return 'invalid';
  if (f.current?.status === 'present') return 'already';
  if (f.session.closedAt || f.now >= f.session.endsAt) return 'late';
  if (!f.onRoster) return 'batch';
  const age = windowAt(f.now, f.session.rotateSeconds) - f.codeWindow;
  if (age !== 0 && age !== 1) return 'expired';
  if (f.deviceUsedByOther) return 'device';
  // A trainer's decision stands. "Excused" does not block someone who turns up after all.
  if (f.current?.status === 'absent') return 'overruled';
  return 'present';
}
