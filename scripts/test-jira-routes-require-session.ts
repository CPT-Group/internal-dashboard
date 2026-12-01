/**
 * Tests that NO /api/jira/* route answers an anonymous caller (Kyle, 12/1/2026: "public users cannot query our jira").
 *
 * Background: the Jira routes run on a server-side token (KYLE_JIRA_TOKEN) and were reachable by anyone on the public site. The
 * MuleSoft-secret RCA (NOVA-7161) named the unauthenticated /api/jira/search as the likely leak path. #33 cut that route to a
 * named-query allowlist; this closes it completely: a request must carry a signed TV session cookie, which a display gets once
 * from /tv-enroll with the TV access key.
 *
 * No network: global fetch is stubbed and any call to Jira is recorded, so "refused" is proven by NO Jira call being made.
 * No real credentials are used.
 *
 * Run: npm run test:jira-routes-auth
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';

import {
  TV_ACCESS_KEY_ENV,
  TV_SESSION_COOKIE,
  TV_SESSION_SECRET_ENV,
  createTvSessionToken,
  isTvAccessConfigured,
  sanitizeTvNext,
} from '../src/lib/tvAccess';
import { config as middlewareConfig, middleware } from '../src/middleware';
import { GET as enrollGET } from '../src/app/tv-enroll/route';
import { GET as jiraSearchGET } from '../src/app/api/jira/search/route';
import { GET as jiraTransitionsGET } from '../src/app/api/jira/transitions/route';
import { GET as jiraWorklogsTodayGET } from '../src/app/api/jira/worklogs-today/route';
import { POST as websiteHealthTicketPOST } from '../src/app/api/jira/website-health-ticket/route';
import { NOVA_CORE_DEVS } from '../src/constants';
import { WEBSITE_HEALTH_TICKET_SECRET_ENV, WEBSITE_HEALTH_TICKET_SECRET_HEADER } from '../src/lib/websiteHealthTicketAuth';

const DUMMY_JIRA_HOST = 'jira.route-test.invalid';
const KEY = 'tv-test-access-key-0123456789abcdef0123456789';
const SECRET = 'tv-test-session-secret-0123456789abcdef0123456789abcdef';
const OTHER_SECRET = 'a-completely-different-session-secret-0123456789abcdef';

process.env.JIRA_BASE_URL = `https://${DUMMY_JIRA_HOST}`;
process.env.KYLE_EMAIL = 'route-test@example.invalid';
process.env.KYLE_JIRA_TOKEN = 'route-test-dummy-token';
delete process.env.JIRA_IMPEDIMENTS_TEAMS_WEBHOOK_URL;
delete process.env[WEBSITE_HEALTH_TICKET_SECRET_ENV];
delete process.env.WEBSITE_HEALTH_ROUTES_ENABLED;

const jiraCalls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (new URL(url).host !== DUMMY_JIRA_HOST) throw new Error(`Unexpected network call in test: ${new URL(url).host}`);
  jiraCalls.push(url);
  return Response.json({ issues: [], isLast: true, values: [] });
}) as typeof fetch;

function configure(): void {
  process.env[TV_ACCESS_KEY_ENV] = KEY;
  process.env[TV_SESSION_SECRET_ENV] = SECRET;
}
function unconfigure(): void {
  delete process.env[TV_ACCESS_KEY_ENV];
  delete process.env[TV_SESSION_SECRET_ENV];
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  jiraCalls.length = 0;
  configure();
  await fn();
  passed += 1;
  console.log(`ok ${name}`);
}

const nova = NOVA_CORE_DEVS.map((d) => d.accountId).join(',');
function req(pathAndQuery: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost${pathAndQuery}`, cookie ? { headers: { cookie } } : undefined);
}
const ROUTES: ReadonlyArray<{ name: string; call: (cookie?: string) => Promise<Response> }> = [
  { name: 'search', call: (c) => jiraSearchGET(req('/api/jira/search?query=nova-open', c)) },
  { name: 'transitions', call: (c) => jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1', c)) },
  { name: 'worklogs-today', call: (c) => jiraWorklogsTodayGET(req(`/api/jira/worklogs-today?accountIds=${nova}`, c)) },
];

/** The key fingerprint a real token carries (first 8 bytes of SHA-256, hex), to forge a token that is wrong in exactly one other way. */
function fingerprintOf(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest().subarray(0, 8).toString('hex');
}

async function validCookie(): Promise<string> {
  const token = await createTvSessionToken();
  assert.ok(token, 'a token can be issued when configured');
  return `${TV_SESSION_COOKIE}=${token}`;
}

async function forgedToken(secret: string, claims: Record<string, unknown>, expiresIn: string | number): Promise<string> {
  return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(expiresIn).sign(new TextEncoder().encode(secret));
}

async function main(): Promise<void> {
  // ── 1. every route refuses an anonymous caller, and makes NO Jira call ──────────────────────────────────────────────────
  for (const route of ROUTES) {
    await test(`${route.name}: no cookie -> 401 and no Jira call`, async () => {
      const res = await route.call();
      assert.equal(res.status, 401);
      assert.equal(jiraCalls.length, 0);
      const body = (await res.json()) as { ok?: boolean; message?: string };
      assert.equal(body.ok, false);
      assert.match(body.message ?? '', /sign-in required/i);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    });

    await test(`${route.name}: a valid session cookie is answered (the control: the refusal above is the gate)`, async () => {
      const res = await route.call(await validCookie());
      assert.notEqual(res.status, 401);
      assert.notEqual(res.status, 503);
      assert.ok(jiraCalls.length > 0, 'the route reached Jira');
    });

    await test(`${route.name}: not configured -> 503 and no Jira call, even with a cookie (fail closed)`, async () => {
      const cookie = await validCookie();
      unconfigure();
      const res = await route.call(cookie);
      assert.equal(res.status, 503);
      assert.equal(jiraCalls.length, 0);
    });

    await test(`${route.name}: garbage, forged, wrong-secret, expired and claimless cookies are all refused`, async () => {
      const bad = [
        `${TV_SESSION_COOKIE}=not-a-jwt`,
        `${TV_SESSION_COOKIE}=`,
        `other=${(await validCookie()).split('=')[1]}`, // right token, wrong cookie name
        `${TV_SESSION_COOKIE}=${await forgedToken(OTHER_SECRET, { sub: 'tv' }, '1h')}`, // signed with another secret
        `${TV_SESSION_COOKIE}=${await forgedToken(SECRET, { sub: 'tv' }, Math.floor(Date.now() / 1000) - 60)}`, // expired
        `${TV_SESSION_COOKIE}=${await forgedToken(SECRET, { sub: 'someone-else' }, '1h')}`, // right secret, not a TV token
        `${TV_SESSION_COOKIE}=${await forgedToken(SECRET, { sub: 'tv' }, '1h')}`, // right secret and sub, but not bound to the access key
        `${TV_SESSION_COOKIE}=${await forgedToken(SECRET, { sub: 'someone-else', kh: fingerprintOf(KEY) }, '1h')}`, // right secret and key binding, wrong subject
      ];
      for (const cookie of bad) {
        const res = await route.call(cookie);
        assert.equal(res.status, 401, `refused: ${cookie.slice(0, 40)}`);
      }
      assert.equal(jiraCalls.length, 0);
    });
  }

  // ── 2. revocation: rotating either secret invalidates every issued session ───────────────────────────────────────────────
  await test('rotating the TV access key revokes sessions issued under the old key', async () => {
    const cookie = await validCookie();
    process.env[TV_ACCESS_KEY_ENV] = `${KEY}-rotated`;
    assert.equal((await ROUTES[0].call(cookie)).status, 401);
  });

  await test('rotating the session secret revokes sessions issued under the old secret', async () => {
    const cookie = await validCookie();
    process.env[TV_SESSION_SECRET_ENV] = OTHER_SECRET;
    assert.equal((await ROUTES[0].call(cookie)).status, 401);
  });

  await test('weak values count as not configured (short key, short secret)', async () => {
    process.env[TV_ACCESS_KEY_ENV] = 'short';
    assert.equal(isTvAccessConfigured(), false);
    configure();
    process.env[TV_SESSION_SECRET_ENV] = 'short';
    assert.equal(isTvAccessConfigured(), false);
    assert.equal(await createTvSessionToken(), null);
    assert.equal((await ROUTES[0].call()).status, 503);
  });

  // ── 3. the enrolment route ───────────────────────────────────────────────────────────────────────────────────────────────
  await test('enroll: wrong, missing and empty keys get 401 and NO cookie', async () => {
    for (const q of ['key=wrong', 'key=', '', `key=${KEY}x`, `key=${KEY.slice(0, -1)}`]) {
      const res = await enrollGET(req(`/tv-enroll?${q}&next=/tv/dev-corner-one`));
      assert.equal(res.status, 401, q);
      assert.equal(res.headers.get('set-cookie'), null, q);
    }
  });

  await test('enroll: not configured -> 503 and NO cookie, even with the right-looking key', async () => {
    unconfigure();
    const res = await enrollGET(req(`/tv-enroll?key=${KEY}&next=/tv/dev-corner-one`));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('set-cookie'), null);
  });

  await test('enroll: the right key sets an HttpOnly, SameSite=Lax session cookie and redirects without the key', async () => {
    const res = await enrollGET(req(`/tv-enroll?key=${encodeURIComponent(KEY)}&next=/tv/dev-corner-one`));
    assert.equal(res.status, 303);
    const location = new URL(res.headers.get('location') ?? '', 'http://localhost');
    assert.equal(location.pathname, '/tv/dev-corner-one');
    assert.ok(!location.search.includes('key'), 'the key is not carried to the next page');
    assert.ok(!(res.headers.get('location') ?? '').includes(KEY));
    const setCookie = res.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.startsWith(`${TV_SESSION_COOKIE}=`));
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=lax/i);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=\d+/i);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  });

  await test('enroll: the cookie it sets opens every Jira route (the round trip the TVs do)', async () => {
    const res = await enrollGET(req(`/tv-enroll?key=${encodeURIComponent(KEY)}`));
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
    for (const route of ROUTES) {
      const answered = await route.call(cookie);
      assert.notEqual(answered.status, 401, route.name);
    }
  });

  await test('enroll: "next" can only be a /tv page on this site (no open redirect)', async () => {
    const hostile = [
      'https://evil.example/tv/x',
      '//evil.example/tv/x',
      '/\\evil.example',
      '/tv/../api/jira/search',
      '/api/jira/search',
      '/cursor-analytics',
      'javascript:alert(1)',
      '/tv\\evil',
      '/tv/%2e%2e/api',
      '',
    ];
    for (const next of hostile) {
      const res = await enrollGET(req(`/tv-enroll?key=${encodeURIComponent(KEY)}&next=${encodeURIComponent(next)}`));
      assert.equal(res.status, 303, next);
      const target = new URL(res.headers.get('location') ?? '', 'http://localhost');
      assert.equal(target.origin, 'http://localhost', `stays on this origin: ${next}`);
      assert.ok(target.pathname === '/tv' || target.pathname.startsWith('/tv/'), `lands on a /tv page: ${next} -> ${target.pathname}`);
      assert.ok(!target.pathname.includes('..'), next);
    }
    assert.equal(sanitizeTvNext('/tv/trevor'), '/tv/trevor');
    assert.equal(sanitizeTvNext('/tv'), '/tv');
    assert.equal(sanitizeTvNext(null), '/tv');
  });

  // ── 4. the middleware is the safety net for any route nobody remembered to guard ─────────────────────────────────────────
  await test('middleware: an anonymous /api/jira/* request is refused before any route runs', async () => {
    for (const p of ['/api/jira/search?query=nova-open', '/api/jira/transitions?keys=CM-1', '/api/jira/a-route-added-next-year', '/api/jira/']) {
      const res = await middleware(req(p));
      assert.equal(res.status, 401, p);
    }
    assert.equal(jiraCalls.length, 0);
  });

  await test('middleware: a valid session passes; unconfigured fails closed (503)', async () => {
    const ok = await middleware(req('/api/jira/search?query=nova-open', await validCookie()));
    assert.notEqual(ok.status, 401);
    assert.notEqual(ok.status, 503);
    const cookie = await validCookie();
    unconfigure();
    assert.equal((await middleware(req('/api/jira/search?query=nova-open', cookie))).status, 503);
  });

  await test('middleware: website-health-ticket keeps its OWN shared-secret check (it is not a TV page)', async () => {
    const res = await middleware(req('/api/jira/website-health-ticket'));
    assert.notEqual(res.status, 401, 'the TV gate does not answer for it');
    process.env[WEBSITE_HEALTH_TICKET_SECRET_ENV] = 'route-test-ticket-secret-0123456789';
    const direct = await websiteHealthTicketPOST(
      new NextRequest('http://localhost/api/jira/website-health-ticket', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }),
    );
    assert.equal(direct.status, 401, 'without its secret header it is still refused by its own check');
    assert.ok(WEBSITE_HEALTH_TICKET_SECRET_HEADER.length > 0);
    delete process.env[WEBSITE_HEALTH_TICKET_SECRET_ENV];
  });

  await test('middleware: cursor-analytics and other paths behave as before', async () => {
    const analytics = await middleware(req('/api/cursor-analytics'));
    assert.equal(analytics.status, 503); // Entra not configured here: fail closed, unchanged
    const other = await middleware(req('/tv/dev-corner-one'));
    assert.notEqual(other.status, 401);
    assert.notEqual(other.status, 503);
    const enroll = await middleware(req('/tv-enroll?key=x'));
    assert.notEqual(enroll.status, 401);
  });

  await test('middleware matcher: it is actually invoked for /api/jira/* (and still for the Cursor analytics paths)', () => {
    const matcher = middlewareConfig.matcher as string[];
    assert.ok(matcher.includes('/api/jira/:path*'));
    assert.ok(matcher.includes('/cursor-analytics/:path*'));
    assert.ok(matcher.includes('/api/cursor-analytics/:path*'));
  });

  // ── 5. nobody can add a Jira route that forgets the guard ────────────────────────────────────────────────────────────────
  await test('every route.ts under src/app/api/jira calls requireTvSession (website-health-ticket excepted by name)', () => {
    const root = path.resolve(__dirname, '../src/app/api/jira');
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (entry === 'route.ts') files.push(full);
      }
    };
    walk(root);
    assert.ok(files.length >= 4, `found the Jira routes (${files.length})`);
    const exceptions = new Set(['website-health-ticket']);
    for (const file of files) {
      const name = path.basename(path.dirname(file));
      if (exceptions.has(name)) continue;
      assert.match(readFileSync(file, 'utf8'), /requireTvSession\(/, `${name} calls requireTvSession`);
    }
  });

  console.log(`\n${passed} tests passed`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
