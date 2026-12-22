import { createHash, createHmac, createPublicKey, randomInt, timingSafeEqual, verify } from 'node:crypto';

/** Signs and checks everything derived from APP_SECRET. Each institution gets its own keys. */
export class Codes {
  constructor(private secret: string) {
    if (secret.length < 32) throw new Error('APP_SECRET must be at least 32 characters. Run "npm run setup".');
  }
  private key(use: string, tenantId: string) {
    return createHmac('sha256', this.secret).update(`${use}:v1:${tenantId}`).digest();
  }
  private qrSignature(tenantId: string, id: string, window: number) {
    return createHmac('sha256', this.key('qr', tenantId)).update(`${id}.${window}`).digest().subarray(0, 12);
  }

  /** Kept as short as possible: fewer characters mean bigger squares, which scan from further away. */
  qrCode(tenantId: string, sessionId: string, window: number): string {
    const id = Buffer.from(sessionId.replaceAll('-', ''), 'hex').toString('base64url');
    return `${id}.${window.toString(36)}.${this.qrSignature(tenantId, id, window).toString('base64url')}`;
  }
  readQrCode(tenantId: string, code: string): { sessionId: string; window: number } | null {
    const m = /^([A-Za-z0-9_-]{22})\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{16})$/.exec(code);
    if (!m) return null;
    const window = parseInt(m[2]!, 36);
    if (!timingSafeEqual(Buffer.from(m[3]!, 'base64url'), this.qrSignature(tenantId, m[1]!, window))) return null;
    return { sessionId: Buffer.from(m[1]!, 'base64url').toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), window };
  }

  /** Eight characters, without ones that look alike (0/O, 1/I/L). */
  newActivationCode(): string {
    const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    const c = Array.from({ length: 8 }, () => chars[randomInt(chars.length)]).join('');
    return `${c.slice(0, 4)}-${c.slice(4)}`;
  }
  /** Keyed, so a leaked database is not enough to guess these short codes. */
  hashActivationCode(tenantId: string, code: string): string {
    return createHmac('sha256', this.key('activation', tenantId)).update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
  }
}

/** Accepts the bare code or the link inside the QR (https://school.example.com/m/<code>). */
export function extractCode(text: string): string {
  return /\/m\/([^/?#\s]+)/.exec(text)?.[1] ?? text.trim();
}

export interface DeviceKey { x: string; y: string }
const jwk = (k: DeviceKey) => ({ kty: 'EC', crv: 'P-256', x: k.x, y: k.y });

/** Returns the phone key's fingerprint, or null when it is not a real P-256 key. */
export function thumbprint(k: DeviceKey): string | null {
  try {
    createPublicKey({ key: jwk(k), format: 'jwk' });
    return createHash('sha256').update(`${k.x}.${k.y}`).digest('hex');
  } catch {
    return null;
  }
}
export const scanMessage = (code: string) => `att-scan:v1:${code}`;
export function signedBy(k: DeviceKey, message: string, signature: string): boolean {
  try {
    return verify('sha256', Buffer.from(message), { key: createPublicKey({ key: jwk(k), format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}
