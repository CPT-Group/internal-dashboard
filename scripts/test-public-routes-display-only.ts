/**
 * The routes anyone can call return only what the TV screens display, and nothing a caller can widen (Kyle, 12/1/2026:
 * on-screen data may stay public; the abuse paths and the extra fields may not).
 *
 *  1. /api/jira/search sends exactly the fields the screens use: no Jira REST links, icons, avatars, `expand`, admin metadata text,
 *     and nothing Jira might send that was never asked for (description, comments, attachments, rendered fields, changelog).
 *  2. /api/github/deploy-status sends no credential kind and no GitHub API diagnostics (the screen's "Deployments API 403" text
 *     is now decided on the server).
 *  3. A public GET never posts to Teams (or anywhere else). The Teams impediment alert was removed (Kyle, 12/1/2026: it was never configured in
 *     production). The red flag on the TV screens is display data and is unchanged.
 *  4. /api/jira/transitions answers only for tickets that are on the boards right now (the server asks the boards' own queries), takes
 *     few keys per request, and remembers its answers, so it cannot be used to multiply Jira calls on the server's token.
 *
 * No network: global fetch is stubbed and records every call. No real credentials are used.
 *
 * Run: npm run test:public-routes-display-only
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import { JIRA_FLAGGED_IMPEDIMENT_VALUE, JIRA_IMPEDIMENT_LINK_CARRIERS_JQL } from '../src/constants';
import { resolveJiraNamedSearch } from '../src/services/jira/namedQueries';
import { TRANSITIONS_MAX_KEYS_PER_REQUEST, getBoardTransitionDates, resetTransitionCachesForTest } from '../src/services/jira/transitionAccess';
import { GET as jiraSearchGET } from '../src/app/api/jira/search/route';
import { GET as jiraTransitionsGET } from '../src/app/api/jira/transitions/route';

const JIRA_HOST = 'jira.route-test.invalid';
const TEAMS_HOST = 'teams.route-test.invalid';

process.env.JIRA_BASE_URL = `https://${JIRA_HOST}`;
process.env.KYLE_EMAIL = 'route-test@example.invalid';
process.env.KYLE_JIRA_TOKEN = 'route-test-dummy-token';
process.env.JIRA_IMPEDIMENTS_TEAMS_WEBHOOK_URL = `https://${TEAMS_HOST}/hook`;

// ── A Jira that returns MORE than was asked for, and a Teams that records every post ─────────────────────────────────────────────

const USER = {
  accountId: 'acct-1',
  displayName: 'Dev One',
  emailAddress: 'dev.one@example.invalid',
  avatarUrls: { '48x48': 'https://avatar.invalid/a.png' },
  timeZone: 'America/Los_Angeles',
  active: true,
  self: `https://${JIRA_HOST}/rest/api/3/user?accountId=acct-1`,
};

function richIssue(key: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    expand: 'operations,versionedRepresentations,editmeta,changelog,renderedFields',
    id: '10001',
    self: `https://${JIRA_HOST}/rest/api/3/issue/10001`,
    key,
    fields: {
      summary: `Summary of ${key}`,
      description: { type: 'doc', content: [{ type: 'text', text: 'SECRET-DESCRIPTION' }] },
      comment: { comments: [{ body: 'SECRET-COMMENT', author: USER }], total: 1 },
      attachment: [{ filename: 'SECRET-ATTACHMENT.png', content: `https://${JIRA_HOST}/secure/attachment/1/x.png` }],
      worklog: { worklogs: [{ comment: 'SECRET-WORKLOG', timeSpentSeconds: 60 }] },
      labels: ['SECRET-LABEL'],
      customfield_99999: 'SECRET-UNKNOWN-FIELD',
      status: {
        self: `https://${JIRA_HOST}/rest/api/3/status/3`,
        description: 'Admin text of the status',
        iconUrl: `https://${JIRA_HOST}/images/icons/statuses/inprogress.png`,
        name: 'In Progress',
        id: '3',
        statusCategory: { self: `https://${JIRA_HOST}/rest/api/3/statuscategory/4`, id: 4, key: 'indeterminate', colorName: 'yellow', name: 'In Progress' },
      },
      project: {
        self: `https://${JIRA_HOST}/rest/api/3/project/10`,
        id: '10',
        key: 'NOVA',
        name: 'NOVA',
        projectTypeKey: 'software',
        simplified: false,
        avatarUrls: { '48x48': 'https://avatar.invalid/p.png' },
        projectCategory: { self: 'https://x.invalid/c', id: '1', name: 'Cat', description: 'Admin text of the category' },
      },
      issuetype: {
        self: `https://${JIRA_HOST}/rest/api/3/issuetype/7`,
        id: '7',
        description: 'Admin text of the type',
        iconUrl: `https://${JIRA_HOST}/images/icons/issuetypes/task.png`,
        name: 'Task',
        subtask: false,
        avatarId: 10318,
        hierarchyLevel: 0,
      },
      priority: { self: `https://${JIRA_HOST}/rest/api/3/priority/3`, iconUrl: `https://${JIRA_HOST}/images/icons/priorities/medium.svg`, name: 'Medium', id: '3' },
      assignee: USER,
      reporter: USER,
      customfield_10193: USER,
      components: [{ self: `https://${JIRA_HOST}/rest/api/3/component/5`, id: '5', name: 'Backend', description: 'Admin text of the component' }],
      created: '2026-12-01T08:00:00.000-0800',
      updated: '2026-12-01T09:00:00.000-0800',
      duedate: '2026-12-05',
      resolutiondate: null,
      customfield_10021: [{ self: `https://${JIRA_HOST}/rest/api/3/customFieldOption/1`, value: 'Impediment', id: '10019' }],
      customfield_10754: { self: `https://${JIRA_HOST}/rest/api/3/customFieldOption/2`, value: 'Data Manager', id: '10042' },
      ...over,
    },
    renderedFields: { description: '<p>SECRET-RENDERED</p>' },
    changelog: { histories: [{ author: USER, items: [{ field: 'status', fromString: 'New', toString: 'To Do' }] }] },
  };
}

interface Recorded {
  host: string;
  path: string;
  method: string;
  body: string | null;
}
const calls: Recorded[] = [];
let boardFails = false;
const jiraCalls = (): Recorded[] => calls.filter((c) => c.host === JIRA_HOST);
const teamsCalls = (): Recorded[] => calls.filter((c) => c.host === TEAMS_HOST);
const changelogCalls = (): Recorded[] => jiraCalls().filter((c) => c.path.includes('/changelog'));
const searchJqls = (): string[] => jiraCalls().filter((c) => c.path.endsWith('/search/jql')).map((c) => JSON.parse(c.body ?? '{}').jql as string);

const BOARD = {
  open: ['CM-1', 'CM-2', 'NOVA-9'],
  landed: ['OPRD-3', 'CM-2'],
  closed: ['CM-4'],
};
const jqlOf = (name: string): string => {
  const resolved = resolveJiraNamedSearch(new URLSearchParams({ query: name }));
  assert.ok(resolved.ok, `named query ${name} resolves`);
  return resolved.jql;
};
const JQL_BY_BOARD = new Map<string, string[]>([
  [jqlOf('operational-open'), BOARD.open],
  [jqlOf('operational-landed-last-14'), BOARD.landed],
  [jqlOf('operational-closed-today'), BOARD.closed],
]);
// NOVA-9 is on the board and Jira has a date for it, so a route that answered for NOVA keys would show it (the control for the NOVA test).
const CHANGELOG_KEYS = new Set(['CM-1', 'CM-2', 'OPRD-3', 'CM-4', 'CM-777', 'NOVA-9']);

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const body = typeof init?.body === 'string' ? init.body : null;
  calls.push({ host: url.host, path: url.pathname, method: init?.method ?? 'GET', body });
  if (url.host === TEAMS_HOST) return new Response('1', { status: 200 });
  if (url.host !== JIRA_HOST) throw new Error(`Unexpected network call in test: ${url.host}`);
  if (url.pathname.endsWith('/search/jql')) {
    const jql = JSON.parse(body ?? '{}').jql as string;
    const board = JQL_BY_BOARD.get(jql);
    if (board && boardFails) return Response.json({ errorMessages: ['Jira is having a bad moment'] }, { status: 500 });
    if (board) return Response.json({ issues: board.map((key) => richIssue(key, { project: { id: '10', key: key.split('-')[0], name: key.split('-')[0] } })), isLast: true });
    if (jql === JIRA_IMPEDIMENT_LINK_CARRIERS_JQL) {
      return Response.json({ issues: [richIssue('NOVA-50', { customfield_10021: [{ value: JIRA_FLAGGED_IMPEDIMENT_VALUE, id: '1' }] })], isLast: true });
    }
    return Response.json({ issues: [richIssue('NOVA-1')], isLast: true });
  }
  const changelog = /\/issue\/([A-Z]+-\d+)\/changelog/.exec(url.pathname);
  if (changelog) {
    if (!CHANGELOG_KEYS.has(changelog[1])) return Response.json({ values: [] });
    return Response.json({ values: [{ created: '2026-11-20T10:00:00.000-0800', items: [{ field: 'status', fromString: 'New', toString: 'To Do' }] }] });
  }
  return Response.json({});
}) as typeof fetch;

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  calls.length = 0;
  boardFails = false;
  resetTransitionCachesForTest();
  await fn();
  passed += 1;
  console.log(`ok ${name}`);
}

const req = (p: string): NextRequest => new NextRequest(`http://localhost${p}`);
const FORBIDDEN_KEY = /^(self|expand|iconUrl|avatarUrls|avatarId|description|comment|attachment|renderedFields|changelog|worklog|emailAddress|timeZone|active|projectCategory|projectTypeKey|simplified|hierarchyLevel|subtask|colorName|labels|customfield_99999)$/;
function collectKeys(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => collectKeys(v, into));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      collectKeys(v, into);
    }
  }
  return into;
}

async function main(): Promise<void> {
  // ── 1. search: exactly the display fields ───────────────────────────────────────────────────────────────────────────────────

  await test('search: an issue comes back as exactly the fields the screens use (everything else Jira sent is dropped)', async () => {
    const res = await jiraSearchGET(req('/api/jira/search?query=nova-open'));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { issues: unknown[] };
    assert.deepStrictEqual(body.issues[0], {
      id: '10001',
      key: 'NOVA-1',
      fields: {
        summary: 'Summary of NOVA-1',
        status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
        project: { id: '10', key: 'NOVA', name: 'NOVA' },
        issuetype: { id: '7', name: 'Task' },
        priority: { id: '3', name: 'Medium' },
        assignee: { accountId: 'acct-1', displayName: 'Dev One' },
        reporter: { accountId: 'acct-1', displayName: 'Dev One' },
        customfield_10193: { accountId: 'acct-1', displayName: 'Dev One' },
        components: [{ id: '5', name: 'Backend' }],
        created: '2026-12-01T08:00:00.000-0800',
        updated: '2026-12-01T09:00:00.000-0800',
        duedate: '2026-12-05',
        resolutiondate: null,
        customfield_10021: [{ id: '10019', value: 'Impediment' }],
        customfield_10754: { id: '10042', value: 'Data Manager' },
      },
    });
  });

  await test('search: no Jira REST link, icon, avatar, admin text, comment, description, attachment, rendered field, changelog, worklog, email or unknown field anywhere', async () => {
    const res = await jiraSearchGET(req('/api/jira/search?query=nova-open'));
    const body = await res.json();
    const bad = [...collectKeys(body)].filter((k) => FORBIDDEN_KEY.test(k));
    assert.deepStrictEqual(bad, []);
    const text = JSON.stringify(body);
    for (const word of ['SECRET-', JIRA_HOST, 'avatar.invalid', 'dev.one@example.invalid', 'Admin text']) {
      assert.ok(!text.includes(word), `still contains ${word}`);
    }
    assert.deepStrictEqual(Object.keys(body as object).sort(), ['issues', 'success', 'total']);
  });

  await test('search: a null person stays null and a missing optional field stays missing (the shape does not invent values)', async () => {
    // an issue whose assignee is null and that has no priority
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname.endsWith('/search/jql')) {
        const issue = richIssue('NOVA-2', { assignee: null, priority: undefined, customfield_10193: null });
        return Response.json({ issues: [issue], isLast: true });
      }
      return original(input, init);
    }) as typeof fetch;
    try {
      const res = await jiraSearchGET(req('/api/jira/search?query=nova-open'));
      const issue = ((await res.json()) as { issues: Array<{ fields: Record<string, unknown> }> }).issues[0];
      assert.equal(issue.fields.assignee, null);
      assert.equal(issue.fields.customfield_10193, null);
      assert.ok(!('priority' in issue.fields));
    } finally {
      globalThis.fetch = original;
    }
  });

  // ── 3. a public GET never posts to Teams ────────────────────────────────────────────────────────────────────────────────────
  // The environment still points at a Teams webhook, so any code that posted would reach it and be recorded.

  await test('search: a flagged impediment in the results posts NOTHING anywhere (a public GET has no side effect; the Teams alert was removed)', async () => {
    const res = await jiraSearchGET(req('/api/jira/search?query=impediment-link-carriers'));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { issues: Array<{ key: string }> };
    assert.equal(body.issues[0].key, 'NOVA-50', 'the flagged issue was in the results (the control)');
    assert.equal(teamsCalls().length, 0);
  });

  // ── 4. transitions: only board tickets, few keys, remembered answers ───────────────────────────────────────────────────────

  await test('transitions: a ticket that is on a board gets its date, and the answer is only dates', async () => {
    const res = await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1,OPRD-3,CM-4'));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; transitions: Record<string, string> };
    assert.deepStrictEqual(Object.keys(body.transitions).sort(), ['CM-1', 'CM-4', 'OPRD-3']);
    assert.deepStrictEqual(Object.keys(body).sort(), ['success', 'transitions']);
  });

  await test('transitions: a ticket that is NOT on a board is left out and costs no Jira call (even one Jira has a date for)', async () => {
    const res = await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-777,CM-1,OPRD-9999'));
    const body = (await res.json()) as { transitions: Record<string, string> };
    assert.deepStrictEqual(Object.keys(body.transitions), ['CM-1']);
    const asked = changelogCalls().map((c) => /issue\/([A-Z]+-\d+)\//.exec(c.path)?.[1]);
    assert.deepStrictEqual(asked, ['CM-1']);
  });

  await test('transitions: the board set is what the boards’ own queries return now (the server asks them, the caller cannot widen it)', async () => {
    await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1'));
    const jqls = new Set(searchJqls());
    for (const jql of JQL_BY_BOARD.keys()) assert.ok(jqls.has(jql), 'a board query was run');
    assert.ok(![...jqls].some((j) => j === JIRA_IMPEDIMENT_LINK_CARRIERS_JQL));
    const nonNova = jiraCalls().filter((c) => c.path.endsWith('/search/jql')).map((c) => JSON.parse(c.body ?? '{}') as { fields: string[]; maxResults: number });
    for (const q of nonNova) assert.ok(q.fields.length <= 3, 'it only asks for the key and project');
  });

  await test('transitions: a NOVA key is never answered (the boards ask for non-NOVA tickets only)', async () => {
    const res = await jiraTransitionsGET(req('/api/jira/transitions?keys=NOVA-9,CM-1'));
    const body = (await res.json()) as { transitions: Record<string, string> };
    assert.deepStrictEqual(Object.keys(body.transitions), ['CM-1']);
  });

  await test('transitions: more than the cap in one request is refused (400) before any Jira call', async () => {
    const keys = Array.from({ length: TRANSITIONS_MAX_KEYS_PER_REQUEST + 1 }, (_, i) => `CM-${i + 1}`).join(',');
    const res = await jiraTransitionsGET(req(`/api/jira/transitions?keys=${keys}`));
    assert.equal(res.status, 400);
    assert.equal(jiraCalls().length, 0);
    assert.ok(TRANSITIONS_MAX_KEYS_PER_REQUEST <= 50, 'the cap is low');
  });

  await test('transitions: asking again does not multiply Jira calls (answers and the board set are remembered)', async () => {
    await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1,CM-2,OPRD-3,CM-4'));
    const first = jiraCalls().length;
    for (let i = 0; i < 20; i += 1) await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1,CM-2,OPRD-3,CM-4'));
    assert.equal(jiraCalls().length, first, 'twenty more callers cost nothing');
    // and a flood of off-board keys costs nothing either
    for (let i = 0; i < 20; i += 1) await jiraTransitionsGET(req(`/api/jira/transitions?keys=CM-${5000 + i}`));
    assert.equal(jiraCalls().length, first);
  });

  await test('transitions: when the board lookup fails, a flood of callers costs one failed lookup, not one each (a short failure memory)', async () => {
    boardFails = true;
    const first = await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1'));
    assert.equal(first.status, 500);
    const afterFirst = jiraCalls().length;
    assert.ok(afterFirst <= 3, 'the three board queries, once');
    for (let i = 0; i < 20; i += 1) assert.equal((await jiraTransitionsGET(req('/api/jira/transitions?keys=CM-1'))).status, 500);
    assert.equal(jiraCalls().length, afterFirst, 'twenty more callers cost no Jira call while the failure is remembered');
    assert.equal(changelogCalls().length, 0);
  });

  await test('transitions: the failure memory is short: after it lapses the board lookup is tried again and recovers', async () => {
    boardFails = true;
    const t0 = Date.now();
    await assert.rejects(getBoardTransitionDates(['CM-1'], t0));
    await assert.rejects(getBoardTransitionDates(['CM-1'], t0 + 5_000), 'still remembered 5 s later');
    boardFails = false;
    const recovered = await getBoardTransitionDates(['CM-1'], t0 + 11_000);
    assert.deepStrictEqual([...recovered.keys()], ['CM-1']);
  });

  await test('transitions: malformed keys are still refused (400), as before', async () => {
    for (const keys of ['../myself', 'cm-1', 'CM-0', 'CM-1/changelog']) {
      assert.equal((await jiraTransitionsGET(req(`/api/jira/transitions?keys=${encodeURIComponent(keys)}`))).status, 400, keys);
    }
    assert.equal(jiraCalls().length, 0);
  });

  console.log(`\n${passed} tests passed`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
