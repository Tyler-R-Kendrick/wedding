import { describe, expect, it } from 'vitest';
import { parseSnapshot, registryId, selectGifts, status } from '@/domain/gifts/snapshot';

const gift = { title: 'Bowl', store: 'Kitchen', price: 19.95, desired: 1, purchased: 0, availability: 'available' };
const file = { version: 1, registryId: '123', refreshed: '2025-01-01', items: [gift] };
const parse = (data: unknown) => parseSnapshot(JSON.stringify(data), '123');

describe('owner wishlist', () => {
  it('requires a canonical registry and matching dated file', () => {
    expect(registryId('https://www.myregistry.com/wedding-registry/example/123/')).toBe('123');
    expect(registryId('https://myregistry.com.evil.com/wedding-registry/example/123')).toBeUndefined();
    for (const patch of [{ version: 2 }, { registryId: '456' }, { refreshed: '2099-01-01' }, { refreshed: '2025-02-29' }, { items: [] }]) {
      expect(() => parse({ ...file, ...patch })).toThrow();
    }
    for (const patch of [{ price: -2 }, { price: 0.125 }, { purchased: 2 }, { desired: 1.5 }, { availability: 'yes' }, { note: 'secret' }]) {
      expect(() => parse({ ...file, items: [{ ...gift, ...patch }] })).toThrow();
    }
    expect(() => parseSnapshot('private detail', '123')).toThrow(/^Invalid JSON$/);
  });
  it('allows only exact MyRegistry gift image paths', () => {
    const url = 'https://stmr.blob.core.windows.net/users/ids1k/2/GiftImages/00000000-aaaa-bbbb-cccc-000000000000_Large.jpg';
    const withPhoto = (imageUrl: string) => parse({ ...file, items: [{ ...gift, imageUrl }] });
    expect(withPhoto(url).items[0]?.imageUrl).toBe(url);
    for (const bad of [url + '?q=1', url + '#x', url.replace('stmr.', 'other.'), url.replace('.net/', '.net.evil.test/'),
      url.replace('https:', 'http:'), url.replace('aaaa', 'AAAA'), url.replace('GiftImages', '..'), url.replace('Large', 'Small')]) {
      expect(() => withPhoto(bad)).toThrow();
    }
  });
  it('handles 86 rows and 130 units, options, in-store gifts and missing prices', () => {
    const items = Array.from({ length: 86 }, (_, i) => ({ ...gift, desired: i < 44 ? 2 : 1, purchased: i === 45 ? 1 : 0,
      availability: i < 6 ? 'unavailable' : i === 6 ? 'in_store_only' : 'available',
      option: i === 6 ? 'Linen' : 'Slate', price: i < 5 ? null : i }));
    const rows = parse({ ...file, items }).items;
    expect(rows.reduce((n, r) => n + r.desired, 0)).toBe(130);
    expect(selectGifts(rows, 'linen', 'Kitchen', 'In store only', 'low')).toHaveLength(1);
    expect(selectGifts(rows, '', '', 'Purchased', '')).toHaveLength(1);
    expect(status(rows[45]!)).toBe('Purchased');
    expect(selectGifts(rows, '', '', '', 'high')[0]?.price).toBe(85);
    expect(selectGifts(rows, '', '', '', 'low')[0]?.price).toBe(5);
    for (const sort of ['low', 'high']) expect(selectGifts(rows, '', '', '', sort).at(-1)?.price).toBeNull();
  });
});
