import { expect, test } from '@playwright/test';
import { expectAccessible, linkFrom, PASSWORD, rnd, signUp } from './helpers';

test('an owner signs up, adds a branch and invites a branch admin, who sees only their part', async ({ page, browser }) => {
  const inst = await signUp(page);
  await expectAccessible(page);

  await page.getByRole('link', { name: /Add your first branch/ }).click();
  await page.getByRole('button', { name: 'Add branch' }).click();
  await page.getByRole('dialog').getByLabel('Branch name').fill('Main Campus');
  await expectAccessible(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Add branch' }).click();
  await expect(page.getByRole('cell', { name: 'Main Campus', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Trainers & staff' }).click();
  await page.getByRole('button', { name: 'Invite person' }).click();
  const invitee = `ravi@${inst.slug}.test`;
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Ravi Kumar');
  await dialog.getByLabel('Email').fill(invitee);
  await dialog.getByLabel('Role').selectOption('branch_admin');
  await dialog.getByLabel('Branch').selectOption({ label: 'Main Campus' });
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('row', { name: /Ravi Kumar/ })).toContainText('Invited');
  await expectAccessible(page);

  const other = await (await browser.newContext()).newPage();
  await other.goto(await linkFrom(invitee, 'Join'));
  await expect(other.getByRole('heading', { name: 'Join St Marys College' })).toBeVisible();
  await other.getByLabel('Password').fill(PASSWORD);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(other.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const nav = other.getByRole('navigation', { name: 'Menu' });
  await expect(nav.getByRole('link', { name: 'Branches' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Audit log' })).toHaveCount(0);

  // Turning off access takes effect on the other person's next click.
  await page.reload();
  await page.getByRole('button', { name: 'Actions for Ravi Kumar' }).click();
  await page.getByRole('menuitem', { name: 'Turn off access' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Turn off access' }).click();
  await expect(page.getByRole('row', { name: /Ravi Kumar/ })).toContainText('Access off');
  await other.reload();
  await expect(other).toHaveURL(/\/login$/);
});

test('login, wrong password, password reset and logout', async ({ page }) => {
  const inst = await signUp(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByText('Log in to St Marys College')).toBeVisible();
  await page.getByLabel('Email').fill(inst.email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Wrong email or password.');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(inst.email);
  await page.getByRole('button', { name: 'Send link' }).click();
  await page.goto(await linkFrom(inst.email, 'Reset your password'));
  await page.getByLabel('New password').fill('a completely new one');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('link', { name: 'Log in' }).click();
  await page.getByLabel('Email').fill(inst.email);
  await page.getByLabel('Password').fill('a completely new one');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
});

test('settings, audit log, search and unfinished sections', async ({ page }) => {
  await signUp(page);
  await page.keyboard.press('Control+k');
  await page.getByLabel('Type a name or page').fill('sett');
  await page.getByRole('dialog').getByRole('link', { name: /Settings/ }).click();
  await page.getByLabel('Institution name').fill('Renamed College');
  await page.getByRole('button', { name: 'Save changes' }).first().click();
  await expect(page.getByText('Changes saved')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('row', { name: /Settings changed/ })).toContainText('Asha Nair');
  await expectAccessible(page);
  await page.getByRole('link', { name: /^Reports/ }).click();
  await expect(page.getByText('Reports arrives in Phase 3')).toBeVisible();
});

test('works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Trainers & staff' }).click();
  await expect(page.getByRole('heading', { name: 'Trainers & staff', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectAccessible(page);
});

test('public pages and the component library are accessible', async ({ page }) => {
  for (const path of ['/', '/signup', '/design-system']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(page);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/design-system');
  await expectAccessible(page);
  await page.goto(`http://nobody-${rnd()}.localhost:3000/`);
  await expect(page.getByText('No institution uses this address')).toBeVisible();
});
