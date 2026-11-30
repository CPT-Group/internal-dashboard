import { NextRequest } from 'next/server';
import type {
  WebsiteHealthCreateJiraTicketRequest,
  WebsiteHealthCreateJiraTicketResponse,
  WebsiteHealthMissingItem,
  WebsiteHealthSiteResult,
  WebsiteHealthWebDbIssueItem,
} from '@/types';
import { formatWebsiteHealthPacificDateTime } from '@/lib/formatWebsiteHealthPacificDateTime';
import type { JiraAdfDoc } from '@/services/api/jiraService';
import { createIssue } from '@/services/api/jiraService';
import { authorizeWebsiteHealthTicketRequest } from '@/lib/websiteHealthTicketAuth';
import { JIRA_ROUTE_ERROR_MESSAGE, logJiraRouteError } from '@/lib/jiraRouteError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Longest piece of caller text that reaches the ticket, and the most rows a body may carry. */
const TEXT_LIMIT = 500;
const ROW_LIMIT = 200;

/** The first `length` characters, never ending on half of an emoji or other surrogate pair. */
function safeSlice(text: string, length: number): string {
  const cut = text.slice(0, length);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function clip(text: string): string {
  return text.length <= TEXT_LIMIT ? text : `${safeSlice(text, TEXT_LIMIT - 1)}…`;
}

function clipOrNull(text: string | null | undefined): string | null {
  return typeof text === 'string' ? clip(text) : null;
}

/** The body with every piece of caller text cut down, so one request cannot put an unbounded blob in a ticket. */
function withClippedText(body: WebsiteHealthCreateJiraTicketRequest): WebsiteHealthCreateJiraTicketRequest {
  const site = body.site;
  return {
    ...body,
    runAt: clip(body.runAt),
    site: {
      ...site,
      siteKey: clip(site.siteKey),
      websiteDbName: clip(site.websiteDbName),
      cleanClaimsDbName: clip(site.cleanClaimsDbName),
      deadlineDate: clipOrNull(site.deadlineDate),
      errorMessage: typeof site.errorMessage === 'string' ? clip(site.errorMessage) : undefined,
    },
    missingItems: body.missingItems.slice(0, 10).map((item) => ({
      ...item,
      dateReceived: clip(String(item.dateReceived)),
      email: clipOrNull(item.email),
    })),
    webDbIssueItems: body.webDbIssueItems.slice(0, 10).map((item) => ({
      ...item,
      dateReceived: clipOrNull(item.dateReceived),
      reasons: Array.isArray(item.reasons) ? item.reasons.slice(0, 10).map((reason) => clip(String(reason))) : [],
    })),
  };
}

function clampSummary(summary: string): string {
  return summary.length <= 255 ? summary : `${safeSlice(summary, 252)}...`;
}

function formatScopeLabel(sinceDays: number | null): string {
  return sinceDays === null ? 'All submitted records' : `Last ${sinceDays} day(s)`;
}

function formatErrorLine(site: WebsiteHealthSiteResult): string {
  if (!site.errorMessage?.trim()) return 'None provided by scanner';
  return site.errorMessage.trim();
}

function formatMissingSampleRows(items: WebsiteHealthMissingItem[]): string[] {
  if (items.length === 0) return ['No missing sample rows in details payload'];
  return items.slice(0, 10).map((item) => {
    const email = item.email?.trim() || '(no email)';
    return `Submission ${item.submissionId} | DateReceived ${formatWebsiteHealthPacificDateTime(item.dateReceived)} | ${email}`;
  });
}

function formatWebDbSampleRows(items: WebsiteHealthWebDbIssueItem[]): string[] {
  if (items.length === 0) return ['No Web DB issue sample rows in details payload'];
  return items.slice(0, 10).map((item) => {
    const dateReceived =
      item.dateReceived === null
        ? '(null DateReceived)'
        : formatWebsiteHealthPacificDateTime(item.dateReceived);
    const reasons = item.reasons.length > 0 ? item.reasons.join(', ') : '(no reasons)';
    return `Submission ${item.submissionId} | DateReceived ${dateReceived} | Reasons: ${reasons}`;
  });
}

function adfTextParagraph(text: string): { type: 'paragraph'; content: Array<{ type: 'text'; text: string }> } {
  return {
    type: 'paragraph',
    content: [{ type: 'text', text }],
  };
}

function adfBulletList(items: string[]): {
  type: 'bulletList';
  content: Array<{
    type: 'listItem';
    content: Array<{ type: 'paragraph'; content: Array<{ type: 'text'; text: string }> }>;
  }>;
} {
  return {
    type: 'bulletList',
    content: items.map((item) => ({
      type: 'listItem',
      content: [adfTextParagraph(item)],
    })),
  };
}

function buildDescription(body: WebsiteHealthCreateJiraTicketRequest): JiraAdfDoc {
  const site = body.site;
  const issueHighlights: string[] = [
    `Site: ${site.siteKey}`,
    `Web DB status: ${site.webDbStatus.toUpperCase()} (issue rows: ${site.webDbIssueCount})`,
    `Comparison status: ${site.status.toUpperCase()} (missing in CleanClaims: ${site.missingCount})`,
    `Submitted: ${site.submittedOnlineCount} | Matched: ${site.matchedInCleanClaimsCount}`,
    `Website DB: ${site.websiteDbName}`,
    `2K16 CleanClaims DB: ${site.cleanClaimsDbName}`,
    `Deadline: ${site.deadlineDate ?? '(none)'}`,
    `Scan scope: ${formatScopeLabel(body.sinceDays)}`,
    `Scan run timestamp: ${formatWebsiteHealthPacificDateTime(body.runAt)}`,
    `Scanner error detail: ${formatErrorLine(site)}`,
  ];

  return {
    type: 'doc',
    version: 1,
    content: [
      adfTextParagraph('Automated ticket created from Website Health dashboard action.'),
      adfTextParagraph('Observed issue context:'),
      adfBulletList(issueHighlights),
      adfTextParagraph('Sample missing rows (up to 10):'),
      adfBulletList(formatMissingSampleRows(body.missingItems)),
      adfTextParagraph('Sample Web DB integrity rows (up to 10):'),
      adfBulletList(formatWebDbSampleRows(body.webDbIssueItems)),
    ],
  };
}

/** A list of at most ROW_LIMIT rows, each an object with a numeric `submissionId`. */
function isRowList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > ROW_LIMIT) return false;
  return value.every((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const id = (row as { submissionId?: unknown }).submissionId;
    return typeof id === 'number' && Number.isFinite(id);
  });
}

function isBodyShape(value: unknown): value is WebsiteHealthCreateJiraTicketRequest {
  if (!value || typeof value !== 'object') return false;
  const shape = value as Partial<WebsiteHealthCreateJiraTicketRequest>;
  if (!shape.site || typeof shape.site !== 'object') return false;
  const { siteKey, status, webDbStatus, websiteDbName, cleanClaimsDbName } = shape.site;
  for (const field of [siteKey, status, webDbStatus, websiteDbName, cleanClaimsDbName]) {
    if (typeof field !== 'string') return false;
  }
  const counts = [shape.site.webDbIssueCount, shape.site.missingCount, shape.site.submittedOnlineCount, shape.site.matchedInCleanClaimsCount];
  if (!counts.every((count) => typeof count === 'number' && Number.isFinite(count))) return false;
  if (!isRowList(shape.missingItems) || !isRowList(shape.webDbIssueItems)) return false;
  if (!(shape.sinceDays === null || typeof shape.sinceDays === 'number')) return false;
  return typeof shape.runAt === 'string';
}

export async function POST(request: NextRequest): Promise<Response> {
  const denied = authorizeWebsiteHealthTicketRequest(request.headers);
  if (denied) return denied;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, message: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!isBodyShape(payload)) {
    return Response.json(
      { ok: false, message: 'Invalid Website Health ticket payload.' },
      { status: 400 }
    );
  }

  try {
    const body = withClippedText(payload);
    const projectKey = process.env.WEBSITE_HEALTH_JIRA_PROJECT_KEY?.trim() || 'NOVA';
    // Default to Task because NOVA Bug currently enforces additional required
    // custom fields that are not available from Website Health payload alone.
    const issueTypeName = process.env.WEBSITE_HEALTH_JIRA_ISSUE_TYPE?.trim() || 'Task';
    const summary = clampSummary(
      `[Website Health] ${body.site.siteKey} ${body.site.status.toUpperCase()} / Web DB ${body.site.webDbStatus.toUpperCase()}`
    );

    const created = await createIssue({
      projectKey,
      issueTypeName,
      summary,
      description: buildDescription(body),
      labels: ['website-health', 'auto-created'],
    });

    const baseUrl = process.env.JIRA_BASE_URL?.replace(/\/$/, '') ?? 'https://cptgroup.atlassian.net';
    const response: WebsiteHealthCreateJiraTicketResponse = {
      ok: true,
      issueKey: created.key,
      issueUrl: `${baseUrl}/browse/${created.key}`,
    };

    return Response.json(response);
  } catch (error) {
    logJiraRouteError('website-health-ticket', error);
    return Response.json({ ok: false, message: JIRA_ROUTE_ERROR_MESSAGE }, { status: 500 });
  }
}

