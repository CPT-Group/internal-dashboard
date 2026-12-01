/**
 * Tests for two limits on the Jira routes: what a caller is told when Jira fails, and which projects
 * `/api/jira/transitions` will answer for. No network: global fetch is stubbed and refuses any host other than
 * the dummy Jira host. No real credentials or data are used.
 *
 * Run: npm run test:jira-route-limits
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import {
  JIRA_OPERATIONAL_JQL_CLOSED_TODAY,
  JIRA_OPERATIONAL_JQL_LANDED_LAST_14,
  JIRA_OPERATIONAL_JQL_OPEN,
  NOVA_CORE_DEVS,
} from '../src/constants';
import { GET as searchGET } from '../src/app/api/jira/search/route';
import { GET as transitionsGET } from '../src/app/api/jira/transitions/route';
import { GET as worklogsGET } from '../src/app/api/jira/worklogs-today/route';
import { resetTransitionCachesForTest } from '../src/services/jira/transitionAccess';

const DUMMY_JIRA_HOST = 'jira.route-test.invalid';
const GENERIC = 'Jira request failed.';
/** Text only Jira would know, with an address and a token-shaped string that must not reach the log either. */
const UPSTREAM_DETAIL =
  "The value 'someone@example.invalid' does not exist; internal-field-9 rejected ATATT3xFfGF0abcdefghij0123456789ABCDEFGHIJ with route-test-dummy-token";

process.env.JIRA_BASE_URL = `https://${DUMMY_JIRA_HOST}`;
process.env.KYLE_EMAIL = 'route-test@example.invalid';
process.env.KYLE_JIRA_TOKEN = 'route-test-dummy-token';

const asked: string[] = [];
let jiraFails = false;
// The tickets on the boards right now: the server asks the boards' own searches and answers `transitions` only for these (Kyle, 12/1/2026).
const BOARD_KEYS = ['CM-1', 'CM-7', 'OPRD-1', 'OPRD-3', 'OPRD-7'];
const BOARD_JQLS = new Set([JIRA_OPERATIONAL_JQL_OPEN, JIRA_OPERATIONAL_JQL_LANDED_LAST_14, JIRA_OPERATIONAL_JQL_CLOSED_TODAY]);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  assert.equal(url.host, DUMMY_JIRA_HOST);
  asked.push(url.pathname);
  if (jiraFails) return Response.json({ errorMessages: [UPSTREAM_DETAIL] }, { status: 400 });
  if (url.pathname.endsWith('/changelog')) {
    return Response.json({
      values: [{ created: '2026-01-02T03:04:05.000-0800', items: [{ field: 'status', fromString: 'New', toString: 'To Do' }] }],
    });
  }
  if (url.pathname.endsWith('/search/jql') && typeof init?.body === 'string' && BOARD_JQLS.has(JSON.parse(init.body).jql as string)) {
    return Response.json({ issues: BOARD_KEYS.map((key) => ({ key, fields: { project: { key: key.split('-')[0] } } })), isLast: true });
  }
  return Response.json({ issues: [], isLast: true });
}) as typeof fetch;

const logged: string[] = [];
const realError = console.error;
console.error = (...args: unknown[]) => {
  logged.push(args.map(String).join(' '));
};

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  asked.length = 0;
  logged.length = 0;
  jiraFails = false;
  resetTransitionCachesForTest();
  try {
    await fn();
    passed += 1;
    console.log(`ok ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`NOT OK ${name}\n   ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
  }
}

const get = (path: string) => new NextRequest(`http://localhost${path}`);
const transitions = async (keys: string) => {
  const res = await transitionsGET(get(`/api/jira/transitions?keys=${encodeURIComponent(keys)}`));
  return { status: res.status, body: (await res.json()) as { success: boolean; transitions?: Record<string, string> } };
};
/** The tickets Jira was asked a changelog for (the board searches are not counted: they are the server's own). */
const changelogPaths = () => asked.filter((path) => path.endsWith('/changelog'));
const askedKeys = () => changelogPaths().map((path) => path.split('/').at(-2)).sort();

/** Every project a JQL string names, from `project = X` and `project IN (X, Y)`. */
function projectsNamed(jql: string): string[] {
  const names = [...jql.matchAll(/\bproject\s*=\s*([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]);
  for (const list of jql.matchAll(/\bproject\s+IN\s*\(([^)]*)\)/gi)) {
    names.push(...list[1].split(',').map((n) => n.trim()));
  }
  return names;
}

async function main(): Promise<void> {
  const failing: ReadonlyArray<readonly [string, () => Promise<Response>, 'message' | 'error']> = [
    ['search', () => searchGET(get('/api/jira/search?query=nova-open')), 'message'],
    ['worklogs-today', () => worklogsGET(get(`/api/jira/worklogs-today?accountIds=${NOVA_CORE_DEVS[0].accountId}`)), 'error'],
    // The dates lookup swallows per-ticket failures, so an unreadable request is what reaches its handler.
    ['transitions', () => transitionsGET({ url: 'not a url' } as unknown as NextRequest), 'message'],
  ];

  for (const [name, call, field] of failing) {
    await test(`${name}: a failure tells the caller only "${GENERIC}"`, async () => {
      jiraFails = true;
      const res = await call();
      const text = await res.text();

      assert.equal(res.status, 500);
      assert.equal((JSON.parse(text) as Record<string, string>)[field], GENERIC);
      assert.doesNotMatch(text, /internal-field-9|does not exist|Invalid URL|@example|ATATT/);
    });

    await test(`${name}: the cause is logged on the server, with no address or token in it`, async () => {
      jiraFails = true;
      await call();

      const line = logged.join('\n');
      assert.match(line, new RegExp(`jira/${name}`));
      assert.match(line, name === 'transitions' ? /Invalid URL/i : /internal-field-9/);
      assert.doesNotMatch(line, /someone@example\.invalid|route-test@example\.invalid|ATATT|route-test-dummy-token/);
    });
  }

  for (const prefix of ['CM', 'OPRD']) {
    await test(`transitions: a ${prefix} key still returns its date (positive control)`, async () => {
      const { status, body } = await transitions(`${prefix}-7`);
      assert.equal(status, 200);
      assert.deepEqual(body.transitions, { [`${prefix}-7`]: '2026-01-02T03:04:05.000-0800' });
    });
  }

  await test('transitions: a key from any other project gets an empty answer, and no changelog is ever asked for it', async () => {
    for (const key of ['MAIL-1', 'NOVA-1', 'HR-12', 'CMX-1', 'OPRDX-1', 'XCM-1']) {
      const { status, body } = await transitions(key);
      assert.equal(status, 200, key);
      assert.deepEqual(body.transitions, {}, key);
    }
    assert.deepEqual(changelogPaths(), []);
  });

  await test("transitions: in a mixed batch only the boards' keys are looked up", async () => {
    const { body } = await transitions('CM-1,MAIL-2,OPRD-3,HR-4');
    assert.deepEqual(Object.keys(body.transitions ?? {}).sort(), ['CM-1', 'OPRD-3']);
    assert.deepEqual(askedKeys(), ['CM-1', 'OPRD-3']);
  });

  await test('transitions: a malformed key is still refused', async () => {
    assert.equal((await transitions('CM-1,../x')).status, 400);
    assert.deepEqual(asked, [], 'refused before any Jira call, the board searches included');
  });

  // The boards ask for dates with keys from these three searches, leaving NOVA out (operationalJiraStore).
  // If a search gains a project, this fails until the route's list includes it.
  await test('every non-NOVA project in the searches that feed the boards is answered for', async () => {
    const fromBoards = new Set(
      [JIRA_OPERATIONAL_JQL_OPEN, JIRA_OPERATIONAL_JQL_LANDED_LAST_14, JIRA_OPERATIONAL_JQL_CLOSED_TODAY].flatMap(projectsNamed)
    );
    assert.deepEqual([...fromBoards].sort(), ['CM', 'NOVA', 'OPRD']);
    fromBoards.delete('NOVA');
    const keys = [...fromBoards].map((p) => `${p}-1`);
    const { body } = await transitions(keys.join(','));
    assert.deepEqual(Object.keys(body.transitions ?? {}).sort(), keys.sort());
  });

  console.error = realError;
  console.log(`\n${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  realError(error);
  process.exit(1);
});
