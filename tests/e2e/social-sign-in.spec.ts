import { test, expect } from '@playwright/test';

test.describe('social sign-in (fallback)', () => {
  test('save-the-date page is warm and offers email sign-in', async ({ page }) => {
    const res = await page.goto('/sign-in/pending');
    expect(res?.status()).toBeLessThan(400);
    await expect(page.getByRole('heading', { name: /keep an eye on your save-the-date/i })).toBeVisible();
    const retry = page.getByRole('link', { name: /^Sign in with email( or text)?$/ });
    await expect(retry).toHaveAttribute('href', '/sign-in');
    const offersText = (await retry.innerText()).toLowerCase().includes('or text');
    const providers = page.locator('.auth-other__provider');
    const options = await providers.allTextContents();
    await expect(page.locator('main')).not.toContainText('Prefer Google or Facebook?');
    await retry.click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByLabel('Mobile number', { exact: true })).toHaveCount(offersText ? 1 : 0);
    expect(await providers.allTextContents()).toEqual(options);
  });
});
