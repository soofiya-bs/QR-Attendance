// Bundles the API, worker and migration runner. npm packages stay external.
import { build } from 'esbuild';

await build({
  entryPoints: { api: 'apps/api/src/server.ts', worker: 'apps/worker/src/server.ts', migrate: 'packages/db/src/migrate-cli.ts' },
  outdir: 'dist', bundle: true, platform: 'node', format: 'esm', target: 'node24', sourcemap: true,
  plugins: [{
    name: 'external-packages',
    setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.kind === 'entry-point' || a.path.startsWith('@att/') || /^[a-z]:/i.test(a.path) ? undefined : { path: a.path, external: true })),
  }],
});
