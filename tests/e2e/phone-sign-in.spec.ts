import fc from 'fast-check';
import { expect, test } from '@playwright/test';
import { callCapability, IDS, key } from './helpers/principal';

test.describe('phone sign-in', () => {
  test('SMS code with mock Verify signs a guest in', async ({ page, request }, testInfo) => {
    // One number per project: the projects share a server, and a phone belongs to one guest.
    const local = `555123400${['mobile', 'tablet', 'desktop'].indexOf(testInfo.project.name) + 1}`;
    const phone = `+1${local}`;
    const upsert = await callCapability(
      request,
      'admin_upsert_guest',
      'admin',
      { householdId: IDS.householdA, firstName: 'SMS', lastName: 'Guest', phone, email: `sms-guest-${testInfo.project.name}@example.test` },
      { idempotencyKey: key() },
    );
    expect(upsert.status).toBe(200);
    expect(upsert.body.ok).toBe(true);

    // Text is the default tab of /sign-in, email the other; there is no separate phone page.
    await page.goto('/sign-in?next=%2Fguests');
    const tabs = page.getByRole('navigation', { name: 'How to get your code' });
    await expect(tabs.getByRole('link', { name: 'Text', exact: true })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: 'Email', exact: true }).click();
    await expect(page).toHaveURL(/\/sign-in\?method=email/);
    await expect(page.getByRole('textbox', { name: 'Email address' })).toBeVisible();
    await tabs.getByRole('link', { name: 'Text', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Text', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByLabel('Mobile number').fill(local);
    await page.getByRole('button', { name: 'Text me a code' }).click();
    await expect(page).toHaveURL(/\/claim\/verify/);
    await expect(page.getByRole('link', { name: 'email sign-in' })).toHaveAttribute('href', '/sign-in?method=email&next=%2Fguests');
    await page.locator('#code').fill('000000');
    await expect(page).toHaveURL(/\/guests(\/|$)/, { timeout: 20_000 });
  });

  test('/sign-in/phone does not exist', async ({ request }) => {
    expect((await request.get('/sign-in/phone', { maxRedirects: 0 })).status()).toBe(404);
  });
});

test('email recovery links open the email form and retain the return destination', async ({ page }) => {
  for (const [route, next] of [
    ['/claim/welcome', '/claim/welcome'],
    ['/claim/passkey', '/claim/passkey'],
    ['/step-up?next=%2Frsvp', '/rsvp'],
  ] as const) {
    await page.goto(route);
    await page.getByRole('link', { name: 'Sign in with your email' }).click();
    await expect(page.getByRole('textbox', { name: 'Email address' })).toBeVisible();
    await expect(page.locator('form:has(#email) input[name="next"]')).toHaveValue(next);
  }
});

test('the code request fits on small phones without scrolling', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phone widths only');
  for (const method of ['text', 'email']) {
    await page.goto('/sign-in?method=' + method);
    const button = page.getByRole('button', { name: method === 'email' ? 'Send me a code' : 'Text me a code' });
    await expect(button).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await fc.assert(fc.asyncProperty(fc.integer({ min: 320, max: 430 }), async width => {
      await page.setViewportSize({ width, height: 720 });
      const bounds = await button.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(720);
    }), { seed: 145, numRuns: 12, examples: [[320], [360]] });
  }
});
