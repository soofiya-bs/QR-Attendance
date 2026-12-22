import { chromium, expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expectAccessible, linkFrom, PASSWORD, signUp } from './helpers';

const W = 640, H = 480;
/** A one-frame greyscale video file, which Chromium plays as if it were the phone's camera. */
function writeVideo(path: string, luma: Buffer) {
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, Buffer.alloc((W * H) / 2, 128)]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420\n`), ...Array<Buffer>(5).fill(frame)]));
}
const blank = Buffer.alloc(W * H, 90);

/** A phone: its own browser, storage, touch screen and camera. */
async function phone(open: Browser[]) {
  const video = join(mkdtempSync(join(tmpdir(), 'att-cam-')), 'camera.y4m');
  writeVideo(video, blank);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  open.push(browser);
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, permissions: ['camera'] });
  return { page: await context.newPage(), context, video };
}
/** Points the phone at what the projector shows right now, logo included. */
async function aim(video: string, qr: Locator, context: BrowserContext) {
  const png = (await qr.locator('..').screenshot()).toString('base64');
  const page = await context.newPage();
  const luma = await page.evaluate(async ({ png, W, H }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d')!;
    g.fillStyle = '#888';
    g.fillRect(0, 0, W, H);
    g.drawImage(img, (W - 400) / 2, (H - 400) / 2, 400, 400);
    const { data } = g.getImageData(0, 0, W, H);
    return Array.from({ length: W * H }, (_, i) => Math.round(16 + (data[i * 4]! * 219) / 255));
  }, { png, W, H });
  await page.close();
  writeVideo(video, Buffer.from(luma));
}

async function activate(page: Page, url: string, rollNo: string, code: string) {
  await page.goto(`${url}/student`);
  await page.getByRole('tab', { name: 'First time' }).click();
  await page.getByLabel('Roll number').fill(rollNo);
  await page.getByLabel('Activation code').fill(code);
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Activate' }).click();
}
const csv = (...rows: string[]) => ({ name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(['Roll No,Name,Branch,Course,Batch,Email,Phone', ...rows].join('\n')) });
/** Calls the API from inside the page: only the browser can find *.localhost addresses on Windows. */
const call = <T,>(page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(async ({ method, path, body }) => {
    const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }, { method, path, body }) as Promise<T>;
const phones: Browser[] = [];
test.afterEach(async () => { await Promise.all(phones.splice(0).map((b) => b.close())); });

async function schoolWithBatch(page: Page) {
  const inst = await signUp(page);
  await call(page, 'POST', '/api/branches', { name: 'Main Campus' });
  await page.goto(`${inst.url}/import`);
  return inst;
}
async function importStudents(page: Page) {
  await page.getByLabel('CSV or Excel file').setInputFiles(csv('A1,Asha Rao,Main Campus,Python,Morning,,', 'A2,Bilal Khan,Main Campus,Python,Morning,,', 'A3,Chitra Iyer,Main Campus,Python,Morning,,'));
  await expect(page.getByRole('heading', { name: 'Ready to import' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible();
  return page.locator('code').allTextContents();
}

test('from an empty school to a full register: import, project, scan by camera, close, correct', async ({ page }) => {
  test.setTimeout(150_000);
  const inst = await schoolWithBatch(page);
  await page.getByLabel('CSV or Excel file').setInputFiles(csv('A1,Asha Rao,Nowhere,Python,Morning,,', 'A2,,Main Campus,Python,Morning,,'));
  await expect(page.getByRole('heading', { name: 'Problems to fix: 2' })).toBeVisible();
  await expect(page.getByRole('row', { name: /No branch has this name/ })).toContainText('Nowhere');
  const codes = await importStudents(page);
  expect(codes).toHaveLength(3);
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Take attendance' }).first().click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Start Morning' }).click();
  await page.getByLabel('Subject or period').fill('Loops');
  await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click();
  const qr = page.getByRole('img', { name: 'Attendance QR code' });
  await expect(qr).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^[45]:\d\d$/);
  await expectAccessible(page);

  // Live updates must arrive through the web server, not only by the screen's own timer.
  await page.evaluate(() => { new EventSource('/api/events').onmessage = (e) => { document.body.dataset.event = e.data as string; }; });
  const a = await phone(phones);
  await activate(a.page, inst.url, 'a1', codes[0]!);
  await expect(a.page.getByRole('heading', { name: 'Hello, Asha' })).toBeVisible();
  await expect(a.page.getByText('Morning · Loops is open now')).toBeVisible();
  await expectAccessible(a.page);
  await aim(a.video, qr, a.context);
  await a.page.getByRole('button', { name: 'Scan QR' }).click();
  await expect(a.page.getByRole('heading', { name: 'You’re present' })).toBeVisible();
  await expectAccessible(a.page);
  await a.page.getByRole('button', { name: 'Done' }).click();
  await expect(a.page.getByRole('listitem').filter({ hasText: 'Loops' })).toContainText('Present');
  await expect(page.getByText('Asha Rao')).toBeVisible(); // appears on the projector by itself
  await expect(page.getByText('1 / 3')).toBeVisible();

  await expect(page.locator('body')).toHaveAttribute('data-event', /"type":"scan"/);

  // The phone's own camera app opens the link instead.
  const link = (await qr.getAttribute('data-code'))!;
  await a.page.goto(link);
  await expect(a.page.getByRole('heading', { name: 'Already marked' })).toBeVisible();

  // A friend cannot register on the same phone.
  await a.page.getByRole('button', { name: 'Done' }).click();
  await a.page.getByRole('button', { name: 'Log out' }).click();
  await activate(a.page, inst.url, 'A2', codes[1]!);
  await expect(a.page.getByRole('main').getByRole('alert')).toContainText('registered to another student');

  const b = await phone(phones);
  await b.page.goto(link);
  await expect(b.page.getByRole('heading', { name: 'Open your student app' })).toBeVisible();
  await expectAccessible(b.page);
  await activate(b.page, inst.url, 'A2', codes[1]!);
  await expect(b.page.getByRole('heading', { name: 'Hello, Bilal' })).toBeVisible();
  await page.getByRole('button', { name: 'Close now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close now' }).click();
  await expect(page.getByText('Attendance closed')).toBeVisible();
  await expect(page.getByText('1 of 3 present')).toBeVisible();
  await expectAccessible(page);
  await b.page.goto(link);
  await expect(b.page.getByRole('heading', { name: 'Too late' })).toBeVisible();
  await expectAccessible(b.page);

  await page.getByRole('link', { name: 'View register' }).click();
  await expect(page.getByRole('row', { name: /Bilal Khan.*Too late/ })).toBeVisible();
  await page.getByRole('button', { name: 'Correct Chitra Iyer' }).click();
  await page.getByLabel('New status').selectOption('present');
  await page.getByLabel('Reason').fill('Phone battery died');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('row', { name: /Chitra Iyer/ })).toContainText('Manual');
  await expect(page.getByRole('row', { name: /Chitra Iyer/ })).toContainText('Phone battery died · Asha Nair');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  await expect(page.getByText('67%')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Live feed' })).toContainText('Too late');
  await expectAccessible(page);
});

test('admin manages classes and phones; a trainer sees only their batch', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const inst = await schoolWithBatch(page);
  const codes = await importStudents(page);
  const a = await phone(phones);
  await activate(a.page, inst.url, 'A1', codes[0]!);
  await expect(a.page.getByRole('heading', { name: 'Hello, Asha' })).toBeVisible();

  const invitee = `ravi@${inst.slug}.test`;
  const { branches } = await call<{ branches: { id: string }[] }>(page, 'GET', '/api/branches');
  await call(page, 'POST', '/api/users/invite', { name: 'Ravi Kumar', email: invitee, role: 'trainer', branchId: branches[0]!.id });

  await page.goto(`${inst.url}/courses`);
  await page.getByRole('button', { name: 'Add course' }).click();
  await page.getByLabel('Course name').fill('Java');
  await page.getByRole('dialog').getByRole('button', { name: 'Add course' }).click();
  await expect(page.getByRole('cell', { name: 'Java', exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.goto(`${inst.url}/batches`);
  await page.getByRole('button', { name: 'Add batch' }).click();
  await page.getByLabel('Course').selectOption({ label: 'Java · Main Campus' });
  await page.getByLabel('Batch name').fill('Evening');
  await page.getByLabel('Ravi Kumar').check();
  await expectAccessible(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Add batch' }).click();
  await expect(page.getByRole('row', { name: /Evening/ })).toContainText('Ravi Kumar');
  await expectAccessible(page);

  await page.goto(`${inst.url}/students`);
  await page.getByRole('button', { name: 'Add student' }).click();
  await page.getByLabel('Roll number', { exact: true }).fill('J1');
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Dev Patel');
  await page.getByLabel('Evening · Java').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Add student' }).click();
  await expect(page.getByRole('dialog')).toContainText('Dev Patel');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Search name or roll number').fill('asha');
  await expect(page.getByText('Students: 1', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Actions for Asha Rao' }).click();
  await page.getByRole('menuitem', { name: 'Reset phone' }).click();
  await page.getByLabel('Reason').fill('New phone');
  await page.getByRole('dialog').getByRole('button', { name: 'Reset phone' }).click();
  await expect(page.getByRole('row', { name: /Asha Rao/ })).toContainText('No phone');
  await a.page.reload();
  await expect(a.page.getByRole('heading', { name: 'Student login' })).toBeVisible();

  const trainer = await (await browser.newContext()).newPage();
  await trainer.goto(await linkFrom(invitee, 'Join'));
  await trainer.getByLabel('Password').fill(PASSWORD);
  await trainer.getByRole('button', { name: 'Join' }).click();
  await expect(trainer.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await trainer.getByRole('link', { name: 'Take attendance' }).first().click();
  await expect(trainer.getByRole('button', { name: 'Start Evening' })).toBeVisible();
  await expect(trainer.getByText('Morning')).toHaveCount(0);
  await expect(trainer.getByRole('link', { name: 'Import' })).toHaveCount(0);
  for (const path of ['/live', '/sessions', '/rejected-scans', '/students']) {
    await trainer.goto(`${inst.url}${path}`);
    await expect(trainer.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(trainer);
  }
});

test('screens fit a phone, Excel files work, and a session closes by itself', async ({ page }) => {
  test.setTimeout(180_000);
  const inst = await schoolWithBatch(page);
  await importStudents(page);
  await page.setViewportSize({ width: 375, height: 812 });
  const pages = { '/': 'Get started', '/take-attendance': 'Python · Main Campus · Students: 3', '/students': 'Chitra Iyer', '/batches': 'Python · Main Campus', '/courses': 'Python', '/sessions': 'No sessions yet', '/import': 'Download template' };
  for (const [path, content] of Object.entries(pages)) {
    await page.goto(`${inst.url}${path}`);
    await expect(page.getByRole('main').getByText(content, { exact: true })).toBeVisible();
    await expectAccessible(page);
  }
  // Made in Excel's format, with a number as roll number.
  await page.getByLabel('CSV or Excel file').setInputFiles('tests/e2e/fixtures/students.xlsx');
  await page.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByText('Esha Menon 101')).toBeVisible();

  await page.goto(`${inst.url}/take-attendance`);
  await page.getByRole('button', { name: 'Start Morning' }).click();
  await page.getByLabel('Minutes open').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('img', { name: 'Attendance QR code' })).toBeVisible();
  await expectAccessible(page);
  const first = await page.getByRole('img', { name: 'Attendance QR code' }).getAttribute('data-code');
  await expect(page.getByRole('img', { name: 'Attendance QR code' })).not.toHaveAttribute('data-code', first!, { timeout: 17_000 });
  await expect(page.getByText('Attendance closed')).toBeVisible({ timeout: 65_000 });
  await expect(page.getByText('0 of 4 present')).toBeVisible();
});
