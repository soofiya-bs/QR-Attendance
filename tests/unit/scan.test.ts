import { decideScan, parseCsv, toCsv, toImportRows, windowAt, type ScanFacts } from '@att/core';
import { describe, expect, it } from 'vitest';
import { Codes, extractCode } from '../../apps/api/src/crypto-codes.ts';

const now = new Date('2026-12-22T10:00:07Z');
const at = (s: number) => new Date(now.getTime() + s * 1000);
const ok: ScanFacts = {
  codeValid: true, deviceMatches: true, session: { endsAt: at(60), closedAt: null, rotateSeconds: 15 }, current: null,
  onRoster: true, codeWindow: windowAt(now, 15), deviceUsedByOther: false, now,
};
const s = (o: Partial<NonNullable<ScanFacts['session']>>) => ({ session: { ...ok.session!, ...o } });

describe('scan rules', () => {
  it.each<[string, Partial<ScanFacts>, string]>([
    ['on time', {}, 'present'],
    ['previous code', { codeWindow: ok.codeWindow - 1 }, 'present'],
    ['two codes old', { codeWindow: ok.codeWindow - 2 }, 'expired'],
    ['code from the future', { codeWindow: ok.codeWindow + 1 }, 'expired'],
    ['one millisecond before closing', s({ endsAt: new Date(now.getTime() + 1) }), 'present'],
    ['exactly at closing', s({ endsAt: now }), 'late'],
    ['closed early by the trainer', s({ closedAt: at(-1) }), 'late'],
    ['forged code', { codeValid: false }, 'invalid'],
    ['unknown session', { session: null }, 'invalid'],
    ['wrong phone', { deviceMatches: false }, 'device'],
    ['shared phone', { deviceUsedByOther: true }, 'device'],
    ['wrong batch', { onRoster: false }, 'batch'],
    ['second scan', { current: { status: 'present' } }, 'already'],
    ['second scan after closing', { current: { status: 'present' }, ...s({ closedAt: at(-1) }) }, 'already'],
    ['excused but turned up', { current: { status: 'excused' } }, 'present'],
    ['marked absent by the trainer', { current: { status: 'absent' } }, 'overruled'],
    ['late and wrong batch: says late', { onRoster: false, ...s({ endsAt: at(-5) }) }, 'late'],
  ])('%s', (_, change, result) => expect(decideScan({ ...ok, ...change })).toBe(result));
});

describe('QR codes', () => {
  const codes = new Codes('x'.repeat(32));
  const id = '0193e7a0-1111-7222-8333-444455556666';
  const code = codes.qrCode('tenant-a', id, 119);
  it('reads its own codes, bare or as a link', () => {
    expect(codes.readQrCode('tenant-a', code)).toEqual({ sessionId: id, window: 119 });
    expect(extractCode(`https://a.example.com/m/${code}?x=1`)).toBe(code);
  });
  it('refuses altered codes and codes of another institution or secret', () => {
    expect(codes.readQrCode('tenant-b', code)).toBeNull();
    expect(new Codes('y'.repeat(32)).readQrCode('tenant-a', code)).toBeNull();
    expect(codes.readQrCode('tenant-a', code.replace('.3b.', '.3c.'))).toBeNull();
    for (const bad of ['', 'hello', `${code}x`, code.slice(0, -1), 'https://example.com']) expect(codes.readQrCode('tenant-a', bad)).toBeNull();
  });
  it('needs a real secret', () => expect(() => new Codes('short')).toThrow());
});

describe('CSV', () => {
  it('reads quotes, commas, line breaks, BOM and semicolons', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","line\nbreak"\r\n\r\n')).toEqual([['a', 'b'], ['x, "y"', 'line\nbreak']]);
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('matches columns by name in any order and reports missing ones', () => {
    const { rows, missing } = toImportRows([['Name', 'Roll No', 'BRANCH', 'course'], ['Asha', 'a1', 'Main', 'Python']]);
    expect(missing).toEqual(['batch']);
    expect(rows[0]).toMatchObject({ name: 'Asha', roll_no: 'a1', branch: 'Main', email: '' });
  });
  it('stops spreadsheet formulas', () => expect(toCsv([['=1+1', -5]])).toBe("\uFEFF'=1+1,-5\r\n"));
});
