import type { Principal } from '@/contracts/principal';

// Match the raw visitor URL. Parsing and rebuilding it could silently accept another
// host, normalized path, repeated parameter or a fragment containing private data.
const target = /^https:\/\/withjoy\.com\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\/registry\?pid=([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[1-8][a-fA-F0-9]{3}-[89aAbB][a-fA-F0-9]{3}-[a-fA-F0-9]{12})$/;

export function joyTarget(url: string | null | undefined) {
  return url && url.length <= 256 ? target.exec(url)?.[1]?.toLowerCase() : undefined;
}

export function ownsGifts(principal: Principal) {
  return principal.kind === 'admin' && principal.roles.has('owner') && principal.entitlements.has('admin_content');
}
