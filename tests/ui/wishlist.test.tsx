import { webcrypto } from 'node:crypto';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MyRegistryList, OwnerWishlist } from '@/components/handoff/MyRegistryList';
import { describeElement } from '@/lib/diagnostics/recorder';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

const preview = (key: string) => <OwnerWishlist value={{ '123': btoa(key.repeat(32)) }}>
  <MyRegistryList url="https://www.myregistry.com/wedding-registry/example/123" label="Our wishlist" note={null} id="example" />
</OwnerWishlist>;
const ready = async () => waitFor(() => expect((screen.getByLabelText('Paste wishlist JSON') as HTMLTextAreaElement).disabled).toBe(false));
const data = (registryId: string) => JSON.stringify({ version: 1, registryId, refreshed: '2025-01-01',
  items: [{ title: 'Sample dish', store: 'Example', price: null, desired: 3, purchased: 2, availability: 'in_store_only',
    imageUrl: 'https://stmr.blob.core.windows.net/users/ids1k/2/GiftImages/00000000-aaaa-bbbb-cccc-000000000000_Large.jpg' }] });

it('clears paste, keeps encrypted owner data and rejects a mismatched replacement', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const { rerender } = render(preview('a'));
  await ready();
  const textarea = screen.getByLabelText('Paste wishlist JSON') as HTMLTextAreaElement;
  expect(textarea.closest('[data-private].ph-no-capture')).toBeTruthy();
  expect(textarea.form).toBeNull();
  const paste = (id: string) => {
    fireEvent.change(textarea, { target: { value: data(id) } });
    fireEvent.click(screen.getByRole('button', { name: 'Load pasted wishlist' }));
    expect(textarea.value).toBe('');
  };
  paste('123');
  await screen.findByText('Sample dish');
  expect(screen.getByText('Price unknown · In store only')).toBeTruthy();
  expect(sessionStorage.length).toBe(1);
  expect(JSON.stringify(sessionStorage)).not.toContain('Sample dish');
  expect(document.querySelector('img')).toBeNull();
  fireEvent.click(screen.getByLabelText('Show gift photos'));
  const img = document.querySelector('img')!;
  expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(img.getAttribute('loading')).toBe('lazy');
  expect(img.hasAttribute('crossorigin')).toBe(false);
  expect(describeElement(img)).toBe('private');
  paste('124');
  await screen.findByRole('alert');
  expect(screen.getByText('Sample dish')).toBeTruthy();
  rerender(preview('b'));
  await ready();
  expect(screen.queryByText('Sample dish')).toBeNull();
  rerender(preview('a'));
  await screen.findByText('Sample dish');
  fireEvent.click(screen.getByText('Clear tab copy'));
  await ready();
  expect(sessionStorage.length).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});

it('checks file imports against the same registry', async () => {
  vi.stubGlobal('crypto', webcrypto);
  render(preview('a'));
  await ready();
  const load = (id: string) => fireEvent.change(screen.getByLabelText('Or load a JSON file'),
    { target: { files: [{ size: 300, text: async () => data(id) }] } });
  load('456');
  await screen.findByRole('alert');
  expect(sessionStorage.length).toBe(0);
  load('123');
  await screen.findByText('Sample dish');
});
