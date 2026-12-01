/**
 * Tests for what the public API routes return and accept: people fields in Jira search results, the GitHub
 * webhook without a signing secret, the response headers, and the routes that are off unless switched on.
 * No network: global fetch is stubbed and refuses any host other than the dummy Jira host. No real
 * credentials or data are used.
 *
 * Run: npm run test:api-response-hardening
 */

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';

import nextConfig from '../next.config';
import { GET as jiraSearchGET } from '../src/app/api/jira/search/route';
import { GET as webhookGET, POST as webhookPOST } from '../src/app/api/webhooks/github/route';
import { GET as healthGET, POST as healthPOST } from '../src/app/api/website-health/route';
import { GET as healthSiteGET } from '../src/app/api/website-health/site/route';
import { POST as healthDailyPOST } from '../src/app/api/website-health/daily-report/route';
import { POST as healthByDatePOST } from '../src/app/api/website-health/report-by-date/route';
import { POST as healthSubmissionPOST } from '../src/app/api/website-health/submission-report/route';
import { GET as sfWhoamiGET } from '../src/app/api/sf/whoami/route';
import { GET as sfProjectsGET } from '../src/app/api/sf/projects/route';
import { GET as sfSupportChannelGET } from '../src/app/api/sf/support-channel/route';
import { GET as sfDescribeGET } from '../src/app/api/sf/describe/support-channel/route';
import { enableTvSessionForTest } from './lib/tvSessionTestCookie';

const DUMMY_JIRA_HOST = 'jira.route-test.invalid';
const HEALTH_FLAG = 'WEBSITE_HEALTH_ROUTES_ENABLED';
const SALESFORCE_FLAG = 'SALESFORCE_DEBUG_ROUTES_ENABLED';
const WEBHOOK_SECRET = 'GITHUB_WEBHOOK_SECRET';

for (const key of [
  HEALTH_FLAG,
  SALESFORCE_FLAG,
  WEBHOOK_SECRET,
  'GITHUB_WEBHOOK_CPT_GROUP',
  'JIRA_IMPEDIMENTS_TEAMS_WEBHOOK_URL',
  'PROD_DB_SERVER',
  'PROD_DB_USER',
  'PROD_DB_PASSWORD',
]) delete process.env[key];
process.env.JIRA_BASE_URL = `https://${DUMMY_JIRA_HOST}`;
process.env.KYLE_EMAIL = 'route-test@example.invalid';
process.env.KYLE_JIRA_TOKEN = 'route-test-dummy-token';

const fetched: string[] = [];
let jiraBody: unknown = { issues: [], isLast: true };
globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  fetched.push(url);
  if (new URL(url).host !== DUMMY_JIRA_HOST) return new Response('ok');
  return Response.json(jiraBody);
}) as typeof fetch;

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  fetched.length = 0;
  jiraBody = { issues: [], isLast: true };
  try {
    await fn();
    passed += 1;
    console.log(`ok ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`NOT OK ${name}\n   ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
  }
}

const url = (path: string) => `http://localhost${path}`;
// Every Jira route needs a TV session (Kyle, 12/1/2026); these tests are about what the routes do for a signed-in caller.
let tvCookie = '';
const get = (path: string) => new NextRequest(url(path), { headers: { cookie: tvCookie } });
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  new NextRequest(url(path), { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });

/** A Jira user object as the REST API returns it, with invented values. */
function jiraUser(n: number) {
  return {
    self: `https://${DUMMY_JIRA_HOST}/rest/api/3/user?accountId=acct-${n}`,
    accountId: `acct-${n}`,
    accountType: 'atlassian',
    emailAddress: `person${n}@example.invalid`,
    avatarUrls: { '48x48': 'https://avatar.example.invalid/a.png' },
    displayName: `Person ${n}`,
    active: true,
    timeZone: 'America/Los_Angeles',
  };
}

interface RouteCase {
  readonly name: string;
  readonly call: () => Promise<Response>;
}

const HEALTH_ROUTES: readonly RouteCase[] = [
  { name: 'website-health summary', call: () => healthGET(get('/api/website-health')) },
  { name: 'website-health run', call: () => healthPOST(post('/api/website-health', '{}')) },
  { name: 'website-health site', call: () => healthSiteGET(get('/api/website-health/site?siteKey=x')) },
  { name: 'daily report', call: () => healthDailyPOST(post('/api/website-health/daily-report', '{}')) },
  { name: 'report by date', call: () => healthByDatePOST(post('/api/website-health/report-by-date', '{}')) },
  { name: 'submission report', call: () => healthSubmissionPOST(post('/api/website-health/submission-report', '{}')) },
];

const SALESFORCE_ROUTES: readonly RouteCase[] = [
  { name: 'sf whoami', call: () => sfWhoamiGET() },
  { name: 'sf projects', call: () => sfProjectsGET() },
  { name: 'sf support channel', call: () => sfSupportChannelGET() },
  { name: 'sf describe support channel', call: () => sfDescribeGET() },
];

/** The route's status, or 'threw' when it got past any gate and failed while doing its work. */
async function outcome(route: RouteCase): Promise<number | 'threw'> {
  try {
    return (await route.call()).status;
  } catch {
    return 'threw';
  }
}

async function main(): Promise<void> {
  tvCookie = await enableTvSessionForTest();
  await test('jira search: people fields come back as display name and account id only', async () => {
    jiraBody = {
      isLast: true,
      issues: [
        {
          key: 'NOVA-1',
          fields: {
            summary: 'A summary',
            assignee: jiraUser(1),
            reporter: jiraUser(2),
            customfield_10193: jiraUser(3),
            watchers: [jiraUser(4)],
            status: { name: 'To Do', statusCategory: { key: 'new' } },
            project: { key: 'NOVA' },
          },
        },
      ],
    };

    const res = await jiraSearchGET(get('/api/jira/search?query=nova-open'));
    const body = (await res.json()) as { issues: Array<{ key: string; fields: Record<string, unknown> }> };

    assert.equal(res.status, 200);
    const fields = body.issues[0].fields;
    assert.deepEqual(fields.assignee, { accountId: 'acct-1', displayName: 'Person 1' });
    assert.deepEqual(fields.reporter, { accountId: 'acct-2', displayName: 'Person 2' });
    assert.deepEqual(fields.customfield_10193, { accountId: 'acct-3', displayName: 'Person 3' });
    assert.deepEqual(fields.watchers, [{ accountId: 'acct-4', displayName: 'Person 4' }]);
    assert.doesNotMatch(JSON.stringify(body), /example\.invalid\/a\.png|@example\.invalid|timeZone|accountType/);
    // Everything that is not a person is left alone.
    assert.equal(body.issues[0].key, 'NOVA-1');
    assert.equal(fields.summary, 'A summary');
    assert.deepEqual(fields.status, { name: 'To Do', statusCategory: { key: 'new' } });
    assert.deepEqual(fields.project, { key: 'NOVA' });
  });

  await test('jira search: an email address is dropped even from an object without an account id', async () => {
    jiraBody = { isLast: true, issues: [{ key: 'NOVA-2', fields: { assignee: { displayName: 'P', emailAddress: 'p@example.invalid' } } }] };

    const text = await (await jiraSearchGET(get('/api/jira/search?query=nova-open'))).text();

    assert.doesNotMatch(text, /emailAddress|@example\.invalid/);
    assert.match(text, /"displayName":"P"/);
  });

  const delivery = JSON.stringify({ repository: { full_name: 'o/r' }, sender: { login: 's' }, ref: 'refs/heads/x', commits: [] });
  const events = async () => ((await (await webhookGET()).json()) as { count: number }).count;

  await test('webhook: with no signing secret set, a delivery is refused and nothing is kept or sent', async () => {
    process.env.GITHUB_WEBHOOK_CPT_GROUP = 'https://teams.route-test.invalid/hook';
    try {
      const before = await events();

      const res = await webhookPOST(post('/api/webhooks/github', delivery, { 'x-github-event': 'push' }));

      assert.equal(res.status, 503);
      assert.equal(await events(), before);
      assert.deepEqual(fetched, []);
    } finally {
      delete process.env.GITHUB_WEBHOOK_CPT_GROUP;
    }
  });

  await test('webhook: a blank signing secret counts as unset', async () => {
    process.env[WEBHOOK_SECRET] = '   ';
    try {
      const res = await webhookPOST(post('/api/webhooks/github', delivery, { 'x-github-event': 'push' }));
      assert.equal(res.status, 503);
    } finally {
      delete process.env[WEBHOOK_SECRET];
    }
  });

  await test('webhook: with the secret set, a missing or wrong signature is refused and nothing is kept or sent; a right one is accepted (control)', async () => {
    process.env[WEBHOOK_SECRET] = 'test-signing-secret';
    process.env.GITHUB_WEBHOOK_CPT_GROUP = 'https://teams.route-test.invalid/hook';
    try {
      const sign = (secret: string) => `sha256=${createHmac('sha256', secret).update(delivery, 'utf8').digest('hex')}`;
      const send = (headers: Record<string, string>) =>
        webhookPOST(post('/api/webhooks/github', delivery, { 'x-github-event': 'push', ...headers }));
      const before = await events();

      assert.equal((await send({ 'x-hub-signature-256': sign('another-secret') })).status, 401);
      assert.equal((await send({})).status, 401);
      assert.equal(await events(), before);
      assert.deepEqual(fetched, []);

      assert.equal((await send({ 'x-hub-signature-256': sign('test-signing-secret') })).status, 200);
      assert.equal(await events(), before + 1);
      assert.equal(fetched.length, 1);
    } finally {
      delete process.env[WEBHOOK_SECRET];
      delete process.env.GITHUB_WEBHOOK_CPT_GROUP;
    }
  });

  await test('every response asks search engines not to index it', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const everywhere = rules.find((r) => r.source === '/:path*');
    assert.ok(everywhere, 'no header rule for every path');
    assert.deepEqual(
      everywhere.headers.find((h) => h.key.toLowerCase() === 'x-robots-tag'),
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }
    );
  });

  for (const [flag, routes] of [
    [HEALTH_FLAG, HEALTH_ROUTES],
    [SALESFORCE_FLAG, SALESFORCE_ROUTES],
  ] as const) {
    for (const route of routes) {
      await test(`${route.name}: 404 and no work unless ${flag} is exactly "true"`, async () => {
        for (const value of [undefined, '', 'false', '1', 'TRUE', 'yes']) {
          if (value === undefined) delete process.env[flag];
          else process.env[flag] = value;
          assert.equal(await outcome(route), 404, `flag ${String(value)}`);
        }
        delete process.env[flag];
        assert.deepEqual(fetched, []);
      });

      await test(`${route.name}: switched on, it is reached again (control)`, async () => {
        process.env[flag] = 'true';
        const result = await outcome(route);
        delete process.env[flag];
        assert.notEqual(result, 404);
      });
    }
  }

  console.log(`\n${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
