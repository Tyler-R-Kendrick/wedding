import fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import SignIn from '@/app/(auth)/sign-in/page';
import Recovery from '@/app/(auth)/sign-in/save-the-date/page';
import Verify from '@/app/(auth)/claim/verify/page';
import StepUp from '@/app/(auth)/step-up/page';
import { readChallengeCookie } from '@/app/(auth)/_lib/challenge-cookie';
import { configuredSocialProviders } from '@/domain/identity/social/providers';
import { isPhoneSignInAvailable } from '@/lib/phone-sign-in';

vi.mock('@/app/(auth)/_lib/actions', () => ({ sendPhoneSignInCode: vi.fn(), sendSignInCode: vi.fn(), verifyCode: vi.fn() }));
vi.mock('@/app/(auth)/_lib/invoke', () => ({ currentPrincipal: async () => ({ kind: 'anonymous' }) }));
vi.mock('@/app/(auth)/_lib/challenge-cookie', () => ({ readChallengeCookie: vi.fn(), readVerified: async () => null }));
vi.mock('@/lib/phone-sign-in', () => ({ isPhoneSignInAvailable: vi.fn() }));
vi.mock('@/domain/identity/social/providers', () => ({ configuredSocialProviders: vi.fn() }));

// Use the real pages and their rendered form controls, including the no-script links.
async function page(component: typeof SignIn, params: Record<string, string>) {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(await component({ searchParams: Promise.resolve(params) }));
  return root;
}

const destination = fc.tuple(
  fc.constantFrom('/rsvp', '/guests/travel', '/trip', '/guests/ask-us'),
  fc.string({ maxLength: 20 }).filter(s => !s.includes('..')),
).map(([path, query]) => path + '?q=' + encodeURIComponent(query) + '&from=invite');
const runs = { seed: 145, numRuns: 40 };

it('keeps the original destination through SMS fallback, email recovery and both sign-in tabs', async () => {
  vi.mocked(isPhoneSignInAvailable).mockResolvedValue(true);
  vi.mocked(configuredSocialProviders).mockReturnValue([]);
  await fc.assert(fc.asyncProperty(destination, async next => {
    const back = '/sign-in?method=text&next=' + encodeURIComponent(next);
    vi.mocked(readChallengeCookie).mockResolvedValue({ kind: 'phone_sign_in', c: 'fixture', back });
    const verify = await page(Verify, {});
    const step = await page(StepUp, { next });
    for (const root of [verify, step]) {
      const link = [...root.querySelectorAll('a')].find(a => /email sign-in|sign in with your email/i.test(a.textContent));
      const url = new URL(link!.href);
      expect(url.pathname).toBe('/sign-in');
      expect(url.searchParams.get('method')).toBe('email');
      expect(url.searchParams.get('next')).toBe(next);
    }
    const email = await page(SignIn, { next, method: 'email' });
    expect(email.querySelector('input[type=email]')).toBeTruthy();
    expect(email.querySelector('input[name=next]')?.getAttribute('value')).toBe(next);
    const tabs = email.querySelectorAll<HTMLAnchorElement>('nav a');
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) expect(new URL(tab.href).searchParams.get('next')).toBe(next);
  }), runs);
});

it('offers exactly the enabled providers on both recovery and sign-in pages', async () => {
  await fc.assert(fc.asyncProperty(destination, fc.boolean(), fc.subarray(['google', 'facebook'] as const), async (next, sms, providers) => {
    vi.mocked(isPhoneSignInAvailable).mockResolvedValue(sms);
    vi.mocked(configuredSocialProviders).mockReturnValue(providers);
    const signIn = await page(SignIn, { next });
    const recovery = await page(Recovery, { next });
    expect(!!signIn.querySelector('input[type=tel]')).toBe(sms);
    expect(recovery.querySelector('.auth-button-primary')?.textContent).toBe(sms ? 'Sign in with email or text' : 'Sign in with email');
    for (const root of [signIn, recovery]) {
      const links = [...root.querySelectorAll<HTMLAnchorElement>('.auth-other__provider')];
      expect(links.map(link => new URL(link.href).pathname)).toEqual(providers.map(id => '/api/auth/social/' + id + '/start'));
      for (const link of links) expect(new URL(link.href).searchParams.get('next')).toBe(next);
    }
  }), runs);
});

it('never gives code entry instructions for a missing or unrelated challenge', async () => {
  await fc.assert(fc.asyncProperty(fc.constantFrom(null, 'step_up' as const, 'change_email' as const), fc.string(), async (kind, error) => {
    vi.mocked(readChallengeCookie).mockResolvedValue(kind ? { kind, c: 'fixture' } : null);
    const root = await page(Verify, { error });
    expect(root.querySelectorAll('a[href="/sign-in"]')).toHaveLength(1);
    expect(root.querySelector('input[name=code]')).toBeNull();
    expect(root.textContent).not.toMatch(/check your (email|phone)|check spam|enter your six-digit code/i);
  }), runs);
});
