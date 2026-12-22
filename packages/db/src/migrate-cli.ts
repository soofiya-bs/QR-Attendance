import { migrate } from './migrate.ts';

const applied = await migrate({ dir: process.env.MIGRATIONS_DIR ?? 'packages/db/migrations' });
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
