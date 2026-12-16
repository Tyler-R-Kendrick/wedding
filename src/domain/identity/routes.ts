import { isInternalRoute } from '@/capabilities/routes';
import { isGuestPortalInternalRoute } from '@/domain/lifecycle/guest-portal';

/**
 * Where an auth journey may send someone afterwards (`next`, `back`). Only same-site paths:
 * the public allowlist from navigate_to plus the auth and admin trees. Anything else — absolute
 * URLs, protocol-relative, traversal, control characters — is refused (review S7/N4).
 */
const AUTH_ROUTES = ['/gifts', '/sign-in', '/sign-in/admin', '/sign-in/save-the-date', '/sign-in/pending', '/step-up', '/claim/verify', '/claim/welcome', '/claim/passkey', '/sign-out', '/admin', '/guests'] as const;
const AUTH_PREFIXES = ['/invite/', '/i/', '/claim/', '/admin/'] as const;
/**
 * Pages that moved, which next.config.ts redirects permanently. A sign-in link minted before the
 * move still carries the old path as `next`, and refusing it would drop the guest on the fallback
 * page instead of where they were going.
 */
const MOVED = ['/the-wedding', '/your-weekend', '/travel', '/share-an-adventure', '/ask-us', '/guests/things-to-do'] as const;
const SAFE_TAIL = /^[A-Za-z0-9_\-/]*$/;
// Includes the characters encodeURIComponent leaves as-is (' ( ) * ! ~), so an encoded photo search survives sign-in.
const SAFE_QUERY = /^[A-Za-z0-9_\-=&%.'()*!~]*$/;

export function isSafeReturnPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 512) return false;
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return false;
  if (/[\s\\]/.test(path) || path.includes('..') || path.includes('://')) return false;
  const [pathname, query = '', ...rest] = path.split('?');
  if (rest.length > 0 || !SAFE_QUERY.test(query) || pathname!.includes('#')) return false;
  const clean = pathname!.replace(/\/+$/, '') || '/';
  if (isInternalRoute(clean) || isGuestPortalInternalRoute(clean) || (AUTH_ROUTES as readonly string[]).includes(clean)) return true;
  if (MOVED.some((moved) => clean === moved || (clean.startsWith(`${moved}/`) && SAFE_TAIL.test(clean.slice(moved.length + 1))))) return true;
  return AUTH_PREFIXES.some((prefix) => clean.startsWith(prefix) && SAFE_TAIL.test(clean.slice(prefix.length)));
}

export const safeReturnPath = (path: unknown, fallback: string): string => (isSafeReturnPath(path) ? path : fallback);
