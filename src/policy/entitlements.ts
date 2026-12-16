import { GUEST_GIFTS_ENABLED } from '@/domain/gifts/release';
import type { AnyCapability } from '@/contracts/capability';
import { CapabilityError } from '@/contracts/errors';
import type { GuestId } from '@/contracts/ids';
import { hasEntitlement, type Entitlement, type Principal } from '@/contracts/principal';
import { err, ok, type Result } from '@/contracts/result';

const SIGN_IN_MESSAGE = 'Please sign in to continue.';
const FORBIDDEN_MESSAGE = 'You do not have access to that.';
export const BROWSING_MESSAGE = 'You are browsing as this guest, so nothing can be changed from here.';

/** An administrator browsing as someone else's guest: reads only, and nothing kept in the guest's name. */
export const isReadOnlyView = (p: Principal): boolean => p.kind === 'guest' && p.viewedBy?.readOnly === true;

/**
 * Auth-level check: who may even attempt this capability. `guest` is a floor, not an identity —
 * an admin and the system clear it. A capability that is about the CALLER'S OWN guest identity
 * declares `guestIdentityRequired` and is refused separately, in `authorize` below.
 */
export function meetsAuthLevel(auth: AnyCapability['auth'], p: Principal): boolean {
  switch (auth) {
    case 'anonymous':
      return true;
    case 'guest':
      return p.kind === 'guest' || p.kind === 'admin' || p.kind === 'system';
    case 'admin':
      return p.kind === 'admin' || p.kind === 'system';
    case 'system':
      return p.kind === 'system';
  }
}

export function missingEntitlements(required: readonly Entitlement[], p: Principal): Entitlement[] {
  return required.filter((e) => !hasEntitlement(p, e));
}

/**
 * Server-side authorization for a capability descriptor. Hidden UI is never authorization;
 * this runs on every invocation regardless of surface.
 */
export function authorize(
  descriptor: Pick<AnyCapability, 'auth' | 'requires' | 'name'> & Partial<Pick<AnyCapability, 'guestIdentityRequired' | 'kind'>>,
  principal: Principal,
): Result<void, CapabilityError> {
  // An administrator browsing as someone else's guest ("Browse as a guest") sees what that guest
  // sees and changes nothing: no RSVP, no ride claim, no upload, no contact edit in their name. Only
  // reads and navigation pass; a descriptor that does not say what it is counts as a change.
  if (isReadOnlyView(principal) && descriptor.kind !== 'read' && descriptor.kind !== 'navigate') {
    return err(new CapabilityError('forbidden', BROWSING_MESSAGE));
  }
  if (!meetsAuthLevel(descriptor.auth, principal)) {
    if (principal.kind === 'anonymous') return err(new CapabilityError('unauthenticated', SIGN_IN_MESSAGE));
    return err(new CapabilityError('forbidden', FORBIDDEN_MESSAGE));
  }
  // Signed-in owners only during testing, including configuration and all invocation surfaces.
  if (!GUEST_GIFTS_ENABLED && /^(?:admin_)?(?:list|open|upsert|delete|check)_gift_/.test(descriptor.name) &&
      (principal.kind !== 'admin' || !principal.roles.has('owner') || !principal.entitlements.has('admin_content'))) {
    return err(new CapabilityError('forbidden', FORBIDDEN_MESSAGE));
  }
  // "My invitation", "my table", "my consent": an admin clears the `guest` floor but holds no guest
  // identity, so it can never satisfy such a capability. Refusing here rather than only in the
  // handler is what keeps every derived list — WebMCP manifest, AI tool list, UI menus — agreeing
  // with what `invoke` will do (level-13 review N4). `system` acts FOR a guest, never AS one.
  if (descriptor.guestIdentityRequired && principal.kind !== 'guest' && principal.kind !== 'system') {
    return err(new CapabilityError('forbidden', FORBIDDEN_MESSAGE));
  }
  const missing = missingEntitlements(descriptor.requires, principal);
  if (missing.length > 0) {
    return err(new CapabilityError('forbidden', FORBIDDEN_MESSAGE, { missing }));
  }
  return ok(undefined);
}

/**
 * Ownership: may this principal act for `guestId`? Guests act for themselves and, when
 * household managers, for their household. Admins need `admin_guest_ops`. System always may.
 * Handlers call this before touching any guest-owned row.
 */
export function assertActsFor(principal: Principal, guestId: GuestId): Result<void, CapabilityError> {
  switch (principal.kind) {
    case 'system':
      return ok(undefined);
    case 'admin':
      return principal.entitlements.has('admin_guest_ops')
        ? ok(undefined)
        : err(new CapabilityError('forbidden', FORBIDDEN_MESSAGE));
    case 'guest':
      // View-role preview may read the synthetic guest (the trip, the table). `authorize` already
      // refuses every change while `viewedBy.readOnly` is set, so this check stays ownership only.
      return principal.actsFor.includes(guestId)
        ? ok(undefined)
        : err(new CapabilityError('forbidden', 'You can only manage your own household.'));
    case 'anonymous':
      return err(new CapabilityError('unauthenticated', SIGN_IN_MESSAGE));
  }
}

export const canActFor = (principal: Principal, guestId: GuestId): boolean => assertActsFor(principal, guestId).ok;
