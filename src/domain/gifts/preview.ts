import type { Principal } from '@/contracts/principal';
import { toGuestHandoff } from '../external/handoff';
import { GUEST_GIFTS_ENABLED } from './release';
import { defaultDisclosure, type GiftLinkView } from './service';
import { detectRegistryProvider } from './setup';

// A local preview never becomes a live registry. At launch use the normal saved links.
export function previewWishlist(principal: Principal): GiftLinkView | undefined {
  if (GUEST_GIFTS_ENABLED || principal.kind !== 'admin' || !principal.roles.has('owner') || !principal.entitlements.has('admin_content')) return;
  const raw = process.env.MYREGISTRY_PREVIEW_URL;
  if (!raw) return;
  const checked = detectRegistryProvider(raw);
  if (!checked.ok || checked.provider !== 'myregistry' || !/^https:\/\/(?:www\.)?myregistry\.com\/wedding-registry\/[\w-]+\/\d+\/?$/.test(checked.url)) return;
  const result = toGuestHandoff({ provider: 'myregistry', label: 'Our wishlist', url: checked.url, opensNewTab: true, disclosure: defaultDisclosure('registry') });
  if (!result.ok) return;
  return { ...result.value, kind: 'registry', origin: 'configured', id: 'preview-wishlist', note: 'MyRegistry may ask for its visitor password.', verifiedAt: null, placeholder: false };
}

export function myRegistryVisitorId(link: GiftLinkView) {
  if (link.kind !== 'registry' || !/^(?:www\.)?myregistry\.com$/.test(link.host)) return;
  if (link.placeholder || (!link.verifiedAt && link.origin !== 'configured')) return;
  return /^https:\/\/(?:www\.)?myregistry\.com\/wedding-registry\/[\w-]+\/(\d{1,20})\/?(?:[?#].*)?$/.exec(link.url)?.[1];
}

// Both the page and click recorder must resolve the same owner-only link. Saved,
// verified entries win over a local preview for the same MyRegistry visitor ID.
export function visibleGiftLinks(principal: Principal, links: GiftLinkView[]): GiftLinkView[] {
  const owner = principal.kind === 'admin' && principal.roles.has('owner') && principal.entitlements.has('admin_content');
  const preview = previewWishlist(principal);
  const seen = new Set<string>();
  return (preview ? [...links, preview] : links).filter(link => {
    if (link.kind !== 'registry' || !/^(?:www\.)?myregistry\.com$/.test(link.host)) return true;
    if (!owner) return false;
    const id = myRegistryVisitorId(link);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
