import { it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { createCapabilityContext, invokeByName } from '@/capabilities';
import { newId, type IdempotencyKey } from '@/contracts/ids';
import type { Principal, AdminPrincipal } from '@/contracts/principal';
import { getDb } from '@/db/client';
import { giftFunds } from '@/db/schema';
import { listGiftFunds } from '@/domain/gifts/funds';
import { joyTarget } from '@/domain/gifts/joy';

const owner: AdminPrincipal = {
  kind: 'admin', adminId: newId(), authIdentityId: newId(), roles: new Set(['owner']),
  entitlements: new Set(['admin_content']), authenticatedAt: new Date().toISOString(), sessionId: 'test',
};
const guest: Principal = { kind: 'guest', guestId: newId(), householdId: newId(), authIdentityId: newId(), actsFor: [],
  entitlements: new Set(['view_event']), authenticatedAt: owner.authenticatedAt, sessionId: 'test-guest' };
const a = 'https://withjoy.com/example-1/registry?pid=00000000-0000-4000-a000-000000000001';
const b = a.slice(0, -1) + '2';
const save = 'admin_upsert_gift_fund';
async function call(name: string, input: unknown, principal: Principal = owner, surface: 'ui' | 'ai' | 'webmcp' = 'ui') {
  const ctx = await createCapabilityContext({ principal, surface, requestId: newId(), idempotencyKey: newId<IdempotencyKey>() });
  return invokeByName(name, ctx, input);
}

it('accepts only a single exact guest pid and refuses unrelated URL parts', async () => {
  for (const bad of [a.replace('https:', 'http:'), a.replace('withjoy', 'www.withjoy'), a.replace('.com', '.com.example'),
    a.replace('withjoy', 'name:password@withjoy'), a.replace('example-1', 'x/../y'), a.replace('example-1', ''),
    a.replace('/registry?', '/registry/?'), a.replace('pid=', 'other='), a + '&pid=1', a + '&password=x', a + '#x',
    a.replace('4000', '0000'), a.replace('a000', '0000'), a.slice(0, -1), a.replace('.com', '.com:443')]) {
    expect(joyTarget(bad)).toBeUndefined();
  }
  const denied = await call(save, { id: 'home', title: 'House', joyUrl: a + '&password=private' });
  expect(denied.ok ? '' : denied.error.code).toBe('validation');
  expect(JSON.stringify(denied)).not.toContain('password=private');
});

it('preserves distinct owner targets through edits and never returns them to other principals or tools', async () => {
  const db = await getDb();
  const first = { id: 'honeymoon', title: 'Travel', joyUrl: a };
  const second = { id: 'home', title: 'House', joyUrl: b };
  for (const input of [first, second]) {
    const result = await call(save, input);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain('withjoy.com');
  }
  const duplicate = await call(save, { ...second, joyUrl: a.replace('example-1', 'another').replace('a000', 'A000') });
  expect(duplicate.ok ? '' : duplicate.error.code).toBe('validation');
  await expect(db.update(giftFunds).set({ joyUrl: a }).where(eq(giftFunds.id, 'home'))).rejects.toThrow();
  await expect(db.update(giftFunds).set({ joyUrl: a + '#x' }).where(eq(giftFunds.id, 'home'))).rejects.toThrow();
  expect((await call(save, { id: 'home', title: 'New home', sortOrder: 2, active: false })).ok).toBe(true);
  expect((await listGiftFunds(db, owner)).funds.some(f => f.id === 'home')).toBe(false);
  expect((await call(save, { id: 'home', title: 'New home', active: true })).ok).toBe(true);
  for (const name of ['list_gift_links', 'admin_list_gift_links']) {
    const result = await call(name, {});
    expect(result.ok && result.value.data).toMatchObject({ funds: expect.arrayContaining([
      expect.objectContaining(first), expect.objectContaining({ id: 'home', title: 'New home', joyUrl: b }),
    ]) });
  }
  for (const name of ['list_gift_links', 'admin_list_gift_links', save]) {
    for (const principal of [guest, { kind: 'anonymous' } as const, { ...owner, roles: new Set<'planner'>(['planner']) }]) {
      const response = await call(name, name === save ? first : {}, principal);
      expect(response.ok).toBe(false);
      expect(JSON.stringify(response)).not.toContain('withjoy.com');
    }
    for (const surface of ['ai', 'webmcp'] as const) expect((await call(name, name === save ? first : {}, owner, surface)).ok).toBe(false);
  }
  expect((await call('admin_upsert_gift_rail', { rail: 'venmo', handle: 'Example-Only' })).ok).toBe(true);
  const mixed = await listGiftFunds(db, owner);
  expect(mixed.funds.find(f => f.id === 'home')?.links).toHaveLength(0);
  expect(mixed.funds.find(f => f.id === 'adoption')?.links).toHaveLength(1);
  expect(JSON.stringify(await listGiftFunds(db, guest))).not.toContain('withjoy.com');
  expect((await call(save, { ...second, joyUrl: null })).ok).toBe(true);
  const home = (await listGiftFunds(db, owner)).funds.find(f => f.id === 'home');
  expect(home?.joyUrl).toBeUndefined();
  expect(home?.links).toHaveLength(1);
});
