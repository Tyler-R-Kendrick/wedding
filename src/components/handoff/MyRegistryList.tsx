'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { maxSnapshotBytes, parseSnapshot, registryId, selectGifts, status, statuses, type Snapshot } from '@/domain/gifts/snapshot';
import { wishlistSession } from './wishlist-session';

const Keys = createContext<Record<string, string>>({});
export function OwnerWishlist({ value, children }: { value: Record<string, string>; children: React.ReactNode }) {
  return <Keys.Provider value={value}>{children}</Keys.Provider>;
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const field = 'block w-full min-w-0 min-h-12 border bg-transparent px-2';

function Products({ snapshot }: { snapshot: Snapshot }) {
  const [query, search] = useState('');
  const [store, filterStore] = useState('');
  const [available, filterStatus] = useState('');
  const [order, sort] = useState('');
  const [images, showImages] = useState(false);
  const { items, refreshed } = snapshot;
  const stores = [...new Set(items.map(item => item.store))].sort();
  const rows = selectGifts(items, query, store, available, order);
  return <>
    <p className="my-3">Updated <time dateTime={refreshed}>{new Date(refreshed).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })}</time>
      {' · '}{items.length} products · {items.reduce((sum, row) => sum + row.desired, 0)} requested</p>
    <p className="hint">This copy doesn’t update automatically. Check MyRegistry before buying.</p>
    <div className="my-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
      <label>Search gifts<input type="search" autoComplete="off" spellCheck={false} className={field} value={query} onChange={e => search(e.target.value)} /></label>
      <label>Store<select className={field} value={store} onChange={e => filterStore(e.target.value)}>
        <option value="">All stores</option>{stores.map(s => <option key={s}>{s}</option>)}
      </select></label>
      <label>Availability<select className={field} value={available} onChange={e => filterStatus(e.target.value)}>
        <option value="">All gifts</option>{statuses.map(s => <option key={s}>{s}</option>)}
      </select></label>
      <label>Sort by<select className={field} value={order} onChange={e => sort(e.target.value)}>
        <option value="">Registry order</option><option value="low">Lowest price first</option><option value="high">Highest price first</option>
      </select></label>
    </div>
    {items.some(row => row.imageUrl) && <label className="flex min-h-12 items-center gap-2">
      <input type="checkbox" checked={images} onChange={e => showImages(e.target.checked)} /> Show gift photos
    </label>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status">{rows.length ? `${rows.length} of ${items.length} products` : 'No matching gifts.'}</p>
      {(query || store || available || order) && <button type="button" className="min-h-12 underline" onClick={() => {
        search(''); filterStore(''); filterStatus(''); sort('');
      }}>Reset filters</button>}
    </div>
    <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-5">
      {rows.map(item => <article key={items.indexOf(item)} className="min-w-0 border-t py-3 [overflow-wrap:anywhere]">
        {/* eslint-disable-next-line @next/next/no-img-element -- private URLs must never pass through the image optimizer */}
        {images && item.imageUrl && <img alt="" loading="lazy" referrerPolicy="no-referrer"
          className="mb-2 h-40 w-full object-contain" src={item.imageUrl} onError={e => { e.currentTarget.hidden = true; }} />}
        <p className="hint">{item.store}</p>
        <h4 className="text-xl">{item.title}</h4>
        <p>{item.price === null ? 'Price unknown' : usd.format(item.price)} · {status(item)}</p>
        <details>
          <summary className="min-h-12 cursor-pointer py-2 underline">Details<span className="sr-only"> for {item.title}</span></summary>
          {item.option && <p>{item.option}</p>}
          <p>{item.desired} requested · {item.purchased} purchased</p>
        </details>
      </article>)}
    </div>
  </>;
}

function download(data: Snapshot, filename: string) {
  const a = document.createElement('a');
  a.download = filename;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PrivateList({ id, secret }: { id: string; secret: string }) {
  const paste = useRef<HTMLTextAreaElement>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [revision, increment] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let active = true;
    wishlistSession(secret, id).then(session => session.load()).then(data => {
      if (active) setSnapshot(data);
    }).catch(() => {
      if (active) setError('Couldn’t restore this tab’s copy. Try loading the list again.');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [secret, id]);

  async function replace(source: File | string | null) {
    if (paste.current) paste.current.value = '';
    setBusy(true);
    setError('');
    try {
      const session = await wishlistSession(secret, id);
      if (source === null) {
        session.clear();
        setSnapshot(undefined);
        return;
      }
      if (typeof source !== 'string' && source.size > maxSnapshotBytes) throw new Error('Oversize');
      const data = parseSnapshot(typeof source === 'string' ? source : await source.text(), id);
      await session.save(data);
      increment(n => n + 1);
      setSnapshot(data);
      setOpen(true);
    } catch {
      setError('Couldn’t change the list. Check the registry ID, date and JSON format (512 KB maximum) and allow tab storage.');
    } finally { setBusy(false); }
  }

  function template() {
    download({ version: 1, registryId: id, refreshed: new Date().toISOString().slice(0, 10),
      items: [{ title: 'Example bowl', store: 'Example store', price: 20, desired: 2, purchased: 0, availability: 'available', option: 'Blue' }] },
    'wishlist-template.json');
  }
  return <div className="my-4" aria-busy={busy}>
    <p>Private owner copy · Only in this tab while signed in. Nothing is uploaded.</p>
    <details>
      <summary className="min-h-12 cursor-pointer py-2 underline">How to prepare the list</summary>
      <p>Replace the example with one row per gift and set the date you checked the list. Use dollar prices or null, and available, unavailable, in_store_only or unknown. Leave out personal notes.</p>
      <button type="button" className="min-h-12 underline" onClick={template}>Download JSON template</button>
    </details>
    <label>Paste wishlist JSON
      <textarea className={field} rows={3} ref={paste} autoComplete="off" spellCheck={false} autoCapitalize="off" disabled={busy} />
    </label>
    <button type="button" className="btn btn--secondary my-3" disabled={busy}
      onClick={() => void replace(paste.current?.value ?? '')}>Load pasted wishlist</button>
    <label className="block">Or load a JSON file
      <input className="block min-h-12 w-full max-w-full py-2" type="file" accept=".json,application/json" disabled={busy}
        onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void replace(file); }} />
    </label>
    {error && <p role="alert">{error}</p>}
    {snapshot && <>
      <p className="hint">Loading again replaces this copy. Keep any downloaded file private.</p>
      <div className="my-3 flex flex-wrap items-center gap-4">
        <button type="button" className="btn btn--secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close wishlist' : 'Browse our wishlist'}
        </button>
        <button type="button" className="min-h-12 underline" disabled={busy} onClick={() => download(snapshot, 'private-wishlist.json')}>Download wishlist JSON</button>
        <button type="button" className="min-h-12 underline" disabled={busy} onClick={() => void replace(null)}>Clear tab copy</button>
      </div>
      {open && <Products key={revision} snapshot={snapshot} />}
    </>}
  </div>;
}

export function MyRegistryList({ url, label, note, id }: { url: string; label: string; note: string | null; id: string }) {
  const keys = useContext(Keys);
  const registry = registryId(url);
  const secret = registry && keys[registry];
  return (
    <article data-private="" className="ph-no-capture mt-5">
      {label.toLowerCase() !== 'our wishlist' && <h3 className="text-xl">{label}</h3>}
      {note && <p>{note}</p>}
      {registry && secret && <PrivateList key={secret} secret={secret} id={registry} />}
      <a href={url} target="_blank" rel="noopener noreferrer external" data-handoff-provider="myregistry"
        data-record-capability="open_gift_link" data-record-input={JSON.stringify({ linkId: id })}>
        Open MyRegistry in a new tab to verify purchases
      </a>
    </article>
  );
}
