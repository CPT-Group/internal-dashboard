import { NextRequest, NextResponse } from 'next/server';

import { sharedSecretMatches } from '@/lib/sharedSecret';
import {
  TV_SESSION_COOKIE,
  createTvSessionToken,
  getTvAccessKey,
  sanitizeTvNext,
  tvSessionCookieOptions,
} from '@/lib/tvAccess';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } as const;

/**
 * GET /tv-enroll?key=<TV_ACCESS_KEY>[&next=/tv/<slug>]
 *
 * Enrols a display: with the right key it sets the signed TV session cookie (see src/lib/tvAccess.ts) and redirects to `next` (a /tv page
 * on this site only; the key is not carried on). A display's start URL is this link, so it is idempotent: a TV that loses its cookie
 * enrols again on its next load. Wrong or missing key: 401 and no cookie. Not configured: 503 and no cookie.
 *
 * The key travels in the query string (a TV has no way to type a secret), so the response says `Referrer-Policy: no-referrer` and the
 * page it redirects to does not see it. Rotate TV_ACCESS_KEY to revoke every enrolled display at once.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const expected = getTvAccessKey();
  if (expected === null) {
    return NextResponse.json(
      { ok: false, message: 'TV access is not configured. Access denied (fail closed).' },
      { status: 503, headers: NO_STORE },
    );
  }

  const provided = request.nextUrl.searchParams.get('key');
  if (!sharedSecretMatches(provided, expected)) {
    return NextResponse.json({ ok: false, message: 'Invalid access key.' }, { status: 401, headers: NO_STORE });
  }

  const token = await createTvSessionToken();
  if (token === null) {
    return NextResponse.json({ ok: false, message: 'TV access is not configured.' }, { status: 503, headers: NO_STORE });
  }

  const target = request.nextUrl.clone();
  target.pathname = sanitizeTvNext(request.nextUrl.searchParams.get('next'));
  target.search = '';
  const response = NextResponse.redirect(target, 303);
  response.cookies.set(TV_SESSION_COOKIE, token, tvSessionCookieOptions());
  for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
  return response;
}
