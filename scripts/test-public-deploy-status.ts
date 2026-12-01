/**
 * The deploy status feed is readable by anyone who can open the dashboard, so what leaves the server carries
 * no run title, GitHub username or branch name: only NOVA ticket keys and lane state.
 *
 * The screen can work a lane out from a run's branch and title. So the server has to work every such lane out
 * BEFORE removing them, or the TV would report the wrong state. These tests hold both halves. No network and
 * no real data: global fetch is stubbed.
 *
 * Run: npm run test:public-deploy-status
 */

import assert from 'node:assert/strict';

import type {
  GitHubDeployRunSummary,
  GitHubDeployWorkflowStatus,
} from '../src/types/github/GitHubDeployStatus';
import { deriveEnvironmentSnapshots } from '../src/utils/deriveDeployEnvironmentSnapshots';
import { deployTickerText, toPublicDeployRow } from '../src/utils/publicDeployStatus';
import { GET as deployStatusGET } from '../src/app/api/github/deploy-status/route';

const SECRET_WORDS = ['quietfix', 'octo-person', 'feature/hidden-branch'] as const;

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`ok ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`NOT OK ${name}\n   ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
  }
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

let nextId = 1;
function run(over: Partial<GitHubDeployRunSummary>): GitHubDeployRunSummary {
  const id = nextId++;
  return {
    id,
    runNumber: id,
    status: 'completed',
    conclusion: 'success',
    headBranch: 'development',
    headShaShort: 'abc1234',
    actorLogin: 'octo-person',
    title: 'quietfix NOVA-12 and nova-13, again NOVA-12; CM-5 (pull request #41)',
    htmlUrl: `https://github.com/o/r/actions/runs/${id}`,
    createdAt: hoursAgo(2),
    updatedAt: hoursAgo(1),
    ...over,
  };
}

function row(repo: string, over: Partial<GitHubDeployWorkflowStatus>): GitHubDeployWorkflowStatus {
  return { owner: 'o', repo, shortLabel: repo, ...over };
}

/** Lanes that only the run list can answer: by branch, by resolved environment, failed, running and aged out. */
function azfRow(): GitHubDeployWorkflowStatus {
  const runs = [
    run({ workflowId: 285805316, headBranch: 'development' }),
    run({ workflowId: 285805319, headBranch: 'test', conclusion: 'failure' }),
    run({ workflowId: 285805315, resolvedEnvironment: 'stg', status: 'in_progress', conclusion: null }),
    run({ workflowId: 285805315, resolvedEnvironment: 'prod', createdAt: hoursAgo(900), updatedAt: hoursAgo(899) }),
  ];
  return row('cpt-azure-functions-api', { recentRuns: runs, activeRun: runs[2], lastCompletedRun: runs[0] });
}

const ROWS: ReadonlyArray<readonly [string, () => GitHubDeployWorkflowStatus]> = [
  ['lanes answered only by runs', azfRow],
  [
    'server lane snapshots',
    () =>
      row('cpt-internal-tools', {
        recentRuns: [run({ workflowId: 285829490, headBranch: 'feature/hidden-branch' })],
        laneSnapshots: {
          dev: {
            lane: 'dev', state: 'ok', createdAt: hoursAgo(3), updatedAt: hoursAgo(2),
            triggerText: 'quietfix NOVA-99 (#7)', branch: 'feature/hidden-branch',
            deployVersionLabel: '#7', htmlUrl: 'https://github.com/o/r/actions/runs/9',
          },
        },
      }),
  ],
  ['a package repo with lanes it does not have', () => row('cpt-nuget-libraries', { recentRuns: [run({ workflowId: 288752702 })] })],
  [
    'a failed Deployments read',
    () => row('cpt-ef-postgres-migrations', { recentRuns: [run({ workflowId: 285810378 })], deploymentsDiag: { ok: false, status: 403, count: 0 } }),
  ],
  ['nothing at all', () => row('cpt-group-p2p-go-service', {})],
];

const onScreen = (r: GitHubDeployWorkflowStatus) =>
  deriveEnvironmentSnapshots(r).map(({ key, label, state, createdAt, updatedAt }) => ({
    key, label, state, createdAt, updatedAt,
  }));

async function main(): Promise<void> {
  for (const [name, build] of ROWS) {
    await test(`${name}: no title text, username or branch leaves the server`, () => {
      const text = JSON.stringify(toPublicDeployRow(build()));
      for (const word of SECRET_WORDS) assert.ok(!text.includes(word), `still contains ${word}`);
      assert.ok(!/"headBranch":"|"actorLogin":"|"branch":"/.test(text), 'a branch or username field is still filled');
      // Kyle, 12/1/2026: no GitHub API diagnostics leave the server either (the screen's API ERR text is decided on the server).
      assert.ok(!text.includes('deploymentsDiag'), 'the GitHub Deployments diagnostic is still sent');
    });

    await test(`${name}: every lane reads the same on screen as before`, () => {
      const source = build();
      assert.deepEqual(onScreen(toPublicDeployRow(source)), onScreen(source));
    });
  }

  await test('a failed Deployments read: the lanes it affects still say "Deployments API <status>" (API ERR), decided on the server', () => {
    const failed = ROWS.find(([name]) => name === 'a failed Deployments read')?.[1]();
    assert.ok(failed);
    const out = toPublicDeployRow(failed);
    assert.ok(!('deploymentsDiag' in out));
    const api = deriveEnvironmentSnapshots(out).filter((env) => env.state === 'api_error');
    assert.ok(api.length > 0, 'there is an API ERR lane (the control: this row really failed)');
    for (const env of api) assert.equal(env.triggerText, 'Deployments API 403');
    // and with a different status the wording follows it
    const other = toPublicDeployRow({ ...failed, deploymentsDiag: { ok: false, status: 0, count: 0 } });
    for (const env of deriveEnvironmentSnapshots(other).filter((e) => e.state === 'api_error')) assert.equal(env.triggerText, 'Deployments API error');
  });

  await test('CONTROL: just deleting the branch and title would change what the screen says', () => {
    const source = azfRow();
    const naive = {
      ...source,
      recentRuns: source.recentRuns?.map((r) => ({ ...r, headBranch: null, title: '' })),
    };
    assert.notDeepEqual(onScreen(naive), onScreen(source));
    assert.deepEqual(onScreen(source).map((l) => l.state), ['ok', 'failed', 'running', 'idle']);
  });

  await test('NOVA keys stay, upper case and once each; other ticket keys go', () => {
    const out = toPublicDeployRow(azfRow());
    assert.equal(out.lastCompletedRun?.title, 'NOVA-12, NOVA-13');
    assert.equal(out.laneSnapshots?.dev?.triggerText, 'NOVA-12, NOVA-13');
    assert.equal(out.laneSnapshots?.dev?.deployVersionLabel, '#41');
  });

  await test("the server's own deployment wording is kept; a title that merely ends like it is not", () => {
    const lane = (triggerText: string, deployVersionLabel: string | null) => ({
      lane: 'stg' as const, state: 'ok' as const, createdAt: hoursAgo(2), updatedAt: hoursAgo(1),
      triggerText, branch: null, deployVersionLabel, htmlUrl: null,
    });
    const textOf = (triggerText: string) =>
      toPublicDeployRow(row('cpt-internal-tools', { laneSnapshots: { stg: lane(triggerText, null) } })).laneSnapshots?.stg?.triggerText;

    assert.equal(textOf('Stg deployment'), 'Stg deployment');
    assert.equal(textOf('Prod deployment · run link missing'), 'Prod deployment · run link missing');
    assert.equal(textOf('quietfix deployment'), null);
    assert.equal(
      toPublicDeployRow(row('cpt-internal-tools', { laneSnapshots: { stg: lane('x', 'quietfix') } })).laneSnapshots?.stg?.deployVersionLabel,
      null
    );
  });

  await test('a lane the server already built keeps its run link', () => {
    const source = ROWS[1][1]();
    assert.ok(source.laneSnapshots?.dev?.htmlUrl);
    assert.equal(toPublicDeployRow(source).laneSnapshots?.dev?.htmlUrl, source.laneSnapshots.dev.htmlUrl);
  });

  await test('the input is not changed (the server keeps it cached)', () => {
    const source = azfRow();
    const before = JSON.stringify(source);
    toPublicDeployRow(source);
    assert.equal(JSON.stringify(source), before);
  });

  await test('the ticker never shows an empty or undefined line, and does not deny a run that exists', () => {
    const base = { triggerText: null, branch: null };
    assert.equal(deployTickerText({ ...base, triggerText: 'NOVA-12', createdAt: hoursAgo(1) }), 'NOVA-12');
    assert.equal(deployTickerText({ ...base, createdAt: hoursAgo(1) }), 'No ticket key');
    assert.equal(deployTickerText({ ...base, createdAt: null }), 'No recent run');
    const out = toPublicDeployRow(row('cpt-azure-functions-api', { recentRuns: [run({ workflowId: 285805316, title: 'quietfix only' })] }));
    for (const env of deriveEnvironmentSnapshots(out)) {
      assert.match(deployTickerText(env), /^(No ticket key|No recent run|.*\S.*)$/);
      assert.doesNotMatch(deployTickerText(env), /undefined|null|quietfix/);
    }
  });

  await test('GET /api/github/deploy-status sends the trimmed rows', async () => {
    process.env.GITHUB_DEPLOY_READ_TOKEN = 'dummy-token-for-test';
    for (const key of ['GITHUB_APP_ID', 'GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_PRIVATE_KEY', 'GH_MASTER_PAT_KYLE', 'GH_ROY_PAT_MASTER_CLASSIC', 'GITHUB_TOKEN_2', 'GITHUB_TOKEN_3']) {
      delete process.env[key];
    }
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const requested = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      assert.equal(requested.host, 'api.github.com');
      const workflow = /\/actions\/workflows\/(\d+)\/runs$/.exec(requested.pathname)?.[1];
      if (requested.pathname === '/rate_limit') return Response.json({ resources: { core: { remaining: 5000, limit: 5000 } } });
      if (requested.pathname === '/user') return Response.json({ id: 1 });
      if (workflow) {
        return Response.json({
          workflow_runs: [{
            id: Number(workflow), run_number: 1, status: 'completed', conclusion: 'success',
            head_branch: 'feature/hidden-branch', head_sha: 'abc1234def', actor: { login: 'octo-person' },
            display_title: 'quietfix NOVA-77 (#5)', name: 'quietfix NOVA-77 (#5)', workflow_id: Number(workflow),
            html_url: 'https://github.com/o/r/actions/runs/1', created_at: hoursAgo(2), updated_at: hoursAgo(1),
          }],
        });
      }
      if (requested.pathname.endsWith('/deployments')) return Response.json([]);
      return Response.json({ workflow_runs: [], jobs: [] });
    }) as typeof fetch;

    try {
      const res = await deployStatusGET();
      const text = await res.text();
      assert.equal(res.status, 200, text.slice(0, 200));
      // Control: the run data did flow through.
      assert.match(text, /NOVA-77/);
      for (const word of SECRET_WORDS) assert.ok(!text.includes(word), `the response contains ${word}`);
      // No credential kind and no API diagnostics (Kyle, 12/1/2026).
      assert.ok(!text.includes('tokenUsed') && !text.includes('deploymentsDiag'), 'the response names a credential kind or API diagnostics');
      assert.deepEqual(Object.keys(JSON.parse(text) as object).sort(), ['cacheAgeMs', 'ok', 'repos', 'source']);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GITHUB_DEPLOY_READ_TOKEN;
    }
  });

  console.log(`\n${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
