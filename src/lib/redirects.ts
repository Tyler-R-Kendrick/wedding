import { CapabilityError } from '@/contracts/errors';
import { err, ok, type Result } from '@/contracts/result';

/**
 * External redirect allowlist. Every external handoff (Uber, Hyatt, The Knot, …)
 * must pass through `assertAllowedRedirect` before a URL is returned to a guest.
 * Hosts match exactly or as a subdomain; entries with a path require that path prefix.
 */
export interface AllowedHost {
  host: string | RegExp;
  /** Required path prefix (compare with a trailing slash so `/maps` never matches `/mapsomething`). */
  pathPrefix?: string;
  /** Match this hostname only, no subdomains (for pinned partner hosts like www.google.com). */
  exact?: boolean;
  /** The whole path must match, for a host with no fixed prefix to pin (a username at the root). */
  pathPattern?: RegExp;
}

export const ALLOWED_REDIRECT_HOSTS: readonly AllowedHost[] = [
  { host: 'hyatt.com' },
  // The suggested hotels' own pages (Marriott and Hilton properties near the venue).
  { host: 'marriott.com' },
  { host: 'hilton.com' },
  { host: 'chicagoathletichotel.com' },
  { host: 'uber.com' },
  { host: 'theknot.com' },
  { host: /^(?:www\.)?myregistry\.com$/ },
  { host: 'zola.com' },
  { host: 'withjoy.com' },
  // Gifts of money go to the couple's own account (ADR-0013). Each rail is pinned to the one shape
  // its link is built in (`src/domain/gifts/rails.ts`): Venmo's pay link, PayPal.Me, a $Cashtag.
  // Venmo's has no prefix (venmo.com/<username>), so its path must be exactly one username-shaped
  // segment: never /u/…/settings, /code, /account/…, or anything nested.
  { host: 'venmo.com', exact: true, pathPattern: /^\/[A-Za-z0-9_-]{5,30}$/ },
  { host: 'www.paypal.com', pathPrefix: '/paypalme/', exact: true },
  { host: 'cash.app', pathPrefix: '/$', exact: true },
  // Google Maps and Google Travel (Flights / Hotels hand-offs only — not google.com/search).
  { host: 'www.google.com', pathPrefix: '/maps/', exact: true },
  { host: 'www.google.com', pathPrefix: '/travel/', exact: true },
  { host: 'kayak.com' },
  { host: 'www.kayak.com', exact: true },
  { host: 'maps.google.com', exact: true },
  { host: 'www.apple.com', pathPrefix: '/maps/', exact: true },
  { host: 'maps.apple.com', exact: true },
  { host: 'opentable.com' },
  { host: 'resy.com' },
  // skyscanner.* — country TLDs (skyscanner.com, .net, .co.uk, .de, .com.au, …)
  { host: /^(?:[a-z0-9-]+\.)*skyscanner\.(?:[a-z]{2,3}|[a-z]{2,3}\.[a-z]{2})$/ },
  { host: 'duffel.com' },
  { host: 'booking.com' },
  // Aviasales / Travelpayouts affiliate flight booking links
  { host: /^(?:www\.)?aviasales\.(?:com|us|ru)$/ },
  { host: 'jetradar.com' },
];

function hostMatches(hostname: string, entry: AllowedHost): boolean {
  if (entry.host instanceof RegExp) return entry.host.test(hostname);
  if (entry.exact) return hostname === entry.host;
  return hostname === entry.host || hostname.endsWith(`.${entry.host}`);
}

export function isAllowedRedirect(url: string | URL): boolean {
  return assertAllowedRedirect(url).ok;
}

/** Returns the parsed URL when allowed, otherwise a guest-safe `forbidden` error. */
export function assertAllowedRedirect(url: string | URL): Result<URL, CapabilityError> {
  let parsed: URL;
  try {
    parsed = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return err(new CapabilityError('validation', 'That link is not a valid web address.'));
  }
  if (parsed.protocol !== 'https:') {
    return err(new CapabilityError('forbidden', 'Only secure (https) links can be opened from this site.'));
  }
  if (parsed.username || parsed.password) {
    return err(new CapabilityError('forbidden', 'This link cannot be opened from this site.'));
  }
  const hostname = parsed.hostname.toLowerCase();
  for (const entry of ALLOWED_REDIRECT_HOSTS) {
    if (!hostMatches(hostname, entry)) continue;
    // A MyRegistry member link opens the viewer's own dashboard or sign-in page.
    // Apply this to both newly submitted URLs and handoffs read from existing configuration.
    if (/^(?:www\.)?myregistry\.com$/.test(hostname) && /^\/+members(?:\/|$)/i.test(parsed.pathname)) {
      return err(new CapabilityError('validation', 'This is a private MyRegistry dashboard. Choose Share on My Gifts and copy the guest link.'));
    }
    if (entry.pathPrefix && !parsed.pathname.startsWith(entry.pathPrefix)) continue;
    if (entry.pathPattern && !entry.pathPattern.test(parsed.pathname)) continue;
    return ok(parsed);
  }
  return err(new CapabilityError('forbidden', 'This link is not on our list of trusted partners.', { host: hostname }));
}
