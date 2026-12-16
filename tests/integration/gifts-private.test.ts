import { previewWishlist, visibleGiftLinks } from '@/domain/gifts/preview';
import { describe, expect, it, vi } from 'vitest';
import { createCapabilityContext, invokeByName, isInternalRoute, registry } from '@/capabilities';
import type { AdminPrincipal, GuestPrincipal, Principal } from '@/contracts/principal';
import { newId } from '@/contracts/ids';
import { GUEST_GIFTS_ENABLED, isReleasedContent } from '@/domain/gifts/release';
import { LIFECYCLE_STATES } from '@/contracts/lifecycle';
import { planDashboard } from '@/domain/lifecycle/guest-actions';
import { memberNavFor } from '@/domain/lifecycle/nav';

const owner: AdminPrincipal = {
  kind: 'admin', adminId: newId(), authIdentityId: newId(), roles: new Set(['owner']),
  entitlements: new Set(['admin_content']), authenticatedAt: new Date().toISOString(), sessionId: 'private-test',
};
const guest: GuestPrincipal = {
  kind: 'guest', guestId: newId(), householdId: newId(), authIdentityId: newId(), actsFor: [],
  entitlements: new Set(['view_event']), authenticatedAt: owner.authenticatedAt, sessionId: 'guest-test',
};
const calls = {
  list_gift_links: {}, open_gift_link: { linkId: 'preview-wishlist' },
  open_gift_fund: { fundId: 'home', rail: 'venmo' }, admin_list_gift_links: {},
};

describe('private registry', () => {
  it('stays out of guest navigation, dashboard, assistant navigation and projected FAQ records', () => {
    expect(GUEST_GIFTS_ENABLED).toBe(false);
    expect(isInternalRoute('/gifts')).toBe(false);
    for (const state of LIFECYCLE_STATES) {
      expect(memberNavFor(state).map(i => i.href)).not.toContain('/gifts');
      const plan = planDashboard(state, { rsvp: null, hasEvents: true, seated: false, blockOpen: false, hasRide: false });
      expect([plan.lead, ...plan.next, ...plan.done]).not.toContain('gifts');
    }
    for (const route of ['/gifts', '/guests/ask-us#gifts', '/registry']) expect(isReleasedContent({ route })).toBe(false);
  });

  it('denies direct and assistant requests even in an open preview', async () => {
    const denied: Principal[] = [
      { kind: 'anonymous' }, guest, { ...guest, viewedBy: { adminId: owner.adminId, roles: owner.roles, readOnly: false } },
      { ...owner, roles: new Set(['planner']) }, { ...owner, entitlements: new Set() },
    ];
    for (const principal of denied) {
      for (const surface of ['ui', 'ai', 'webmcp'] as const) {
        expect(registry.list({ principal, exposure: surface }).some(c => c.name.includes('_gift_'))).toBe(false);
        for (const [name, input] of Object.entries(calls)) {
          const ctx = await createCapabilityContext({ principal, surface, requestId: newId(), view: { lifecycle: 'RSVP_OPEN' } });
          const result = await invokeByName(name, ctx, input);
          expect(result.ok ? 'allowed' : result.error.code).toBe(surface !== 'ui' ? 'not_found' : principal.kind === 'anonymous' ? 'unauthenticated' : 'forbidden');
        }
      }
    }
  });

  it('presents a validated private wishlist only on the owner UI', async () => {
    vi.stubEnv('MYREGISTRY_PREVIEW_URL', 'https://www.myregistry.com/wedding-registry/example/12345');
    try {
      const preview = previewWishlist(owner)!;
      const saved = { ...preview, origin: 'admin' as const, id: 'saved', verifiedAt: '2025-01-01T00:00:00Z' };
      expect(visibleGiftLinks(owner, [saved, { ...saved, id: 'duplicate', url: saved.url + '/' }])).toEqual([saved]);
      const excluded: Principal[] = [{ kind: 'anonymous' }, guest, { ...owner, roles: new Set(['planner']) }, { ...owner, entitlements: new Set() }];
      for (const user of excluded) expect(visibleGiftLinks(user, [saved])).toEqual([]);
      const ctx = await createCapabilityContext({ principal: owner, surface: 'ui', requestId: newId() });
      const result = await invokeByName('list_gift_links', ctx, {});
      expect(result.ok && result.value.data).toMatchObject({ links: [expect.objectContaining({ id: 'preview-wishlist' })] });
      expect(JSON.stringify(result)).not.toMatch(/ownerWishlistKeys|sessionId|snapshot|imageUrl|items|private-test/);
      expect((await invokeByName('open_gift_link', ctx, calls.open_gift_link)).ok).toBe(true);
      vi.stubEnv('MYREGISTRY_PREVIEW_URL', '');
      expect(visibleGiftLinks(owner, [{ ...saved, verifiedAt: null }, { ...saved, url: 'https://myregistry.com/Members/' },
        { ...saved, url: 'https://myregistry.com.invalid/wedding-registry/example/12345' }])).toEqual([]);
      for (const exposure of ['ai', 'webmcp'] as const) {
        expect(registry.list({ principal: owner, exposure }).some(c => c.name.includes('_gift_'))).toBe(false);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
