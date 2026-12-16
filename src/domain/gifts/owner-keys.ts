import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import type { Principal } from '@/contracts/principal';
import type { GiftLinkView } from './service';
import { registryId } from './snapshot';

// Without an auth secret, restarting the development server ends the preview.
const local = globalThis as typeof globalThis & { __wishlistSecret?: Buffer };

// Only the dynamic owner pages issue keys. Keep these out of shared capability responses
// even if the rest of Gifts is later released to guests.
export function ownerWishlistKeys(principal: Principal, links: GiftLinkView[]): Record<string, string> {
  const keys: Record<string, string> = {};
  if (principal.kind !== 'admin' || !principal.roles.has('owner') ||
      !principal.entitlements.has('admin_content') || !principal.sessionId) return keys;
  for (const link of links) {
    const id = registryId(link.url);
    if (!id || link.kind !== 'registry' || link.placeholder || !(link.verifiedAt || link.origin === 'configured')) continue;
    const secret = process.env.BETTER_AUTH_SECRET || (local.__wishlistSecret ??= randomBytes(32));
    keys[id] = createHmac('sha256', secret)
      .update(JSON.stringify(['wishlist-v1', principal.adminId, principal.sessionId, id])).digest('base64');
  }
  return keys;
}
