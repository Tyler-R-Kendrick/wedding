import type { GiftLinks } from '@/capabilities/list_gift_links';

/** Only offer choices that lead somewhere. A store purchase and a contribution are separate paths. */
export function giftChoices(data: GiftLinks) {
  const registry = data.links.filter((l) => l.kind === 'registry' && !l.placeholder);
  const adventures = data.links.filter((l) => l.kind === 'adventure-fund' && !l.placeholder);
  const giving = data.funds.length > 0 || adventures.length > 0;
  return { registry, adventures, giving, both: giving && registry.length > 0 };
}

export function GiftChoices() {
  return (
    <nav id="gift-choices" aria-label="Ways to give" className="flex flex-wrap items-center gap-x-6 scroll-mt-24">
      <a className="inline-flex min-h-12 items-center underline underline-offset-4" href="#gifts-adventures">Contribute to our plans</a>
      <a className="inline-flex min-h-12 items-center underline underline-offset-4" href="#gifts-registry">Shop our wishlist</a>
    </nav>
  );
}

export function GiftReturn() {
  return <a className="inline-flex min-h-12 items-center underline underline-offset-4" href="#gift-choices">Back to gift choices</a>;
}
