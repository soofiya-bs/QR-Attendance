// Creates .env with random local secrets, or adds settings introduced since it was made. Never changes existing values.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const file = new URL('../.env', import.meta.url);
const secret = (n) => randomBytes(n).toString('hex');
const settings = {
  DB_OWNER_PASSWORD: secret(18),
  DB_APP_PASSWORD: secret(18),
  DB_WORKER_PASSWORD: secret(18),
  APP_SECRET: secret(32),
  DB_HOST: 'localhost',
  DB_PORT: '5433',
  DB_NAME: 'attendance',
  REDIS_URL: 'redis://localhost:6380',
  ROOT_URL: 'http://localhost:3000',
  COOKIE_SECURE: 'false',
  SMTP_URL: 'smtp://localhost:1025',
  MAIL_FROM: '"SBS Attendance <no-reply@localhost>"',
  COMPONENT_LIBRARY: 'true',
  SIGNUPS_PER_HOUR: '500', // browser tests sign up many institutions from one address; the default elsewhere is 10
};

if (!existsSync(file)) writeFileSync(file, '# Local development secrets. Never commit this file.\n');
const current = readFileSync(file, 'utf8');
const missing = Object.entries(settings).filter(([k]) => !new RegExp(`^${k}=`, 'm').test(current));
if (missing.length) {
  appendFileSync(file, (current.endsWith('\n') ? '' : '\n') + missing.map(([k, v]) => `${k}=${v}\n`).join(''));
  console.log(`Added to .env: ${missing.map(([k]) => k).join(', ')}`);
}
