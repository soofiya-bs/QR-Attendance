import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

export const PASSWORD = 'correct horse battery';
export const rnd = () => randomBytes(4).toString('hex');

/** Waits for an email in the local inbox and returns the link inside it. */
export async function linkFrom(to: string, subject: string): Promise<string> {
  let link = '';
  await expect(async () => {
    const q = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
    const { messages } = (await (await fetch(`http://localhost:8025/api/v1/search?query=${q}`)).json()) as { messages: { ID: string }[] };
    expect(messages.length).toBeGreaterThan(0);
    const { Text } = (await (await fetch(`http://localhost:8025/api/v1/message/${messages[0]!.ID}`)).json()) as { Text: string };
    link = /http\S+/.exec(Text)![0];
  }).toPass({ timeout: 15_000 });
  return link;
}

export async function signUp(page: Page) {
  const slug = `e2e-${rnd()}`;
  const email = `owner@${slug}.test`;
  await page.goto('/signup');
  await page.getByLabel('Institution name').fill('St Marys College');
  await expect(page.getByLabel('Web address')).toHaveValue('st-marys-college');
  await page.getByLabel('Web address').fill(slug);
  await expect(page.getByText('This address is available')).toBeVisible();
  await page.getByLabel('Your name').fill('Asha Nair');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create institution' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await linkFrom(email, 'Confirm your email'));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  return { slug, email, url: `http://${slug}.localhost:3000` };
}

export async function expectAccessible(page: Page) {
  await page.waitForTimeout(250); // let the 180ms entrance fade finish, or contrast is measured mid-fade
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ') + ' ' + (n.failureSummary ?? '').split('\n')[1]).join(' | ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways').toBe(true);
}
