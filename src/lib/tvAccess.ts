import { jwtVerify, SignJWT } from 'jose';

import { readCookieValue } from '@/lib/cursorAnalyticsSession';

/**
 * TV access: the sign-in that lets an office display (and only a display or a person holding the access key) read the dashboard's
 * Jira routes (Kyle, 12/1/2026: "public users cannot query our jira").
 *
 * The Jira routes run on a server-side token, so anything that can reach them can read Jira. Until now anyone on the public internet
 * could. A request must now carry a signed session cookie, which a display gets once by opening `/tv-enroll?key=<TV_ACCESS_KEY>`.
 * It reuses the dashboard's existing pattern (an HS256 JWT in an HttpOnly cookie, as the Cursor analytics Entra session does) rather
 * than adding an auth system, but it has no user identity: a TV browser cannot do an interactive Microsoft sign-in.
 *
 * Two server-only env values, both required, both at least {@link MIN_SECRET_LENGTH} characters, or the routes FAIL CLOSED (503):
 *  - TV_ACCESS_KEY      what a display presents once, at /tv-enroll.
 *  - TV_SESSION_SECRET  what signs the cookie.
 * Rotating EITHER revokes every session already issued: the token carries a fingerprint of the access key, and is signed with the secret.
 *
 * This module is imported by the middleware (edge runtime), so it uses only jose and WebCrypto, never `node:crypto`.
 */

export const TV_ACCESS_KEY_ENV = 'TV_ACCESS_KEY';
export const TV_SESSION_SECRET_ENV = 'TV_SESSION_SECRET';
export const TV_SESSION_COOKIE = 'tv-session';

/** Long enough that guessing is not a real attack, short enough to type into a deploy console. */
export const MIN_SECRET_LENGTH = 32;
/** A display stays enrolled for a year; rotating the key or secret revokes it sooner. */
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 365;
const TOKEN_SUBJECT = 'tv';

function readConfig(): { key: string; secret: string } | null {
  const key = process.env[TV_ACCESS_KEY_ENV] ?? '';
  const secret = process.env[TV_SESSION_SECRET_ENV] ?? '';
  if (key.length < MIN_SECRET_LENGTH || secret.length < MIN_SECRET_LENGTH) return null;
  return { key, secret };
}

export function isTvAccessConfigured(): boolean {
  return readConfig() !== null;
}

/** The configured access key, for the enrolment route to compare against. Null when not configured. */
export function getTvAccessKey(): string | null {
  return readConfig()?.key ?? null;
}

async function keyFingerprint(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createTvSessionToken(): Promise<string | null> {
  const config = readConfig();
  if (!config) return null;
  return new SignJWT({ sub: TOKEN_SUBJECT, kh: await keyFingerprint(config.key) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${String(SESSION_MAX_AGE_SEC)}s`)
    .sign(new TextEncoder().encode(config.secret));
}

export async function hasValidTvSession(cookieHeader: string | null): Promise<boolean> {
  const config = readConfig();
  if (!config) return false;
  const token = readCookieValue(cookieHeader, TV_SESSION_COOKIE);
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(config.secret), { algorithms: ['HS256'] });
    return payload.sub === TOKEN_SUBJECT && payload.kh === (await keyFingerprint(config.key));
  } catch {
    return false;
  }
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * Guard for a route handler (and the middleware): returns the refusal to send, or null when the caller holds a valid TV session.
 * 503 when the access env is not configured, 401 otherwise. Call it FIRST, before any Jira call is made.
 */
export async function requireTvSession(request: Request): Promise<Response | null> {
  if (!isTvAccessConfigured()) {
    return Response.json(
      { ok: false, message: 'TV access is not configured. Access denied (fail closed).' },
      { status: 503, headers: NO_STORE },
    );
  }
  if (await hasValidTvSession(request.headers.get('cookie'))) return null;
  return Response.json({ ok: false, message: 'Sign-in required.' }, { status: 401, headers: NO_STORE });
}

export function tvSessionCookieOptions(): { httpOnly: true; sameSite: 'lax'; path: string; maxAge: number; secure: boolean } {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
    secure: process.env.NODE_ENV === 'production',
  };
}

/**
 * Where /tv-enroll may send the display afterwards: a `/tv` page on this site, nothing else. Slug characters only, so no scheme,
 * host, backslash, dot segment, encoded dots or query string can get through (no open redirect, and the key is never carried on).
 */
export function sanitizeTvNext(next: string | null): string {
  if (next && /^\/tv(?:\/[A-Za-z0-9_-]+)*$/.test(next)) return next;
  return '/tv';
}
