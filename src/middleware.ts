import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import {
  getCursorAnalyticsSessionFromCookieHeader,
  isCursorAnalyticsAuthRequired,
  isCursorAnalyticsAuthedFromCookieHeader,
  sessionHasCursorAnalyticsPermission,
} from '@/lib/cursorAnalyticsAuth';
import { requireTvSession } from '@/lib/tvAccess';

/** The one Jira route that is not a TV page: it has its own shared-secret check (see README), so the TV gate does not answer for it. */
const WEBSITE_HEALTH_TICKET_PATH = '/api/jira/website-health-ticket';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Every Jira route runs on a server-side token, so none of them answers an anonymous caller (Kyle, 12/1/2026). The route handlers
  // call the same guard; this is the net for a route nobody remembered to guard.
  if (pathname === '/api/jira' || pathname.startsWith('/api/jira/')) {
    if (pathname === WEBSITE_HEALTH_TICKET_PATH) return NextResponse.next();
    const denied = await requireTvSession(request);
    return denied ?? NextResponse.next();
  }

  if (!pathname.startsWith('/cursor-analytics') && !pathname.startsWith('/api/cursor-analytics')) {
    return NextResponse.next();
  }

  if (pathname === '/api/cursor-analytics/auth') {
    return NextResponse.next();
  }

  if (!isCursorAnalyticsAuthRequired()) {
    if (pathname.startsWith('/api/cursor-analytics')) {
      return NextResponse.json(
        {
          ok: false,
          message: 'Cursor analytics Entra auth is not configured. Access denied (fail closed).',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (pathname.startsWith('/cursor-analytics')) {
      if (pathname === '/cursor-analytics/login') {
        return NextResponse.next();
      }
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/cursor-analytics/login';
      loginUrl.searchParams.set('next', pathname);
      loginUrl.searchParams.set('error', 'misconfigured');
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  const cookieHeader = request.headers.get('cookie');
  const authed = await isCursorAnalyticsAuthedFromCookieHeader(cookieHeader);
  if (authed) {
    return NextResponse.next();
  }

  const session = await getCursorAnalyticsSessionFromCookieHeader(cookieHeader);
  const deniedMessage = session
    ? 'Signed in but missing dashboard.cursorAnalytics.view permission.'
    : 'Microsoft Entra sign-in required.';

  if (pathname.startsWith('/api/cursor-analytics')) {
    return NextResponse.json(
      { ok: false, message: deniedMessage },
      { status: session ? 403 : 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (pathname.startsWith('/cursor-analytics')) {
    if (pathname === '/cursor-analytics/login') {
      return NextResponse.next();
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/cursor-analytics/login';
    loginUrl.searchParams.set('next', pathname);
    if (session && !sessionHasCursorAnalyticsPermission(session)) {
      loginUrl.searchParams.set('error', 'forbidden');
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/cursor-analytics/:path*', '/api/cursor-analytics/:path*', '/api/jira/:path*'],
};
