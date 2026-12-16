import { z } from 'zod';

export const maxSnapshotBytes = 512 * 1024;

export function registryId(url: string) {
  return /^https:\/\/(?:www\.)?myregistry\.com\/wedding-registry\/[\w-]+\/(\d{1,20})\/?(?:[?#].*)?$/.exec(url)?.[1];
}

const photo = /^https:\/\/stmr\.blob\.core\.windows\.net\/users\/ids\d+k\/\d+\/GiftImages\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}_Large\.jpg$/;
const plain = z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u);
const quantity = z.number().int().min(0).max(999);
const product = z.strictObject({
  title: plain,
  store: plain.max(100),
  price: z.number().nonnegative().max(1_000_000).multipleOf(0.01).nullable(),
  desired: quantity.min(1),
  purchased: quantity,
  availability: z.enum(['available', 'unavailable', 'in_store_only', 'unknown']),
  option: plain.optional(),
  imageUrl: z.string().max(300).regex(photo).optional(),
}).refine(row => row.purchased <= row.desired);

const schema = z.strictObject({
  version: z.literal(1),
  registryId: z.string().regex(/^\d{1,20}$/),
  refreshed: z.iso.date(),
  items: z.array(product).min(1).max(500),
});

export type Snapshot = z.infer<typeof schema>;
type Product = Snapshot['items'][number];

export function parseSnapshot(text: string, id: string): Snapshot {
  if (new TextEncoder().encode(text).length > maxSnapshotBytes) throw new Error('File too large');
  // Never propagate a JSON parser message or schema diagnostics containing pasted text.
  let input: unknown;
  try { input = JSON.parse(text); } catch { throw new Error('Invalid JSON'); }
  const checked = schema.safeParse(input);
  if (!checked.success || checked.data.registryId !== id ||
      checked.data.refreshed > new Date().toISOString().slice(0, 10)) throw new Error('Invalid wishlist');
  return checked.data;
}

const labels = { available: 'Available', unavailable: 'Unavailable', in_store_only: 'In store only', unknown: 'Check availability' };
export const statuses = [...Object.values(labels), 'Purchased'];
export function status(row: Product) {
  return row.purchased === row.desired ? 'Purchased' : labels[row.availability];
}

export function selectGifts(items: Product[], search: string, store: string, availability: string, sort: string) {
  const query = search.trim().toLowerCase();
  const rows = items.filter(row => (!store || row.store === store) && (!availability || status(row) === availability)
    && [row.title, row.store, row.option].some(value => value?.toLowerCase().includes(query)));
  if (sort) rows.sort((a, b) => {
    if (a.price === null || b.price === null) return Number(a.price === null) - Number(b.price === null);
    return (sort === 'low' ? 1 : -1) * (a.price - b.price);
  });
  return rows;
}
