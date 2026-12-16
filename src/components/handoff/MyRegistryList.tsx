'use client';

import { useState } from 'react';

/** No third-party request until the guest chooses to browse. Keep the link even if framing fails. */
export function MyRegistryList({ url, label, note, id }: { url: string; label: string; note: string | null; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <article data-handoff-provider="myregistry" className="mt-5">
      {label.toLowerCase() !== 'our wishlist' && <h3 className="text-xl">{label}</h3>}
      {note ? <p>{note}</p> : null}
      <p className="mt-2 hint">Choose an item on MyRegistry and buy it at the store. If you’ve already bought it, check that it’s marked as purchased on the list.</p>
      <div className="my-4 flex flex-wrap items-center gap-4">
        <button type="button" className="btn btn--secondary" aria-expanded={open} aria-controls={`registry-${id}`} onClick={() => setOpen(!open)}>
          {open ? 'Close wishlist' : 'Browse our wishlist'}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer external" data-handoff-provider="myregistry"
          data-record-capability="open_gift_link" data-record-input={JSON.stringify({ linkId: id })}>
          Open MyRegistry in a new tab
        </a>
      </div>
      <div id={`registry-${id}`}>
        {open && <p className="mb-3 hint">If the list doesn’t load, use the new tab link above.</p>}
        {open ? (
          <iframe title={`MyRegistry — ${label}`} src={url} className="h-[75svh] w-full border-0"
            referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" />
        ) : null}
      </div>
    </article>
  );
}
