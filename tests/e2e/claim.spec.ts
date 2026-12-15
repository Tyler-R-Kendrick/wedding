import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { cap, forwardedFor, readOtp, seedFixtures } from '../security/helpers';

test.use({ extraHTTPHeaders: forwardedFor('claim-' + String(Date.now())) });

test.describe('claim journey', () => {
  test('invite -> pick -> code from the dev inbox -> session -> passkey enrollment -> passkey step-up', async ({ page, request }) => {
    const f = await seedFixtures(request);
    await page.goto(`/invite/${f.invitations.ruiz!.token}`);
    await expect(page.getByText('We found your invitation')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ana Ruiz & Guest');
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

    await page.locator(`input[name="guestId"][value="${f.guests.ana}"]`).check();
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page).toHaveURL(/\/claim\/verify/);
    await expect(page.locator('body')).toContainText('a•••@e•••.test');
    const codeInput = page.getByRole('textbox', { name: 'Six-digit code' });
    expect(await codeInput.evaluate((el) => getComputedStyle(el).fontSize)).not.toBe('16px');
    expect(Number.parseFloat(await codeInput.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
    await codeInput.fill(await readOtp(request, f.emails.ana!));
    // The form sends itself at the sixth digit; its button is locked while the code is checked.
    await expect(page).toHaveURL(/\/claim\/welcome/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, Ana');
    await expect(page.locator('body')).toContainText('you manage the RSVP');

    const cookie = (await page.context().cookies()).find((c) => c.name.endsWith('session_token'))!;
    const mine = await cap(request, 'get_my_invitation', {}, { cookie: `${cookie.name}=${cookie.value}` });
    expect(mine.status()).toBe(200);
    expect((await mine.json()).data.you.displayName).toBe('Ana Ruiz');

    // Passkey enrollment through a CDP virtual authenticator (platform, resident key, user verified).
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await page.getByTestId('passkey-add').click();
    await expect(page.getByTestId('passkey-done')).toBeVisible({ timeout: 15_000 });
    const creds = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
    expect(creds.credentials.length).toBe(1);

    // Step-up with the passkey rotates the session and lands back on the target page.
    await page.goto('/step-up?next=%2Fclaim%2Fwelcome');
    await page.getByTestId('stepup-passkey').click();
    await expect(page).toHaveURL(/\/claim\/welcome/, { timeout: 15_000 });
    const rotated = (await page.context().cookies()).find((c) => c.name.endsWith('session_token'))!;
    expect(rotated.value).not.toBe(cookie.value);
    expect((await cap(request, 'get_my_invitation', {}, { cookie: `${cookie.name}=${cookie.value}` })).status()).toBe(401);
    // A *valid* rotated session on the JSON door still cannot register a passkey: there is no cookie
    // transport there, so the capability refuses with 422. The origin must be the site's own, or the
    // same-origin check rejects the request first and this asserts 401 instead — which is what a
    // hardcoded origin here used to do on every port but one.
    expect((await cap(request, 'register_passkey', { step: 'list' }, { cookie: `${rotated.name}=${rotated.value}` })).status()).toBe(422);

    // Every header's "Sign in" sends signed-in guests to the portal (or honours `next`).
    await page.goto('/sign-in');
    await expect(page).toHaveURL(/\/guests(\/|$)/);
    await page.goto('/sign-in?next=%2Frsvp');
    await expect(page).toHaveURL(/\/rsvp(\/|$)/);

    // Sign out ends the session.
    await page.goto('/sign-out');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect((await cap(request, 'get_my_invitation', {}, { cookie: `${rotated.name}=${rotated.value}` })).status()).toBe(401);
  });

  test('an administrator who is not a guest signs in through the guest form and lands in the console', async ({ page, request }) => {
    // The fixture admin holds the owner role and has no guest record — the couple on production.
    // The guest form used to answer "we sent a code" and send nothing to such an address.
    const f = await seedFixtures(request);
    await page.goto('/sign-in?method=email');
    await page.getByRole('textbox', { name: 'Email address' }).fill(f.emails.admin!);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page).toHaveURL(/\/claim\/verify/);
    await page.getByRole('textbox', { name: 'Six-digit code' }).fill(await readOtp(request, f.emails.admin!));
    // The form sends itself at the sixth digit; its button is locked while the code is checked.
    await expect(page).toHaveURL(/\/admin(\/|$)/);
  });

  test('a code submitted twice lands where the first submit did, not on "that code has expired"', async ({ page, request }) => {
    // Production, 2026-09-27: the same code form was posted at 18:36:20 and again at 18:36:27 (a second
    // tap, or one-time-code autofill submitting beside the button). The first signed the admin in and
    // cleared the challenge; the second found no challenge and redirected to ?error=expired — and,
    // running after the first, its redirect was the one the browser kept.
    const f = await seedFixtures(request);
    await page.goto('/sign-in?method=email');
    await page.getByRole('textbox', { name: 'Email address' }).fill(f.emails.admin!);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page).toHaveURL(/\/claim\/verify/);
    await page.getByRole('textbox', { name: 'Six-digit code' }).fill(await readOtp(request, f.emails.admin!));
    await page.locator('form:has(input[name="code"])').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await expect(page).toHaveURL(/\/admin(\/|$)/);
    await page.waitForLoadState('networkidle');
    await expect(page).not.toHaveURL(/error=/);
    // And the code page itself, revisited (Back, a refresh), sends a signed-in visitor on rather than asking again.
    await page.goto('/claim/verify');
    await expect(page).toHaveURL(/\/admin(\/|$)/);
  });

  test('no-email grandparent is claimed through the manager; shared inbox spouse switches with "not you"', async ({ page, request }) => {
    const f = await seedFixtures(request);
    await page.goto(`/invite/${f.invitations.fitzgerald!.token}`);
    await expect(page.locator(`input[name="guestId"][value="${f.guests.nora}"]`)).toBeDisabled();
    await page.locator(`input[name="guestId"][value="${f.guests.ruth}"]`).check();
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page.locator('body')).toContainText('Sara Fitzgerald’s email');
    await page.getByRole('textbox', { name: 'Six-digit code' }).fill(await readOtp(request, f.emails.shared!));
    // The form sends itself at the sixth digit; its button is locked while the code is checked.
    // This asserted 'Welcome, Sara' — the manager whose inbox took the code — after the reader had
    // just picked Ruth one screen earlier. That is the defect this branch fixes, so the assertion
    // changes deliberately: the heading names the person who was picked, and the lede has to say
    // whose session it actually is, or the greeting is a bare name that could be either of them.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, Ruth');
    await expect(page.locator('body')).toContainText('Ruth Fitzgerald');
    await expect(page.locator('body')).toContainText('Sara Fitzgerald');
    await page.getByRole('button', { name: 'I’m Tyler' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, Tyler');
  });
});

test('verification without a pending code offers a single restart action', async ({ page }) => {
  await page.goto('/claim/verify');
  await expect(page.getByRole('heading', { name: 'Request a new code' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/check your email|check spam|enter your six-digit code/i);
  await page.getByRole('link', { name: 'Start again' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
