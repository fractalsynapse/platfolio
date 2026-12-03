import * as React from 'react';
import type { DevelopmentContributorCard } from '@platfolio/api-contract/generated/types';

export function DevelopmentContributor({ card }: { readonly card: DevelopmentContributorCard }): React.ReactElement {
  return <article className="ui-development-contributor" data-level={card.level}>
    {card.profile.logoUrl && <img alt="" src={card.profile.logoUrl} referrerPolicy="no-referrer" loading="lazy" />}
    <h2>{card.name}</h2>
    {card.profile.description && <p>{card.profile.description}</p>}
  </article>;
}
