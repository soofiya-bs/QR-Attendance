// Runs the API, worker and web app together with reload on change.
import { spawn } from 'node:child_process';

process.loadEnvFile('.env');
const node = process.execPath;
const jobs = {
  api: [['node_modules/tsx/dist/cli.mjs', 'watch', '--clear-screen=false', 'apps/api/src/server.ts'], '.'],
  worker: [['node_modules/tsx/dist/cli.mjs', 'watch', '--clear-screen=false', 'apps/worker/src/server.ts'], '.'],
  web: [['../../node_modules/next/dist/bin/next', 'dev', '-p', '3000'], 'apps/web'],
};
const children = Object.entries(jobs).map(([name, [args, cwd]]) => {
  const c = spawn(node, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, `[${name}] `)));
  c.on('exit', (code) => { if (code) { console.error(`[${name}] stopped with code ${code}`); stop(); } });
  return c;
});
function stop() { children.forEach((c) => c.kill()); process.exit(); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
