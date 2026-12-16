import { MyRegistryList } from './MyRegistryList';
import type { GiftLinkView } from '@/domain/gifts/service';
import { ExternalHandoffCard } from './ExternalHandoffCard';

export function GiftLinkCard({ link, preview = false }: { link: GiftLinkView; preview?: boolean }) {
  if (!preview && link.kind === 'registry' && !link.placeholder && (link.verifiedAt || link.origin === 'configured') && /^https:\/\/(?:www\.)?myregistry\.com\/./i.test(link.url)) {
    return <MyRegistryList url={link.url} label={link.label} note={link.note} id={link.id} />;
  }
  return <ExternalHandoffCard heading={link.label} handoff={link} note={link.note} placeholder={link.placeholder} recordVia={{ capability: 'open_gift_link', input: { linkId: link.id } }} />;
}
