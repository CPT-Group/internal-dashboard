/**
 * Tests for the limits on `POST /api/jira/website-health-ticket`: what a caller is told when Jira fails, and how
 * much of a request body can reach the ticket. No network: global fetch is stubbed and refuses any host other than
 * the dummy Jira host. No real credentials or data are used.
 *
 * Run: npm run test:website-health-ticket-limits
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import { POST } from '../src/app/api/jira/website-health-ticket/route';

const DUMMY_JIRA_HOST = 'jira.route-test.invalid';
const SECRET = 'route-test-ticket-secret';
const GENERIC = 'Jira request failed.';
const UPSTREAM_DETAIL =
  "The value 'someone@example.invalid' does not exist; internal-field-9 rejected ATATT3xFfGF0abcdefghij0123456789ABCDEFGHIJ with route-test-dummy-token";
/** Longest piece of caller text that may reach the ticket, and the most rows a body may carry. */
const TEXT_LIMIT = 500;
const ROW_LIMIT = 200;

process.env.JIRA_BASE_URL = `https://${DUMMY_JIRA_HOST}`;
process.env.KYLE_EMAIL = 'route-test@example.invalid';
process.env.KYLE_JIRA_TOKEN = 'route-test-dummy-token';
process.env.WEBSITE_HEALTH_TICKET_SECRET = SECRET;

const sent: string[] = [];
let jiraFails = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  assert.equal(url.host, DUMMY_JIRA_HOST);
  sent.push(String(init?.body ?? ''));
  if (jiraFails) return Response.json({ errorMessages: [UPSTREAM_DETAIL] }, { status: 400 });
  return Response.json({ id: '1', key: 'NOVA-1', self: 'x' });
}) as typeof fetch;

const logged: string[] = [];
console.error = (...args: unknown[]) => {
  logged.push(args.map(String).join(' '));
};

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  sent.length = 0;
  logged.length = 0;
  jiraFails = false;
  try {
    await fn();
    passed += 1;
    console.log(`ok ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`NOT OK ${name}\n   ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
  }
}

const site = {
  siteKey: 'site-a',
  websiteDbName: 'WebDb',
  cleanClaimsDbName: 'CleanDb',
  deadlineDate: null,
  status: 'error',
  webDbStatus: 'ok',
  webDbIssueCount: 0,
  webDbMissingDateReceivedCount: 0,
  webDbMissingConfirmationCount: 0,
  webDbNotSubmittedCount: 0,
  submittedOnlineCount: 3,
  submittedOnlineTodayCount: 1,
  matchedInCleanClaimsCount: 2,
  missingCount: 1,
};
const goodBody = () => ({
  site: { ...site },
  sinceDays: 7,
  runAt: '2026-11-30T19:00:00.000Z',
  missingItems: [{ submissionId: 1, dateReceived: '2026-11-30T18:00:00.000Z', email: 'a@example.invalid' as string | null }],
  webDbIssueItems: [] as unknown[],
});
const post = (body: unknown, headers: Record<string, string> = { 'x-website-health-ticket-secret': SECRET }) =>
  POST(
    new NextRequest('http://localhost/api/jira/website-health-ticket', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  );

async function main(): Promise<void> {
  await test('a good body creates the ticket (control)', async () => {
    const res = await post(goodBody());
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { issueKey: string }).issueKey, 'NOVA-1');
    assert.equal(sent.length, 1);
  });

  await test(`a Jira failure tells the caller only "${GENERIC}"`, async () => {
    jiraFails = true;
    const res = await post(goodBody());
    const text = await res.text();
    assert.equal(res.status, 500);
    assert.equal((JSON.parse(text) as { message: string }).message, GENERIC);
    assert.doesNotMatch(text, /internal-field-9|does not exist|@example|ATATT/);
  });

  await test('the cause is logged on the server, with no address or token in it', async () => {
    jiraFails = true;
    await post(goodBody());
    const line = logged.join('\n');
    assert.match(line, /jira\/website-health-ticket/);
    assert.match(line, /internal-field-9/);
    assert.doesNotMatch(line, /@example|ATATT|route-test-dummy-token/);
  });

  await test('a site whose text fields are not text is refused with 400, and Jira is not called', async () => {
    for (const field of ['siteKey', 'status', 'webDbStatus', 'websiteDbName', 'cleanClaimsDbName']) {
      const body = goodBody();
      (body.site as Record<string, unknown>)[field] = { not: 'text' };
      const res = await post(body);
      assert.equal(res.status, 400, field);
      assert.doesNotMatch(await res.text(), /toUpperCase|TypeError/, field);
    }
    assert.deepEqual(sent, []);
  });

  await test(`more than ${ROW_LIMIT} rows in either list is refused with 400, and Jira is not called`, async () => {
    const tooMany = Array.from({ length: ROW_LIMIT + 1 }, (_, i) => ({
      submissionId: i,
      dateReceived: '2026-11-30T18:00:00.000Z',
      email: null,
      confirmationNo: null,
      reasons: [],
    }));
    assert.equal((await post({ ...goodBody(), missingItems: tooMany })).status, 400);
    assert.equal((await post({ ...goodBody(), webDbIssueItems: tooMany })).status, 400);
    assert.deepEqual(sent, []);
  });

  await test(`caller text is cut to ${TEXT_LIMIT} characters before it reaches the ticket`, async () => {
    const long = 'Q'.repeat(50_000);
    const body = goodBody();
    body.site = { ...site, siteKey: 'k'.repeat(50_000), websiteDbName: long, cleanClaimsDbName: long, errorMessage: long } as typeof site;
    body.missingItems = [{ submissionId: 1, dateReceived: long, email: long }];
    body.webDbIssueItems = [{ submissionId: 2, dateReceived: null, email: null, confirmationNo: null, reasons: [long] }];
    const res = await post(body);
    assert.equal(res.status, 200);
    const longestRun = Math.max(...(sent[0].match(/([A-Za-z0-9])\1*/g) ?? ['']).map((run) => run.length));
    assert.ok(longestRun <= TEXT_LIMIT, `a run of ${longestRun} characters reached Jira`);
    assert.ok(sent[0].length < 20_000, `body of ${sent[0].length} characters reached Jira`);
  });

  await test('a count or a submission id that is not a number is refused with 400, and Jira is not called', async () => {
    const long = '9'.repeat(100_000);
    for (const field of ['webDbIssueCount', 'missingCount', 'submittedOnlineCount', 'matchedInCleanClaimsCount']) {
      const body = goodBody();
      (body.site as Record<string, unknown>)[field] = long;
      assert.equal((await post(body)).status, 400, field);
    }
    const missing = goodBody();
    missing.missingItems = [{ submissionId: long as unknown as number, dateReceived: 'd', email: null }];
    assert.equal((await post(missing)).status, 400, 'missingItems.submissionId');
    const webDb = goodBody();
    webDb.webDbIssueItems = [{ submissionId: long, dateReceived: null, email: null, confirmationNo: null, reasons: [] }];
    assert.equal((await post(webDb)).status, 400, 'webDbIssueItems.submissionId');
    assert.deepEqual(sent, []);
  });

  await test('a row that is not an object is refused with 400, not thrown on', async () => {
    for (const rows of [[null], ['text'], [7], [[1]]]) {
      assert.equal((await post({ ...goodBody(), missingItems: rows })).status, 400);
      assert.equal((await post({ ...goodBody(), webDbIssueItems: rows })).status, 400);
    }
    assert.deepEqual(sent, []);
  });

  await test('cutting text never leaves half of an emoji in the ticket', async () => {
    const body = goodBody();
    body.site = { ...site, errorMessage: `${'a'.repeat(TEXT_LIMIT - 2)}😀${'b'.repeat(10)}`, siteKey: `${'k'.repeat(250)}😀${'k'.repeat(10)}` } as typeof site;
    assert.equal((await post(body)).status, 200);
    assert.doesNotMatch(sent[0], /\\ud[89ab][0-9a-f]{2}/i);
    assert.doesNotMatch(sent[0], /\\ud[c-f][0-9a-f]{2}/i);
  });

  await test('one row cannot carry an unbounded list of reasons into the ticket', async () => {
    const body = goodBody();
    body.webDbIssueItems = [
      { submissionId: 2, dateReceived: null, email: null, confirmationNo: null, reasons: Array.from({ length: 1000 }, (_, i) => `reason ${i} ${'x'.repeat(100)}`) },
    ];
    assert.equal((await post(body)).status, 200);
    assert.ok(sent[0].length < 20_000, `body of ${sent[0].length} characters reached Jira`);
  });

  await test('a request without the secret is still refused (control)', async () => {
    assert.equal((await post(goodBody(), {})).status, 401);
    assert.deepEqual(sent, []);
  });

  console.log(`\n${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exit(1);
}

void main();
