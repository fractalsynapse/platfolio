import type { components } from '@platfolio/api-contract/product-types';
import { kindLabel } from '@platfolio/ui/components/catalog.ts';

type Listing = components['schemas']['Listing'];
export type FollowCard = Pick<Listing, 'title' | 'publisher' | 'kind'>;
const platformMark = { starter_template: '⌘', shared_service: '◇', hosted_application: '▦' };

export function ProfileFollowCard({ item, href }: { item: FollowCard; href?: string }) {
  const contents = <>
    <span className={'profile-follow-mark ' + item.kind} aria-hidden="true">{platformMark[item.kind]}</span>
    <span className="profile-follow-text">
      <strong>{item.title}</strong>
      <small>{item.publisher.displayName} · {kindLabel[item.kind]}</small>
    </span>
  </>;
  return href ? <a className="panel profile-follow-card" href={href}>{contents}<span aria-hidden="true">→</span></a>
    : <span className="profile-follow-card">{contents}</span>;
}
