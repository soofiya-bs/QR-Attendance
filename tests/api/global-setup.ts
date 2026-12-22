import pg from 'pg';
import { existsSync } from 'node:fs';
import { migrate } from '../../packages/db/src/migrate.ts';

/** Builds a fresh, separate database for each run. The development database is never touched. */
export default async function setup() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  process.env.DB_NAME = 'attendance_test';
  const host = process.env.DB_HOST ?? 'localhost';
  const port = Number(process.env.DB_PORT ?? 5433);
  const admin = new pg.Client({ host, port, user: 'att_owner', password: process.env.DB_OWNER_PASSWORD, database: 'attendance' });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS attendance_test WITH (FORCE)');
  await admin.query('CREATE DATABASE attendance_test');
  await admin.end();
  await migrate({ dir: 'packages/db/migrations' });
}
