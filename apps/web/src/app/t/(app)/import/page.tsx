'use client';
import { IMPORT_COLUMNS, parseCsv, toImportRows, type Branch, type ImportResult, type ImportRow } from '@att/core';
import { Button, Card, DataTable, Notice, PageTitle, StatRow } from '@att/ui';
import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { CodeList } from '@/components/confirm';
import { t } from '@/i18n';
import { api, useAction, useApi } from '@/lib/api';
import { downloadCsv } from '@/lib/download';

/** Files are read here in the browser; only the rows are sent to the server, which checks everything again. */
async function readFile(file: File): Promise<string[][]> {
  if (!/\.xlsx$/i.test(file.name)) return parseCsv(await file.text());
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)).map((r) => r.map((c) => (c === null ? '' : String(c))));
}

export default function ImportPage() {
  const branches = useApi<{ branches: Branch[] }>('/api/branches').data?.branches ?? [];
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const { busy, error, run } = useAction();

  const choose = (file: File) => run(async () => {
    setResult(null);
    setProblem('');
    let table: string[][];
    try { table = await readFile(file); } catch { return setProblem(t('import.unreadable')); }
    const { rows, missing } = toImportRows(table);
    if (missing.length) return setProblem(t('import.missing', { columns: missing.join(', ') }));
    if (!rows.length) return setProblem(t('import.noRows'));
    if (rows.length > 5000) return setProblem(t('import.tooMany'));
    setRows(rows);
    setResult(await api<ImportResult>('/api/import/students', 'POST', { commit: false, rows }));
  });
  const template = () => downloadCsv('students-template.csv', [[...IMPORT_COLUMNS], ['A001', 'Example Student', branches[0]?.name ?? 'Main Campus', 'Example Course', 'Morning', 'student@example.com', '']]);

  return (
    <>
      <PageTitle>{t('import.title')}</PageTitle>
      <div className="grid gap-5">
        <Card>
          <p className="mb-5 max-w-140">{t('import.lead')}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept=".csv,.xlsx" className="sr-only" tabIndex={-1} aria-label={t('import.file')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void choose(f); }} />
            <Button busy={busy} onClick={() => input.current?.click()}><Upload size={17} aria-hidden />{t('import.choose')}</Button>
            <Button variant="neutral" onClick={template}><Download size={17} aria-hidden />{t('import.template')}</Button>
          </div>
          {(problem || error) && <div className="mt-4"><Notice tone="error">{problem || error!.message}</Notice></div>}
        </Card>
        {result?.committed && <Card title={t('import.done')}><Counts r={result} />{result.codes.length > 0 && <div className="mt-6"><CodeList codes={result.codes} /></div>}</Card>}
        {result && !result.committed && !result.issues.length && (
          <Card title={t('import.ready')}>
            <Counts r={result} />
            {result.newCourses.length + result.newBatches.length > 0 && <p className="mt-4 text-sm text-muted">{t('import.create', { names: [...result.newCourses, ...result.newBatches].join(', ') })}</p>}
            <div className="mt-5"><Button busy={busy} onClick={() => run(async () => setResult(await api<ImportResult>('/api/import/students', 'POST', { commit: true, rows })))}>{t('import.commit')}</Button></div>
          </Card>
        )}
        {!!result?.issues.length && (
          <Card title={t('import.problems', { n: result.issues.length })}>
            <p className="mb-4">{t('import.fix')}</p>
            <DataTable caption={t('import.problems', { n: result.issues.length })} empty={null} rows={result.issues.map((i, n) => ({ ...i, id: String(n) }))} columns={[
              { key: 'r', header: t('import.row'), cell: (i) => <span className="tabular-nums">{i.row}</span> },
              { key: 'c', header: t('import.column'), cell: (i) => i.column },
              { key: 'p', header: t('import.problem'), cell: (i) => <>{t(`issue.${i.code}`)}{i.value && <span className="text-muted"> · {i.value}</span>}</> },
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}
const Counts = ({ r }: { r: ImportResult }) => <StatRow stats={[{ label: t('import.newStudents'), value: r.newStudents }, { label: t('import.enrolments'), value: r.enrolments }, { label: t('import.newClasses'), value: r.newCourses.length + r.newBatches.length }]} />;
