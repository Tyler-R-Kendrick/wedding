import type { Metadata } from 'next';
import { isPhoneSignInAvailable } from '@/lib/phone-sign-in';
import { OtherSignInMethods } from '../_components/OtherSignInMethods';
import Link from 'next/link';
import { isSafeReturnPath } from '@/domain/identity/routes';
import { Actions, AuthShell, Notice } from '../../_components/kit';
import { SAVE_THE_DATE_COPY } from '../../_lib/guest-auth-copy';
import { SignInHelp } from '../../_components/SignInHelp';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Save the date', robots: { index: false, follow: false } };

/**
 * Neutral landing after social sign-in cannot bind, and for other non-session outcomes that
 * should not read as rejection. No `error` query param — not an error state.
 */
export default async function SaveTheDatePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const texting = await isPhoneSignInAvailable();
  const sp = await searchParams;
  const next = isSafeReturnPath(sp.next) ? sp.next : undefined;
  const signInHref = next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in';

  return (
    <AuthShell eyebrow={SAVE_THE_DATE_COPY.eyebrow} title={SAVE_THE_DATE_COPY.title} lede={<p>{SAVE_THE_DATE_COPY.body}</p>}>
      <Notice tone="info" title="What to do next">
        <p>
          {texting ? SAVE_THE_DATE_COPY.tryAgain : SAVE_THE_DATE_COPY.tryEmail} <SignInHelp lead="Still having trouble, or want to use a different one?" />
        </p>
      </Notice>
      <Actions>
        <Link className="auth-button auth-button-primary" href={signInHref}>
          {texting ? 'Sign in with email or text' : 'Sign in with email'}
        </Link>
      </Actions>
      <OtherSignInMethods next={next} />
    </AuthShell>
  );
}
