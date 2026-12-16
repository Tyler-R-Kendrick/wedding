import { GUEST_GIFTS_ENABLED } from '@/domain/gifts/release';
import type { GiftLinkView } from '@/domain/gifts/service';
import { ExternalHandoffCard } from './ExternalHandoffCard';

export function GiftLinkCard({ link }: { link: GiftLinkView }) {
  if (link.kind === 'registry' && /^(?:www\.)?myregistry\.com$/.test(link.host)) {
    return (
      <article data-private="" className="ph-no-capture mt-5">
        {link.note && <p className="mb-3">{link.note}</p>}
        <a className={GUEST_GIFTS_ENABLED ? 'btn btn--secondary' : 'inline-flex min-h-12 items-center gap-1 underline underline-offset-4'} href={link.url} target="_blank" rel="noopener noreferrer external"
          data-handoff-provider="myregistry" data-record-capability="open_gift_link"
          data-record-input={JSON.stringify({ linkId: link.id })}>
          {GUEST_GIFTS_ENABLED ? 'Open MyRegistry' : 'Preview MyRegistry as a guest'} <span aria-hidden="true">↗</span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </article>
    );
  }
  return <ExternalHandoffCard heading={link.label} handoff={link} note={link.note} placeholder={link.placeholder} recordVia={{ capability: 'open_gift_link', input: { linkId: link.id } }} />;
}
