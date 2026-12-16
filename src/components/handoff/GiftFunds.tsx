import { joyTarget } from '@/domain/gifts/joy';
import type { GiftLinks } from '@/capabilities/list_gift_links';

/** The browser owns selection. Only the provider handles amounts and confirms payment. */
export function GiftFunds({ data }: { data: Pick<GiftLinks, 'copy' | 'funds' | 'rails'> }) {
  const { copy, funds, rails } = data;
  if (!funds.length) return null;
  return (
    <div data-gift-funds="">
      {funds.some(f => joyTarget(f.joyUrl)) ? (
        <p className="measure">Joy contributions open in a new tab. Joy may ask for the wedding password.</p>
      ) : rails.length ? <p className="measure">{copy.fundsIntro}</p> : (
        <p className="measure hint">Preview only. Add a Joy fund link or another way to give in Gifts settings.</p>
      )}
      <ul className="mt-6 grid gap-5 sm:grid-cols-2" role="list">
        {funds.map((f) => (
          <li key={f.id} data-gift-fund={f.id} className="min-w-0 self-start border-t border-primary/20 py-5 [overflow-wrap:anywhere]">
            <h3 id={`gift-fund-${f.id}`} className="text-xl">{f.title}</h3>
            {f.description ? <p className="mt-2 measure">{f.description}</p> : null}
            {f.joyUrl && joyTarget(f.joyUrl) ? (
              <a data-private="" className="ph-no-capture btn btn--secondary mt-4" href={f.joyUrl} target="_blank" rel="noopener noreferrer external">
                Contribute <span aria-hidden="true">↗</span>
                <span className="sr-only"> toward {f.title} on Joy (opens in a new tab)</span>
              </a>
            ) : rails.length > 0 ? (
              <details name="gift-selection" className="pt-4">
                <summary className="btn btn--secondary cursor-pointer">
                  Contribute<span className="sr-only"> toward {f.title}</span>
                </summary>
                <h4 className="mt-5 text-lg">{copy.waysHeading}</h4>
                <p className="mt-2">Please include “{f.title}” in your note or check memo.</p>
                <dl className="mt-4">
                  {rails.map((r) => {
                    const link = f.links.find((l) => l.rail === r.rail);
                    if (r.mode === 'link' && !link) return null;
                    return (
                      <div key={r.rail} data-gift-rail={r.rail} className="border-t border-primary/20 py-4">
                        <dt className="text-lg">{r.displayName}</dt>
                        <dd className="mt-1 measure">
                          {r.instructions ? <p className="whitespace-pre-line">{r.instructions}</p> : null}
                          {r.needsInvitation ? <p>{copy.needsInvitation}</p> : null}
                          {r.recipientName && r.rail !== 'check' ? <p>{copy.confirmName} <strong>{r.recipientName}</strong>.</p> : null}
                          <p className="hint">{r.fee}</p>
                          {r.rail === 'venmo' ? <p className="hint">{copy.venmoPrivacy}</p> : null}
                          {link ? (
                            <a
                              className="btn btn--secondary mt-3"
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer external"
                              data-handoff-provider={link.provider}
                              data-record-capability="open_gift_fund"
                              data-record-input={JSON.stringify({ fundId: f.id, rail: link.rail })}
                            >
                              {link.label} <span aria-hidden="true">↗</span>
                              <span className="sr-only"> toward {f.title} (opens {link.providerDisplayName} in a new tab)</span>
                            </a>
                          ) : null}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </details>
            ) : (
              <a className="inline-flex min-h-12 items-center underline underline-offset-4" href={`/admin/gifts#fund-${f.id}`}>
                Set up contributions <span className="sr-only">for {f.title}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
