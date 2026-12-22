import { NextResponse, type NextRequest } from 'next/server';
import { slugFromHost } from '@att/core';

/**
 * One app serves every address:
 *   example.com          -> src/app/site   (sign-up, find your institution)
 *   <slug>.example.com   -> src/app/t      (that institution)
 *   /api/* on either     -> the API
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith('/api/')) {
    return NextResponse.rewrite(new URL(pathname + search, process.env.API_ORIGIN ?? 'http://localhost:4000'));
  }
  if (pathname === '/design-system') return NextResponse.next();
  const rootHost = new URL(process.env.ROOT_URL ?? 'http://localhost:3000').host;
  const area = slugFromHost(req.headers.get('host') ?? '', rootHost) ? '/t' : '/site';
  const url = req.nextUrl.clone();
  url.pathname = area + (pathname === '/' ? '' : pathname);
  return NextResponse.rewrite(url);
}

export const config = { matcher: ['/((?!_next/|icon\\.svg|icon-\\d+\\.png|student\\.webmanifest|robots\\.txt|favicon\\.ico).*)'] };
