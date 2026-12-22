export interface Config {
  rootUrl: URL;
  cookieSecure: boolean;
  /** Raised only by automated tests, which sign up many institutions from one address. */
  signupsPerHour: number;
  logger: boolean;
  /** Signs QR and activation codes. */
  appSecret: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rootUrl = new URL(env.ROOT_URL ?? 'http://localhost:3000');
  const cookieSecure = env.COOKIE_SECURE !== 'false';
  const local = rootUrl.hostname === 'localhost';
  if (!local && (!cookieSecure || rootUrl.protocol !== 'https:')) {
    throw new Error('ROOT_URL must be https and COOKIE_SECURE must be on outside localhost.');
  }
  return { rootUrl, cookieSecure, signupsPerHour: Number(env.SIGNUPS_PER_HOUR ?? 10), logger: true, appSecret: env.APP_SECRET ?? '' };
}

export function tenantUrl(rootUrl: URL, slug: string, path: string): string {
  return `${rootUrl.protocol}//${slug}.${rootUrl.host}${path}`;
}
