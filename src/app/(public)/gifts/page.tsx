import { OwnerWishlist } from '@/components/handoff/MyRegistryList';
import { ownerWishlistKeys } from '@/domain/gifts/owner-keys';
import { GUEST_GIFTS_ENABLED } from '@/domain/gifts/release';
/*
 * The guest form kit, for `.btn` on the registry links' call to action and `.measure` on the cards
 * (`components/handoff/ExternalHandoffCard`). `(guest)` and `(admin)` import it from their
 * layouts; this route brings it with it rather than pushing the kit onto every public page.
 */
import '@/components/rsvp/recipes.css';
import '@/themes/botanical-deco/guest.css';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { listGiftLinksCapability } from '@/capabilities/list_gift_links';
import { recipes } from '../_recipes';
import { invokeForPage } from '@/components/handoff/server';
import { throughSignIn } from '@/domain/lifecycle/account';
import { requireOpenNow } from '@/app/(guest)/guests/_lib/gate';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Gifts', robots: { index: false, follow: false } };

/** "Help us with our next adventures": explicit provider handoffs, never a checkout. */
export default async function GiftsPage() {
  const { principal, result } = await invokeForPage(listGiftLinksCapability, {});
  // Behind the account menu: an anonymous visitor signs in first and comes straight back here.
  if (principal.kind === 'anonymous') redirect(throughSignIn('/gifts'));
  if (!GUEST_GIFTS_ENABLED && (principal.kind !== 'admin' || !result.ok)) redirect('/guests');
  // Gifts open with the RSVP: before then a typed address goes to the dashboard, like its link.
  await requireOpenNow(principal, 'gifts');
  if (!result.ok) {
    return (
      <main id="main" className="mx-auto w-full max-w-[42rem] px-5 py-10">
        <h1 className="text-3xl">Gifts</h1>
        <p className="mt-4 measure">{result.error.message}</p>
      </main>
    );
  }
  // Swarm G left the same seam comment swarm F did ("the theme engine supplies themed recipes with
  // the same PageData props and replaces these plain server components at integration"). This is
  // that integration: /gifts now renders inside the active design's Shell, with nav and footer,
  // instead of its own bare <main>.
  return <>
    {!GUEST_GIFTS_ENABLED && <aside className="p-3 text-center">Private owner preview · Guests cannot access this page. External links are real.{' '}
      <a href="/admin/gifts" className="underline underline-offset-4">Gifts settings</a></aside>}
    <OwnerWishlist value={ownerWishlistKeys(principal, result.value.data.links)}>
      <recipes.GiftsPage data={result.value.data} />
    </OwnerWishlist>
  </>;
}
