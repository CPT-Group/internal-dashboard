import { NextRequest } from 'next/server';
import { getTransitionDatesFromNew } from '@/services/api/jiraService';
import { JIRA_TRANSITIONS_PROJECTS } from '@/constants';
import { JIRA_ROUTE_ERROR_MESSAGE, logJiraRouteError } from '@/lib/jiraRouteError';
import { requireTvSession } from '@/lib/tvAccess';

export const dynamic = 'force-dynamic';

/**
 * Jira issue key (PROJECT-123). Keys are placed in a Jira REST path, so anything else is refused.
 */
const JIRA_ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;

/**
 * GET /api/jira/transitions?keys=CM-123,CM-456,...
 * Needs a TV session (src/lib/tvAccess.ts): an anonymous caller gets 401 and no Jira call is made.
 * Only keys from `JIRA_TRANSITIONS_PROJECTS` are looked up; any other key is left out of the answer.
 * Returns a map of issueKey → ISO date string for when each issue
 * transitioned FROM "New" status (first occurrence).
 */
export async function GET(request: NextRequest) {
  const denied = await requireTvSession(request);
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const keysParam = searchParams.get('keys');

    if (!keysParam?.trim()) {
      return Response.json(
        { success: false, message: 'Missing required query: keys' },
        { status: 400 }
      );
    }

    const keys = keysParam.split(',').map((k) => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      return Response.json({ success: true, transitions: {} });
    }

    if (keys.length > 200) {
      return Response.json(
        { success: false, message: 'Max 200 keys per request' },
        { status: 400 }
      );
    }

    if (keys.some((key) => !JIRA_ISSUE_KEY_PATTERN.test(key))) {
      return Response.json(
        { success: false, message: 'Invalid issue key.' },
        { status: 400 }
      );
    }

    // A key from another project is skipped, not refused, so one stray key cannot blank a board.
    const boardKeys = keys.filter((key) => JIRA_TRANSITIONS_PROJECTS.has(key.slice(0, key.indexOf('-'))));
    const dateMap = await getTransitionDatesFromNew(boardKeys);
    const transitions: Record<string, string> = {};
    for (const [key, date] of dateMap) {
      transitions[key] = date;
    }

    return Response.json({ success: true, transitions });
  } catch (error) {
    logJiraRouteError('transitions', error);
    return Response.json({ success: false, message: JIRA_ROUTE_ERROR_MESSAGE }, { status: 500 });
  }
}
