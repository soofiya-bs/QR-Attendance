const RESERVED = new Set([
  'www', 'api', 'app', 'admin', 'platform', 'support', 'help', 'status', 'mail', 'smtp', 'ftp', 'cdn', 'static',
  'assets', 'docs', 'blog', 'billing', 'login', 'signup', 'staging', 'dev', 'test', 'demo', 'sbs',
]);

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export function isUsableSlug(slug: string): boolean {
  // "--" in positions 3-4 is reserved for punycode, so it is refused everywhere.
  return SLUG_PATTERN.test(slug) && !slug.includes('--') && !RESERVED.has(slug);
}

export function suggestSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/** "acme.example.com" with root "example.com" gives "acme"; the root itself or any other host gives null. */
export function slugFromHost(host: string, rootHost: string): string | null {
  const h = host.toLowerCase();
  const suffix = `.${rootHost.toLowerCase()}`;
  if (!h.endsWith(suffix)) return null;
  const slug = h.slice(0, -suffix.length);
  return SLUG_PATTERN.test(slug) ? slug : null;
}
