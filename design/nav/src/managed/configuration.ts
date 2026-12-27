import {
  app,
  email,
  housing,
  id,
  release,
  signIn,
  storage,
  type DeployTab,
} from '../../../fixtures/managed/states.ts';
import hostedCover from '@platfolio/ui/assets/marketplace-hosted.webp?url';
import sharedCover from '@platfolio/ui/assets/marketplace-identity.webp?url';
import starterCover from '@platfolio/ui/assets/marketplace-starter.webp?url';
import type { Draft } from '../../../fixtures/managed/draft.ts';

interface Props {
  platform: string;
  fields: Draft['fields'];
  tab: DeployTab;
  state: string;
  base: string;
  provider?: boolean;
  starter?: boolean;
}
export function configurationInputs({
  tab,
  state,
  base,
  platform,
  fields,
  provider = false,
  starter = false,
}: Props) {
  const blockedHosting = state === id('hosting-blocked');
  const blockedIdentity = state === id('identity-blocked');
  const missingStorage = state === id('storage-missing');
  const approvalRequired = state === id('storage-choice');
  const treeSeed = !provider && !starter;
  const selectedRelease = provider ? 'TreeDX 0.3.0' : starter ? 'Starter Web 0.1.0' : release;
  const kind: 'shared_service' | 'starter_template' | 'hosted_application' = provider
    ? 'shared_service'
    : starter
      ? 'starter_template'
      : 'hosted_application';
  const cover = provider ? sharedCover : starter ? starterCover : hostedCover;
  const selection = Object.fromEntries(
    Object.entries(fields)
      .filter(([key]) => key.startsWith(platform + ':'))
      .map(([key, item]) => [key.slice(platform.length + 1), item.value]),
  );
  const repositories = ['product-engineering/studio-web', 'product-engineering/research-web'];
  const hosting = [
    { id: 'railway-internal', label: housing, disabled: blockedHosting },
    { id: 'railway-research', label: 'Railway · Research Sandbox' },
    ...(treeSeed ? [{ id: 'server-lab', label: 'Lab runner · Release requirements unmet', disabled: true }] : []),
  ];
  const identity = [
    { id: 'team-keycloak', label: signIn + ' · Spoke identity', disabled: blockedIdentity },
    { id: 'research-keycloak', label: 'Research Keycloak · Shared Identity app', disabled: blockedIdentity },
  ];
  const services = [
    { id: 'treedx-team', label: storage, disabled: missingStorage },
    { id: 'treedx-research', label: 'Research TreeDX · Product Engineering', disabled: missingStorage },
  ];
  return {
    tab,
    kind,
    platform,
    selection,
    cover,
    selectedRelease,
    app: provider ? 'TreeDX' : starter ? 'Studio Web' : app,
    administrator: email,
    hosting,
    identity,
    services,
    repositories,
    blockedHosting,
    blockedIdentity,
    missingStorage,
    approvalRequired,
    productName: 'TreeSeed',
    storageName: 'TreeDX',
    pendingService: 'Archives TreeDX',
    releaseHref: starter ? undefined : base + id(provider ? 'treedx-release' : 'treeseed-release'),
  };
}
