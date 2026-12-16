import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OwnerRegistryLinks } from '@/components/handoff/OwnerRegistryLinks';
import type { AdminPrincipal, GuestPrincipal } from '@/contracts/principal';
import { newId } from '@/contracts/ids';

const release = vi.hoisted(() => ({ GUEST_GIFTS_ENABLED: false }));
vi.mock('@/domain/gifts/release', () => release);

const owner: AdminPrincipal = {
  kind: 'admin', adminId: newId(), authIdentityId: newId(), roles: new Set(['owner']),
  entitlements: new Set(['admin_content']), authenticatedAt: new Date().toISOString(), sessionId: 'owner',
};
const guest: GuestPrincipal = {
  kind: 'guest', guestId: newId(), householdId: newId(), authIdentityId: newId(), actsFor: [],
  entitlements: new Set(['view_event']), authenticatedAt: owner.authenticatedAt, sessionId: 'guest',
};
const link = {
  kind: 'registry' as const, origin: 'admin' as const, id: 'test', label: 'List', placeholder: false,
  host: 'www.myregistry.com', url: 'https://www.myregistry.com/wedding-registry/example/123',
  provider: 'myregistry', providerDisplayName: 'MyRegistry', disclosure: '', opensNewTab: true,
  note: null, verifiedAt: '2026-01-01T00:00:00Z',
};
const fund = (slug: string, n: number) => ({
  id: String(n), title: 'Home', links: [], description: null,
  joyUrl: `https://withjoy.com/${slug}/registry?pid=00000000-0000-4000-8000-00000000000${n}`,
});
const data = { funds: [fund('sample', 1), fund('sample', 2), fund('another', 3)], links: [link] };

it('shows one private management link per event and one account login without visitor data', () => {
  const { getAllByRole } = render(<OwnerRegistryLinks principal={owner} data={data} />);
  const actions = getAllByRole('link');
  expect(actions.map(a => a.getAttribute('href'))).toEqual([
    'https://withjoy.com/sample/edit/registry/manage',
    'https://withjoy.com/another/edit/registry/manage',
    'https://www.myregistry.com/us/en/login/',
  ]);
  for (const action of actions) {
    expect(action.closest('[data-private].ph-no-capture')).toBeTruthy();
    expect(action.hasAttribute('data-record-capability')).toBe(false);
    expect(action.getAttribute('rel')).toContain('noopener noreferrer');
  }
});

it('ignores empty, malformed and unverified lists', () => {
  const bad = fund('sample', 1);
  for (const input of [{ funds: [], links: [] }, {
    funds: [fund('../invalid', 2), { ...bad, joyUrl: bad.joyUrl + '&extra=x' }],
    links: [{ ...link, verifiedAt: null }, { ...link, placeholder: true }, { ...link, url: 'https://example.org/' }],
  }]) expect(OwnerRegistryLinks({ principal: owner, data: input })).toBeNull();
});

it('fails closed outside the private owner preview', () => {
  for (const principal of [guest, { ...guest, viewedBy: { adminId: owner.adminId, roles: owner.roles, readOnly: true } }]) {
    expect(OwnerRegistryLinks({ principal, data })).toBeNull();
  }
  expect(OwnerRegistryLinks({ principal: { kind: 'anonymous' }, data })).toBeNull();
  expect(OwnerRegistryLinks({ principal: { ...owner, roles: new Set(['planner']) }, data })).toBeNull();
  expect(OwnerRegistryLinks({ principal: { ...owner, entitlements: new Set() }, data })).toBeNull();
  release.GUEST_GIFTS_ENABLED = true;
  try {
    expect(OwnerRegistryLinks({ principal: owner, data })).toBeNull();
  } finally {
    release.GUEST_GIFTS_ENABLED = false;
  }
});
