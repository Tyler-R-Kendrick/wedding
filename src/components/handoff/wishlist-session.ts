import { parseSnapshot, type Snapshot } from '@/domain/gifts/snapshot';

// Only ciphertext survives a reload. No file contents or search terms go to the server.
const bytes = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const encode = (value: Uint8Array) => btoa(Array.from(value, byte => String.fromCharCode(byte)).join(''));

export async function wishlistSession(secret: string, id: string) {
  const raw = bytes(secret);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const slot = 'wishlist-v1:' + encode(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)));
  return {
    async load() {
      const stored = sessionStorage.getItem(slot);
      if (!stored) return;
      const data = bytes(stored);
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
      return parseSnapshot(new TextDecoder().decode(clear), id);
    },
    async save(snapshot: Snapshot) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new TextEncoder().encode(JSON.stringify(snapshot));
      const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
      const packed = new Uint8Array(12 + encrypted.byteLength);
      packed.set(iv);
      packed.set(new Uint8Array(encrypted), 12);
      sessionStorage.setItem(slot, encode(packed));
    },
    clear() { sessionStorage.removeItem(slot); },
  };
}
