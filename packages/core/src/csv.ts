/** Reads CSV as Excel and Google Sheets write it: quotes, commas and line breaks inside cells, optional BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  // Excel uses ";" in some regions. Decide from the header line.
  const head = s.split(/\r?\n/, 1)[0] ?? '';
  const sep = head.split(';').length > head.split(',').length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Writes CSV that opens correctly in Excel. Cells that Excel would run as a formula are made plain text. */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export const IMPORT_COLUMNS = ['roll_no', 'name', 'branch', 'course', 'batch', 'email', 'phone'] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export type ImportRow = Record<ImportColumn, string>;
const REQUIRED: ImportColumn[] = ['roll_no', 'name', 'branch', 'course', 'batch'];

/** Matches columns by header, in any order. "Roll No", "roll_no" and "ROLL-NO" are the same. */
export function toImportRows(table: string[][]): { rows: ImportRow[]; missing: ImportColumn[] } {
  const header = (table[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, ''));
  const missing = REQUIRED.filter((c) => !header.includes(c));
  const rows = table.slice(1).map((r) =>
    Object.fromEntries(IMPORT_COLUMNS.map((c) => [c, header.includes(c) ? String(r[header.indexOf(c)] ?? '').trim() : ''])) as ImportRow);
  return { rows, missing };
}
