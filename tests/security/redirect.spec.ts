import { test, expect } from '@playwright/test';
import { BASE_URL, principalHeaders } from '../e2e/helpers/principal';

/*
 * Principals come from identity's test-principal injector rather than swarm G's
 * `wedding-dev-principal` cookie, which is deleted at this integration. The allowlist case below
 * also loses its `test.skip`: it asserts 422 specifically — a validation rejection, not an
 * authorization one — so it was written well enough to fail rather than pass on an unauthenticated
 * call, but behind the skip it simply did not run.
 */
const headers = (name?: 'A1' | 'admin') => ({ ...(name ? principalHeaders(name) : {}), origin: BASE_URL, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' });
const PARTNER_HOSTS = /(^|\.)(uber\.com|zola\.com|theknot\.com|withjoy\.com|google\.com|apple\.com|opentable\.com|resy\.com|chicagoathletichotel\.com|hyatt\.com)$/;
const EVIL = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://www.zola.com/', 'https://evil.example/', 'https://zola.com.evil.example/', 'https://www.google.com/search?q=x', 'https://user:pw@www.zola.com/', '//evil.example/'];

/** Open-redirect: every outbound link a guest can obtain is https on an allowlisted host; nothing an admin (or a tampered row) enters can change that. */
test.describe('redirect allowlist', () => {
  /*
   * There are no built-in gift links any more: the registry provider is unchosen, so the mocks
   * offer nothing rather than naming one (brief §2). A case that needs a real link configures its
   * own and deactivates it again, so the public page other specs assert stays in its pending state.
   */
  const withGiftLink = async (request: import('@playwright/test').APIRequestContext, id: string, body: (linkId: string) => Promise<void>) => {
    const put = async (active: boolean, key: string) =>
      request.post('/api/capabilities/admin_upsert_gift_link', {
        headers: headers('admin'),
        // A different provider from the one the /gifts page spec configures, so a row that is
        // briefly active here can never be mistaken for that one by a concurrent worker.
        data: { input: { id, kind: 'registry', provider: 'withjoy', label: 'Our registry on Joy', url: 'https://www.withjoy.com/sara-and-tyler', active }, idempotencyKey: key },
      });
    const created = await put(true, `redir-on-${id}`);
    expect(created.status(), await created.text()).toBe(200);
    try {
      await body(id);
    } finally {
      await put(false, `redir-off-${id}`);
    }
  };

  test('handoff capabilities only ever return partner hosts, and unknown ids never leak a URL', async ({ request }) => {
    // The registry is owner-only. Keep checking the actual handoff for owners and refusal for guests.
    const guestList = await request.post('/api/capabilities/list_gift_links', { headers: headers('A1'), data: { input: {} } });
    expect(guestList.status()).toBe(403);
    expect(await guestList.text()).not.toMatch(/https?:\/\//);
    for (const name of ['list_gift_links', 'get_reservation_options']) {
      const res = await request.post(`/api/capabilities/${name}`, { headers: headers(name === 'list_gift_links' ? 'admin' : 'A1'), data: { input: {} } });
      expect(res.status()).toBe(200);
      const text = await res.text();
      for (const m of text.matchAll(/"url":"([^"]+)"/g)) {
        const url = m[1]!;
        if (url.startsWith('/')) continue; // internal citation routes
        expect(url.startsWith('https://'), url).toBe(true);
        expect(new URL(url).hostname, url).toMatch(PARTNER_HOSTS);
      }
    }
    await withGiftLink(request, `redir-hosts-${Date.now()}`, async (linkId) => {
      const denied = await request.post('/api/capabilities/open_gift_link', { headers: headers('A1'), data: { input: { linkId } } });
      expect(denied.status()).toBe(403);
      expect(await denied.text()).not.toMatch(/https?:\/\//);
      const gift = await request.post('/api/capabilities/open_gift_link', { headers: headers('admin'), data: { input: { linkId } } });
      expect(gift.status()).toBe(200);
      expect(new URL((await gift.json()).handoffUrl).hostname).toMatch(PARTNER_HOSTS);
    });
    for (const linkId of ['nope', '../../etc/passwd', 'javascript:alert(1)', 'https://evil.example']) {
      const res = await request.post('/api/capabilities/open_gift_link', { headers: headers('admin'), data: { input: { linkId } } });
      expect([404, 422], linkId).toContain(res.status());
      expect(await res.text()).not.toContain('evil');
    }
    const unavailable = await request.post('/api/capabilities/open_reservation_link', { headers: headers('A1'), data: { input: { venueId: 'placeholder-restaurant' } } });
    expect(unavailable.status()).toBe(200);
    const body = await unavailable.json();
    expect(body.handoffUrl).toBeUndefined();
    expect(body.data.rung).toBe('unavailable');
    // Reservation hand-offs are a guest's. Signed out, neither the options nor a link is given:
    // the caller is refused before any venue id is looked at, known or not.
    for (const [name, input] of [
      ['get_reservation_options', {}],
      ['open_reservation_link', { venueId: 'placeholder-restaurant' }],
      ['open_reservation_link', { venueId: 'nope' }],
      ['open_booking_link', {}],
    ] as const) {
      const res = await request.post(`/api/capabilities/${name}`, { headers: headers(), data: { input } });
      expect(res.status(), name).toBe(401);
      const refused = await res.json();
      expect(refused.error.code, name).toBe('unauthenticated');
      expect(refused.handoffUrl, name).toBeUndefined();
      expect(JSON.stringify(refused), name).not.toMatch(/https?:\/\//);
    }
  });

  test('the capability route never redirects', async ({ request }) => {
    await withGiftLink(request, `redir-noredirect-${Date.now()}`, async (linkId) => {
      const res = await request.post('/api/capabilities/open_gift_link', { headers: headers('admin'), data: { input: { linkId } }, maxRedirects: 0 });
      expect(res.status()).toBe(200);
      expect(res.headers()['location']).toBeUndefined();
    });
  });

  test('admin-entered links must pass the allowlist (javascript:, data:, http, foreign and lookalike hosts are rejected)', async ({ request }) => {
    const stamp = Date.now();
    for (const [i, url] of EVIL.entries()) {
      const gift = await request.post('/api/capabilities/admin_upsert_gift_link', { headers: headers('admin'), data: { input: { id: `evil-${stamp}`, kind: 'registry', provider: 'custom', label: 'x', url }, idempotencyKey: `redir-g-${stamp}-${i}` } });
      expect(gift.status(), url).toBe(422);
      const venue = await request.post('/api/capabilities/admin_upsert_reservation_venue', { headers: headers('admin'), data: { input: { id: `evil-${stamp}`, name: 'x', url }, idempotencyKey: `redir-v-${stamp}-${i}` } });
      expect(venue.status(), url).toBe(422);
    }
    const list = await request.post('/api/capabilities/list_gift_links', { headers: headers('admin'), data: { input: {} } });
    expect(list.status()).toBe(200);
    expect(await list.text()).not.toContain('evil');
    // And nobody signed out gets the list at all.
    expect((await request.post('/api/capabilities/list_gift_links', { headers: headers(), data: { input: {} } })).status()).toBe(401);
    const guestAttempt = await request.post('/api/capabilities/admin_upsert_gift_link', { headers: headers('A1'), data: { input: { id: `g-${stamp}`, kind: 'registry', provider: 'zola', label: 'x', url: 'https://www.zola.com/' }, idempotencyKey: `redir-guest-${stamp}` } });
    expect(guestAttempt.status()).toBe(403);
  });
});
