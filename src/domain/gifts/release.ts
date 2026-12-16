// Deliberate release switch. Changing this requires a reviewed build. No URL, lifecycle
// preview, cookie or browser setting can enable it on the server.
export const GUEST_GIFTS_ENABLED = false;

// FAQ projections use an Ask Us anchor instead of the original destination.
export function isReleasedContent(row: { route: string | null; slug?: string; category?: string }) {
  return GUEST_GIFTS_ENABLED || (!row.route?.endsWith('#gifts') && row.slug !== 'gifts' && row.category !== 'gifts' && !/^\/(gifts|registry)(?:[/?#]|$)/.test(row.route ?? ''));
}
