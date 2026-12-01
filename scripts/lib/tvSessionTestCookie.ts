import { TV_ACCESS_KEY_ENV, TV_SESSION_COOKIE, TV_SESSION_SECRET_ENV, createTvSessionToken } from '../../src/lib/tvAccess';

/**
 * For the route tests that call a Jira route handler directly: switches TV access on with dummy test values and returns the Cookie header a
 * display would send. Every /api/jira/* route refuses a caller without it (Kyle, 12/1/2026); these tests are about what the routes do FOR
 * a signed-in caller, so they present one. scripts/test-jira-routes-require-session.ts is the test of the refusal itself.
 */
export async function enableTvSessionForTest(): Promise<string> {
  process.env[TV_ACCESS_KEY_ENV] = 'tv-test-access-key-0123456789abcdef0123456789';
  process.env[TV_SESSION_SECRET_ENV] = 'tv-test-session-secret-0123456789abcdef0123456789abcdef';
  const token = await createTvSessionToken();
  if (!token) throw new Error('test setup: could not issue a TV session token');
  return `${TV_SESSION_COOKIE}=${token}`;
}
