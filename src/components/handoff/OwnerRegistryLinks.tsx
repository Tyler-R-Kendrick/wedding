import 'server-only';
import type { GiftLinks } from '@/capabilities/list_gift_links';
import type { Principal } from '@/contracts/principal';
import { joyTarget, ownsGifts } from '@/domain/gifts/joy';
import { myRegistryVisitorId } from '@/domain/gifts/preview';
import { GUEST_GIFTS_ENABLED } from '@/domain/gifts/release';

export function OwnerRegistryLinks({ principal, data }: {
  principal: Principal;
  data: Pick<GiftLinks, 'links' | 'funds'>;
}) {
  if (GUEST_GIFTS_ENABLED || !ownsGifts(principal)) return null;

  const events = new Set<string>();
  for (const { joyUrl } of data.funds) {
    if (joyUrl && joyTarget(joyUrl)) events.add(new URL(joyUrl).pathname.slice(1, -'/registry'.length));
  }
  const actions = Array.from(events, slug => ({
    href: `https://withjoy.com/${slug}/edit/registry/manage`,
    label: events.size === 1 ? 'Manage Joy funds' : `Manage Joy funds for ${slug}`,
  }));
  if (data.links.some(myRegistryVisitorId)) {
    actions.push({ href: 'https://www.myregistry.com/us/en/login/', label: 'Manage MyRegistry' });
  }
  if (!actions.length) return null;

  return (
    <nav aria-label="Registry owner access" data-private="" className="ph-no-capture px-4 py-5 text-center">
      <p>On a new device, sign in with your registry account. You don’t need the guest password to manage your list.</p>
      <div className="mt-3 flex flex-wrap justify-center gap-3">
        {actions.map(({ href, label }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer external" className="btn btn--primary">
            {label} <span aria-hidden="true">↗</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ))}
      </div>
    </nav>
  );
}
