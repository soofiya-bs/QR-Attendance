import type { NextConfig } from 'next';
import { join } from 'node:path';

const headers = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
];

export default {
  transpilePackages: ['@att/core', '@att/ui'],
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  turbopack: { root: join(import.meta.dirname, '../..') },
  allowedDevOrigins: ['*.localhost'],
  typescript: { ignoreBuildErrors: true }, // checked separately by `npm run typecheck`, which CI requires
  headers: async () => [{ source: '/:path*', headers }],
} satisfies NextConfig;
