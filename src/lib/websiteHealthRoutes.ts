/**
 * Gate for the Website Health API routes (`/api/website-health` and the routes under it).
 *
 * Disabled by default: the routes answer 404 unless the server-only env var
 * `WEBSITE_HEALTH_ROUTES_ENABLED` is exactly `true`. Any other value, or unset, fails closed.
 * To use the Website Health page locally, set it in `.env.local`. Never expose it as `NEXT_PUBLIC_*`.
 */
export const WEBSITE_HEALTH_ROUTES_ENV = 'WEBSITE_HEALTH_ROUTES_ENABLED';

export function areWebsiteHealthRoutesEnabled(): boolean {
  return process.env[WEBSITE_HEALTH_ROUTES_ENV]?.trim() === 'true';
}

export function websiteHealthRoutesDisabledResponse(): Response {
  return Response.json(
    { ok: false, message: 'Not found.' },
    { status: 404, headers: { 'Cache-Control': 'no-store' } }
  );
}
