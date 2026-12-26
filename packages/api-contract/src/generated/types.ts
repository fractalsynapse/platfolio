/**
 * GENERATED FILE -- DO NOT EDIT. The writer is `scripts/gen-api-types.ts` (the emitter lives in
 * packages/api-contract/src/generate-types.ts) and it is the only one: nothing here is worth editing by
 * hand, because every line reproduces from the specification.
 *
 * Source: apps/control-plane/backend-operation-schemas.yaml (OpenAPI 3.1.0, info.version 0.1.0)
 * Input digest: sha256/eaa87aa1b46431c1
 *
 * Reproduce it with `pnpm run api:types`. `pnpm run api:types:check` fails when this file stops matching
 * what the committed spec produces, which is the only way a generated type deserves to be trusted.
 *
 * These are the document's types, not the runtime's. `packages/contracts` holds the StandardSchema
 * definitions the server validates against, and `pnpm run api:check` compares the two shape sets (#247)
 * so this file cannot silently describe a shape the server stopped producing.
 *
 * Import note, because the document names one component `Error`: a bare `import type { Error } from` this
 * file shadows the global `Error` TYPE in the importing module (the value, `new Error(…)`, is untouched --
 * measured, not reasoned from habit). Someone who wants both should write `import type { Error as ApiError }`,
 * or reach for the whole surface with `import type * as Api` and use `Api.Error`.
 */

export interface AccountEmails {
  selfVerification: boolean;
  multipleEmails: boolean;
  addresses: Array<{
    email: string;
    primary: boolean;
    verified: boolean;
  }>;
}

export interface AgentConfigurationInput {
  revision: number;
  yaml: string;
}

export interface AgentConfigurationView {
  revision: number;
  yaml: string;
  settings?: {
    concurrency: number;
    agents: Array<{
      id: string;
      persona: string;
      objectives: string[];
      goals: string[];
      measures: string[];
      constraints: string[];
      enabled: boolean;
      intervalMinutes: number;
      sources: Array<{
        name: string;
        filter?: string;
      }>;
      tools: string[];
    }>;
  };
  concurrency: number;
  tools: Array<{
    name: string;
    description: string;
    effect: 'read' | 'stage';
  }>;
  sources: Array<{
    name: string;
    filters: string[];
  }>;
  runs: Array<{
    id: string;
    agent: string;
    source: string;
    version: string;
    status: 'running' | 'saved' | 'no-decision' | 'retry' | 'failed' | 'interrupted';
    startedAt: string;
    finishedAt?: string;
    calls: number;
    decisions: number;
  }>;
}

export interface ApplyResult {
  instanceId: string;
  planHash: string;
  verified: boolean;
  services: Array<{
    name: string;
    environment: string;
    externalId: string;
    status: 'pending' | 'building' | 'deploying' | 'live' | 'stopped' | 'failed' | 'crashed' | 'sleeping' | 'awaiting-approval' | 'removed';
    rawStatus?: string;
    deploymentId?: string;
    deployedDigest?: string;
    image: string;
    numReplicas: number;
  }>;
  domains: Array<{
    host: string;
    dnsStatus: 'pending' | 'verified' | 'failed';
    certificateStatus: 'pending' | 'issued' | 'failed';
    records?: Array<{
      host: string;
      fqdn: string;
      zone: string;
      type: 'A' | 'CNAME' | 'TXT' | 'NS';
      value: string;
      current?: string;
      status: 'requires-update' | 'propagated' | 'unspecified';
      purpose: 'traffic' | 'ownership' | 'challenge' | 'unspecified';
    }>;
    targetService: string;
  }>;
  failures: Array<{
    step: string;
    code: string;
    message: string;
  }>;
  notes?: Array<{
    step: string;
    code: string;
    message: string;
  }>;
  noop: boolean;
}

export interface Attestation {
  dispatchId: string;
  nonce: string;
  planHash: string;
  instanceId: string;
  environment: string;
  action: 'apply' | 'check' | 'drift' | 'suspend' | 'export';
  result: 'ok' | 'partial' | 'failed' | 'noop';
  errorCode?: string;
  resources: Array<{
    kind: 'service' | 'database' | 'bucket' | 'volume' | 'domain' | 'environment';
    name: string;
    externalId: string;
    status: 'pending' | 'building' | 'deploying' | 'live' | 'failed' | 'crashed' | 'sleeping' | 'awaiting-approval' | 'removed';
  }>;
  release?: {
    version: string;
    /** The commit the release was built from. Seven to forty hex characters: a short SHA is a display form, a full one is an anchor. */
    commitSha: string;
    imageDigest: string;
  };
  durationMs: number;
  finishedAt: string;
}

export interface AttestationRecord {
  dispatchId: string;
  nonce: string;
  planHash: string;
  instanceId: string;
  environment: string;
  action: 'apply' | 'check' | 'drift' | 'suspend' | 'export';
  result: 'ok' | 'partial' | 'failed' | 'noop';
  errorCode?: string;
  resources: Array<{
    kind: 'service' | 'database' | 'bucket' | 'volume' | 'domain' | 'environment';
    name: string;
    externalId: string;
    status: 'pending' | 'building' | 'deploying' | 'live' | 'failed' | 'crashed' | 'sleeping' | 'awaiting-approval' | 'removed';
  }>;
  release?: {
    version: string;
    /** The commit the release was built from. Seven to forty hex characters: a short SHA is a display form, a full one is an anchor. */
    commitSha: string;
    imageDigest: string;
  };
  durationMs: number;
  finishedAt: string;
  receivedAt: string;
  actorKind: 'runner' | 'operator' | 'shared-secret';
  actorRef?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorKind: 'user' | 'runner' | 'controller' | 'system';
  actorRef: string;
  action: string;
  target: string;
  /** Structured, bounded, and never a credential: reason codes and ids, not payloads (D4). */
  detail: Record<string, string | number | boolean>;
}

export interface BindingRecord {
  consumerInstanceId: string;
  capability: string;
  providerInstanceId: string;
  destinations: Array<{
    output: string;
    into: string[];
  }>;
  state: 'bound' | 'stale';
  boundAt: string;
  boundBy: string;
}

export interface CapabilityOffer {
  instanceId: string;
  teamId: string;
  capability: string;
  outputs: Array<{
    output: string;
    kind: 'url' | 'value' | 'secret';
    state: 'not-issued' | 'issued-and-placed' | 'placement-unknown' | 're-issue-required';
  }>;
  publishedAt: string;
}

export interface CapabilityShare {
  instanceId: string;
  capability: string;
  toTeamId: string;
  sharedAt: string;
  sharedBy: string;
}

export interface CurrentPerson {
  personId: string;
  kind: 'human' | 'service';
  identities: Array<{
    issuer: string;
    subject: string;
  }>;
  teams: Array<{
    teamId: string;
    name: string;
    role: 'owner' | 'member';
  }>;
}

export interface DeleteResult {
  instanceId: string;
  removed: string[];
  orphans: string[];
  failures?: Array<{
    step: string;
    code: string;
    message: string;
  }>;
  releasedWithProject?: string[];
  retained?: string[];
}

export interface DevelopmentContributorCard {
  name: string;
  profile: {
    description: string;
    logoUrl?: string;
  };
  rank: number;
  level: number;
}

export interface DevelopmentContributorProfile {
  description: string;
  logoUrl?: string;
}

export interface DevelopmentPlan {
  id: string;
  title: string;
  currency: 'USD';
  amountMinor: number;
  monthlyCredits: number;
}

export interface DevelopmentProgram {
  projectId: string;
  cycleStart: string;
  cycleEnd: string;
  personalCredits: 1;
  plans: Array<{
    id: string;
    title: string;
    currency: 'USD';
    amountMinor: number;
    monthlyCredits: number;
  }>;
}

export interface DispatchIntent {
  instanceId: string;
  teamId: string;
  dispatchId: string;
  nonce: string;
  planHash: string;
  action: 'apply' | 'check' | 'drift' | 'suspend' | 'export';
  environment: string;
  issuedAt: string;
  expiresAt: string;
}

export interface Error {
  /** Machine-readable code. Stable, so clients branch on it rather than on prose. */
  error: string;
  /** Human-readable, and credential-safe by construction: the server redacts credential-shaped text before writing it (the same `redactCredentialShaped` rule the managed action applies to attestation fields). */
  message: string;
}

export interface FeedbackCreditCommand {
  action: 'inspect' | 'reserve' | 'convert' | 'release';
  reporter: string;
  credits?: number;
  teamId?: string;
  proposalId?: string;
}

export interface FeedbackCreditInput {
  credits: number;
  teamId?: string;
}

export interface FeedbackCreditView {
  state: 'available' | 'unavailable' | 'reserved' | 'converted' | 'released' | 'expired';
  credits?: number;
  cycleStart?: string;
  accounts?: Array<{
    teamId?: string;
    title: string;
    available: number;
  }>;
}

export interface Health {
  status: 'ok';
  /** sha256(commit + version), truncated. Not a credential. */
  livenessToken: string;
}

export interface HostedCustomDomain {
  host: string;
  dnsStatus: 'pending' | 'verified' | 'failed';
  certificateStatus: 'pending' | 'issued' | 'failed';
  records: Array<{
    host: string;
    fqdn: string;
    zone: string;
    type: 'A' | 'CNAME' | 'TXT' | 'NS';
    value: string;
    current?: string;
    status: 'requires-update' | 'propagated' | 'unspecified';
    purpose: 'traffic' | 'ownership' | 'challenge' | 'unspecified';
  }>;
}

export interface HostedStarter {
  instanceId: string;
  projectId: string;
  deploymentId: string;
  state: 'live' | 'paused' | 'removed';
  origin?: string;
  observedAt: string;
}

export interface HostingRemovalRequest {
  data: 'keep' | 'wipe';
  confirmation?: string;
}

export interface HubInstallationJournal {
  id: string;
  name: string;
  workspaceId: string;
  state: 'running' | 'failed' | 'ready' | 'removed';
  maintenance?: 'update' | 'wipe';
  maintenanceEnvironment?: 'staging' | 'production';
  canRemove?: boolean;
  installed?: Array<{
    name: 'staging' | 'production';
    revision: string;
  }>;
  requested: ('staging' | 'production')[];
  verified: ('staging' | 'production')[];
}

export interface HubInstallationLaunch {
  state: 'authorizing' | 'authorized' | 'running' | 'ready' | 'failed' | 'removed';
  projectId?: string;
  workspaces: Array<{
    id: string;
    name: string;
  }>;
  events: Array<{
    at: string;
    step: string;
    state: 'WORKING' | 'READY' | 'FAILED';
  }>;
  environments: Array<{
    name: 'staging' | 'production';
    origin: string;
  }>;
}

export interface IdentityClientPlacement {
  state: 'unconfigured' | 'pending' | 'placed' | 'revoked';
  clientId?: string;
}

export interface InstallationLaunchInput {
  workspaceId: string;
  name: string;
  environments: ('staging' | 'production')[];
  ownerEmail: string;
  verifier: string;
  salt: string;
}

export interface Instance {
  id: string;
  teamId: string;
  /** The half of `team/name` a person types (D45). Slug rules, enforced in the schema and the database: a name needing escapes or a disambiguating id is a name that will break in a URL, a CLI argument, or a shell. */
  name: string;
  /** The template this instance was created from. Formerly the field `platform`, which stored a template id -- D45. */
  template: string;
  templateRef?: {
    repo: string;
    /** Pinned by commit, never by a movable tag (D30 law 3). */
    commitSha: string;
  };
  /** The rollup, not the truth: production's state when a production environment exists, otherwise the worst among the environments (#179). `InstanceResponse.environments` is what actually happened per place. */
  state: 'pending' | 'provisioning' | 'live' | 'degraded' | 'paused' | 'failed' | 'deprovisioning' | 'removed';
  provider: string;
  desiredPlanHash?: string;
  lastAppliedPlanHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InstanceResponse {
  id: string;
  teamId: string;
  /** The half of `team/name` a person types (D45). Slug rules, enforced in the schema and the database: a name needing escapes or a disambiguating id is a name that will break in a URL, a CLI argument, or a shell. */
  name: string;
  /** The template this instance was created from. Formerly the field `platform`, which stored a template id -- D45. */
  template: string;
  templateRef?: {
    repo: string;
    /** Pinned by commit, never by a movable tag (D30 law 3). */
    commitSha: string;
  };
  /** The rollup, not the truth: production's state when a production environment exists, otherwise the worst among the environments (#179). `InstanceResponse.environments` is what actually happened per place. */
  state: 'pending' | 'provisioning' | 'live' | 'degraded' | 'paused' | 'failed' | 'deprovisioning' | 'removed';
  provider: string;
  desiredPlanHash?: string;
  lastAppliedPlanHash?: string;
  createdAt: string;
  updatedAt: string;
  /** One row per environment the instance has. The assembled response always carries it; it is empty until the first reconcile. */
  environments: Array<{
    instanceId: string;
    environment: string;
    /** What the controller last verified for this environment, which is the only sense in which `live` means anything (#179). */
    state: 'pending' | 'provisioning' | 'live' | 'degraded' | 'paused' | 'failed' | 'deprovisioning' | 'removed';
    appliedPlanHash?: string;
    attestationId?: string;
    updatedAt: string;
  }>;
}

export interface Invitation {
  id: string;
  teamId: string;
  teamName?: string;
  /** Normalised (trimmed and case-folded) on write. */
  email: string;
  role: 'owner' | 'member';
  state: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedBy?: string;
  acceptedAt?: string;
  revokedAt?: string;
  /** The transport's receipt, so delivery is a fact about the row (D46). */
  emailReceipt?: string;
  emailError?: string;
}

export interface IssuedPrivateRegistryKey {
  label: string;
  id: string;
  createdAt: string;
  password: string;
}

export interface IssuedSpokeCiRegistryKey {
  label: string;
  id: string;
  createdAt: string;
  repository: string;
  image: string;
  password: string;
}

export interface MarketplaceAcquisitionLookup {
  id: string;
}

export interface MarketplaceArtifactAcquisition {
  id: string;
  teamId: string;
  acquiredAt: string;
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
  release: {
    platformId: string;
    version: string;
    images: string[];
    installer: string;
    descriptorDigest: string;
    bundle: {
      compose: string;
      inventory: string;
      offer: 'free' | 'maintenance';
      deployment?: {
        configuration: string;
        services: Record<string, string>;
      };
    };
  };
}

export interface MarketplaceArtifactGrant {
  registry: string;
  namespace: string;
  username: 'platfolio';
  password: string;
  expiresAt: string;
}

export interface MarketplaceArtifactVersion {
  version: string;
}

export interface MarketplaceBundlePublication {
  version: string;
  bundle: {
    compose: string;
    inventory: string;
    offer: 'free' | 'maintenance';
    deployment?: {
      configuration: string;
      services: Record<string, string>;
    };
  };
  images: string[];
}

export type MarketplaceCheckout = {
  state: 'order';
  order: {
    id: string;
    buyerTeamId: string;
    quote: {
      id: string;
      sellerTeamId: string;
      revision: number;
      offer: ({
        title: string;
        price: {
          amountMinor: number;
          currency: string;
        };
        available: boolean;
        description?: string;
        sellerRevisionState?: 'draft' | 'inactive';
        kind: 'release';
        release: {
          platformId: string;
          version: string;
          descriptorDigest: string;
        };
        maintenanceDays: number;
        releaseAccessOnly?: true;
        coverageInterval?: 'month';
        connectedSeller?: {
          name: string;
          supportUrl: string;
        };
      } | {
        title: string;
        price: {
          amountMinor: number;
          currency: string;
        };
        available: boolean;
        description?: string;
        sellerRevisionState?: 'draft' | 'inactive';
        kind: 'service';
        projectId: string;
        service: 'development-participation';
        monthlyPriorityCredits: number;
      } | {
        title: string;
        price: {
          amountMinor: number;
          currency: string;
        };
        available: boolean;
        description?: string;
        sellerRevisionState?: 'draft' | 'inactive';
        kind: 'service-delivery';
        projectId: string;
        deliveryUrl: string;
        connectedSeller: {
          name: string;
          supportUrl: string;
        };
      });
    };
    purpose: 'purchase' | 'renew-maintenance';
    createdAt: string;
    payment: 'awaiting-payment' | 'failed' | 'expired' | 'paid' | 'refund-pending' | 'partially-refunded' | 'refunded';
    paidAt?: string;
    fulfillment: ({
      state: 'pending';
    } | {
      state: 'withheld';
    } | {
      state: 'fulfilled';
      through: string;
      receipt?: {
        id: string;
        teamId: string;
        acquiredAt: string;
      };
    });
    connectFeeMinor?: number;
    renewal?: {
      subscriptionRef: string;
      state: 'pending' | 'renewing' | 'past_due' | 'ending' | 'ended';
      nextChargeAt?: string;
      paidThrough?: string;
    };
  };
  checkoutUrl?: string;
} | {
  state: 'acquired';
  receipt: {
    id: string;
    teamId: string;
    acquiredAt: string;
  };
} | {
  state: 'covered';
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
} | {
  state: 'entitled';
  through: string;
};

export interface MarketplaceCheckoutInput {
  requestId: string;
  offerId: string;
  revision: number;
  purpose: 'purchase' | 'renew-maintenance';
  expectedTerms?: {
    price: {
      amountMinor: number;
      currency: string;
    };
    release?: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
  };
}

export type MarketplaceCopyStatus = {
  state: 'available' | 'copying' | 'failed';
} | {
  state: 'saved';
  verifiedAt: string;
};

export interface MarketplaceInstall {
  instance: {
    id: string;
    teamId: string;
    name: string;
    template: string;
    templateRef?: {
      repo: string;
      commitSha: string;
    };
    state: 'pending' | 'provisioning' | 'live' | 'degraded' | 'paused' | 'failed' | 'deprovisioning' | 'removed';
    provider: string;
    desiredPlanHash?: string;
    lastAppliedPlanHash?: string;
    createdAt: string;
    updatedAt: string;
  };
  receiptId: string;
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
}

export interface MarketplaceInstallInput {
  name: string;
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  sourceRepository?: string;
}

export interface MarketplaceInstallation {
  installationId: string;
  state: 'pending' | 'connected' | 'linked' | 'disconnected';
}

export interface MarketplaceMaintenanceInput {
  buyerTeamId: string;
  through: string;
}

export interface MarketplaceMerchant {
  name: string;
  supportUrl: string;
}

export type MarketplaceOfferInput = {
  title: string;
  price: {
    amountMinor: number;
    currency: string;
  };
  available: boolean;
  description?: string;
  sellerRevisionState?: 'draft' | 'inactive';
  kind: 'release';
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  maintenanceDays: number;
  releaseAccessOnly?: true;
  coverageInterval?: 'month';
  connectedSeller?: {
    name: string;
    supportUrl: string;
  };
} | {
  title: string;
  price: {
    amountMinor: number;
    currency: string;
  };
  available: boolean;
  description?: string;
  sellerRevisionState?: 'draft' | 'inactive';
  kind: 'service';
  projectId: string;
  service: 'development-participation';
  monthlyPriorityCredits: number;
} | {
  title: string;
  price: {
    amountMinor: number;
    currency: string;
  };
  available: boolean;
  description?: string;
  sellerRevisionState?: 'draft' | 'inactive';
  kind: 'service-delivery';
  projectId: string;
  deliveryUrl: string;
  connectedSeller: {
    name: string;
    supportUrl: string;
  };
};

export interface MarketplaceOfferRevision {
  id: string;
  sellerTeamId: string;
  revision: number;
  offer: ({
    title: string;
    price: {
      amountMinor: number;
      currency: string;
    };
    available: boolean;
    description?: string;
    sellerRevisionState?: 'draft' | 'inactive';
    kind: 'release';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    maintenanceDays: number;
    releaseAccessOnly?: true;
    coverageInterval?: 'month';
    connectedSeller?: {
      name: string;
      supportUrl: string;
    };
  } | {
    title: string;
    price: {
      amountMinor: number;
      currency: string;
    };
    available: boolean;
    description?: string;
    sellerRevisionState?: 'draft' | 'inactive';
    kind: 'service';
    projectId: string;
    service: 'development-participation';
    monthlyPriorityCredits: number;
  } | {
    title: string;
    price: {
      amountMinor: number;
      currency: string;
    };
    available: boolean;
    description?: string;
    sellerRevisionState?: 'draft' | 'inactive';
    kind: 'service-delivery';
    projectId: string;
    deliveryUrl: string;
    connectedSeller: {
      name: string;
      supportUrl: string;
    };
  });
}

export interface MarketplaceOrder {
  id: string;
  buyerTeamId: string;
  quote: {
    id: string;
    sellerTeamId: string;
    revision: number;
    offer: ({
      title: string;
      price: {
        amountMinor: number;
        currency: string;
      };
      available: boolean;
      description?: string;
      sellerRevisionState?: 'draft' | 'inactive';
      kind: 'release';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      maintenanceDays: number;
      releaseAccessOnly?: true;
      coverageInterval?: 'month';
      connectedSeller?: {
        name: string;
        supportUrl: string;
      };
    } | {
      title: string;
      price: {
        amountMinor: number;
        currency: string;
      };
      available: boolean;
      description?: string;
      sellerRevisionState?: 'draft' | 'inactive';
      kind: 'service';
      projectId: string;
      service: 'development-participation';
      monthlyPriorityCredits: number;
    } | {
      title: string;
      price: {
        amountMinor: number;
        currency: string;
      };
      available: boolean;
      description?: string;
      sellerRevisionState?: 'draft' | 'inactive';
      kind: 'service-delivery';
      projectId: string;
      deliveryUrl: string;
      connectedSeller: {
        name: string;
        supportUrl: string;
      };
    });
  };
  purpose: 'purchase' | 'renew-maintenance';
  createdAt: string;
  payment: 'awaiting-payment' | 'failed' | 'expired' | 'paid' | 'refund-pending' | 'partially-refunded' | 'refunded';
  paidAt?: string;
  fulfillment: ({
    state: 'pending';
  } | {
    state: 'withheld';
  } | {
    state: 'fulfilled';
    through: string;
    receipt?: {
      id: string;
      teamId: string;
      acquiredAt: string;
    };
  });
  connectFeeMinor?: number;
  renewal?: {
    subscriptionRef: string;
    state: 'pending' | 'renewing' | 'past_due' | 'ending' | 'ended';
    nextChargeAt?: string;
    paidThrough?: string;
  };
}

export interface MarketplacePlatform {
  id: string;
  title: string;
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
  publisherTeamId?: string;
  slug?: string;
  latestRelease: {
    platformId: string;
    version: string;
    source?: {
      repo: string;
      revision: string;
      materials?: {
        repository: string;
        repositoryId: number;
        commit: string;
        compose: {
          path: string;
          digest: string;
        };
        overrides: Array<{
          path: string;
          digest: string;
        }>;
        profiles: string[];
        inventory?: {
          path: string;
          digest: string;
        };
        workflows: Array<{
          path: string;
          digest: string;
        }>;
        publicationWorkflow: string;
      };
    };
    images: string[];
    installer: string;
    descriptorDigest: string;
    bundle?: {
      compose: string;
      inventory: string;
      offer: 'free' | 'maintenance';
      deployment?: {
        configuration: string;
        services: Record<string, string>;
      };
    };
    offer?: 'free' | 'maintenance';
  };
}

export interface MarketplacePlatformAcquisition {
  id: string;
  teamId: string;
  acquiredAt: string;
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
  release: {
    platformId: string;
    version: string;
    source: {
      repo: string;
      revision: string;
      materials?: {
        repository: string;
        repositoryId: number;
        commit: string;
        compose: {
          path: string;
          digest: string;
        };
        overrides: Array<{
          path: string;
          digest: string;
        }>;
        profiles: string[];
        inventory?: {
          path: string;
          digest: string;
        };
        workflows: Array<{
          path: string;
          digest: string;
        }>;
        publicationWorkflow: string;
      };
    };
    images: string[];
    installer: string;
    descriptorDigest: string;
  };
}

export interface MarketplacePlatformAcquisitionInput {
  platformId: string;
  version: string;
  descriptorDigest: string;
}

export interface MarketplacePlatformCreation {
  slug: string;
  title: string;
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
}

export interface MarketplacePlatformPublication {
  version: string;
  source: {
    repo: string;
    revision: string;
    materials?: {
      repository: string;
      repositoryId: number;
      commit: string;
      compose: {
        path: string;
        digest: string;
      };
      overrides: Array<{
        path: string;
        digest: string;
      }>;
      profiles: string[];
      inventory?: {
        path: string;
        digest: string;
      };
      workflows: Array<{
        path: string;
        digest: string;
      }>;
      publicationWorkflow: string;
    };
  };
  images: string[];
}

export interface MarketplacePlatformRelease {
  platformId: string;
  version: string;
  source?: {
    repo: string;
    revision: string;
    materials?: {
      repository: string;
      repositoryId: number;
      commit: string;
      compose: {
        path: string;
        digest: string;
      };
      overrides: Array<{
        path: string;
        digest: string;
      }>;
      profiles: string[];
      inventory?: {
        path: string;
        digest: string;
      };
      workflows: Array<{
        path: string;
        digest: string;
      }>;
      publicationWorkflow: string;
    };
  };
  images: string[];
  installer: string;
  descriptorDigest: string;
  bundle?: {
    compose: string;
    inventory: string;
    offer: 'free' | 'maintenance';
    deployment?: {
      configuration: string;
      services: Record<string, string>;
    };
  };
  offer?: 'free' | 'maintenance';
}

export interface MarketplacePromoteReleaseInput {
  idempotencyKey: string;
  expectedRelease: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  stagingOperationId: string;
}

export interface MarketplacePublisherPlatform {
  slug: string;
  title: string;
  variant: 'starter-template' | 'shared-service' | 'hosted-application';
  id: string;
  publisherTeamId: string;
}

export interface MarketplaceRecoveryCheckpoint {
  id: string;
  pin: {
    environment: 'staging';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
  target: {
    projectId: string;
    environmentId: string;
    database: string;
    databaseServiceId: string;
    volumeId: string;
    volumeInstanceId: string;
    mountPath: string;
  };
  backup: {
    id: string;
    createdAt: string;
    expiresAt?: string;
  };
  writeCutoff: string;
  recordedAt: string;
  recordedBy: string;
  data?: {
    schema: string;
    recordDigest: string;
  };
}

export interface MarketplaceRecoveryInput {
  backupId: string;
  expectedPin: {
    environment: 'staging';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
  writeCutoff: string;
}

export interface MarketplaceRecoveryStatus {
  target: {
    projectId: string;
    environmentId: string;
    database: string;
    databaseServiceId: string;
    volumeId: string;
    volumeInstanceId: string;
    mountPath: string;
  };
  backups: Array<{
    id: string;
    createdAt: string;
    expiresAt?: string;
  }>;
  data?: {
    schema: string;
    recordDigest: string;
  };
  pin: {
    environment: 'staging';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
  checkpoints: Array<{
    id: string;
    pin: {
      environment: 'staging';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      planHash: string;
      projectId: string;
      verifiedAt: string;
      services: Array<{
        name: string;
        digest: string;
        deploymentId: string;
      }>;
      recovery?: {
        checkpointId: string;
        volumeInstanceId: string;
      };
    };
    target: {
      projectId: string;
      environmentId: string;
      database: string;
      databaseServiceId: string;
      volumeId: string;
      volumeInstanceId: string;
      mountPath: string;
    };
    backup: {
      id: string;
      createdAt: string;
      expiresAt?: string;
    };
    writeCutoff: string;
    recordedAt: string;
    recordedBy: string;
    data?: {
      schema: string;
      recordDigest: string;
    };
  }>;
}

export interface MarketplaceRelease {
  version: string;
  revision: string;
  template: 'starter-web' | 'starter-worker' | 'shared-identity';
  installer: string;
  image?: string;
  repo: string;
  priceMinor: 0;
  installable: boolean;
}

export interface MarketplaceReleasePublication {
  version: string;
  revision: string;
  template: 'starter-web' | 'starter-worker' | 'shared-identity';
  installer: string;
  image?: string;
}

export interface MarketplaceReleaseSelection {
  version: string;
  revision: string;
}

export interface MarketplaceReleaseUpdate {
  id: string;
  instanceId: string;
  environment: 'staging' | 'production';
  action: 'stage' | 'promote' | 'restore';
  state: 'recorded' | 'verified';
  cancelledAt?: string;
  requestedBy: string;
  requestedAt: string;
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  receiptId: string;
  stagingOperationId?: string;
  checkpointId?: string;
  restoreVolumeInstanceId?: string;
  evidence?: {
    environment: 'staging' | 'production';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
}

export interface MarketplaceReleaseUpdateStatus {
  operation: {
    id: string;
    instanceId: string;
    environment: 'staging' | 'production';
    action: 'stage' | 'promote' | 'restore';
    state: 'recorded' | 'verified';
    cancelledAt?: string;
    requestedBy: string;
    requestedAt: string;
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    stagingOperationId?: string;
    checkpointId?: string;
    restoreVolumeInstanceId?: string;
    evidence?: {
      environment: 'staging' | 'production';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      planHash: string;
      projectId: string;
      verifiedAt: string;
      services: Array<{
        name: string;
        digest: string;
        deploymentId: string;
      }>;
      recovery?: {
        checkpointId: string;
        volumeInstanceId: string;
      };
    };
  };
  active?: {
    environment: 'staging' | 'production';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
}

export interface MarketplaceRestoreReleaseInput {
  idempotencyKey: string;
  expectedRelease: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  environment: 'staging' | 'production';
  checkpointId: string;
}

export interface MarketplaceSeller {
  state: 'not-connected' | 'onboarding' | 'ready' | 'restricted' | 'disconnected';
  requirements: string[];
  merchant?: {
    name: string;
    supportUrl: string;
  };
}

export interface MarketplaceSellerSale {
  id: string;
  title: string;
  createdAt: string;
  amountMinor: number;
  currency: 'USD';
  feeMinor: number;
  payment: 'awaiting-payment' | 'failed' | 'expired' | 'paid' | 'refund-pending' | 'partially-refunded' | 'refunded';
  settlement?: {
    state: 'pending' | 'available' | 'paid-out' | 'unavailable';
    stripeFeeMinor?: number;
    sellerNetMinor?: number;
    refundedMinor?: number;
    returnedFeeMinor?: number;
    payoutRef?: string;
    disputed?: boolean;
    chargeRef?: string;
    balanceRef?: string;
    applicationFeeRef?: string;
    applicationFeeRefundRefs?: string[];
  };
}

export interface MarketplaceStageReleaseInput {
  idempotencyKey: string;
  expectedRelease: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  release: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
}

export interface NotificationRule {
  id: string;
  instanceId: string;
  event: 'deployment-failed' | 'app-outage' | 'secret-updated';
  enabled: boolean;
  createdAt: string;
  environment?: string;
}

export interface PrivateRegistryKey {
  label: string;
  id: string;
  createdAt: string;
}

export interface PrivateRegistryKeyInput {
  label: string;
}

export type PrivateRegistryReleaseStatus = {
  state: 'unconfigured' | 'available' | 'syncing' | 'failed';
} | {
  state: 'ready';
  registry: string;
  verifiedAt: string;
  images: Array<{
    published: string;
    retained: string;
  }>;
};

export interface ProposalBallot {
  cycleStart: string;
  cycleEnd: string;
  revision: number;
  allocations: Array<{
    proposalId: string;
    credits: number;
  }>;
  capacity: number;
  available: number;
}

export interface ProposalBallotInput {
  cycleStart: string;
  revision: number;
  allocations: Array<{
    proposalId: string;
    credits: number;
  }>;
}

export interface ProposalDelivery {
  revision: number;
  issue?: number;
  history: Array<{
    revision: number;
    id: string;
    action: 'start' | 'stage' | 'request-changes' | 'approve' | 'publish';
    pullRequest?: number;
    candidate?: {
      commit: string;
      digest: string;
      checks: string;
      summary: string;
    };
    reason?: string;
    release?: {
      kind: 'published' | 'rehearsal';
      version: string;
      notesUrl: string;
      commit: string;
      digest: string;
      evidenceUrl: string;
    };
    at: string;
  }>;
  syncedRevision: number;
  rehearsalAllowed: boolean;
}

export interface ProposalDeliveryInput {
  revision: number;
  id: string;
  action: 'start' | 'stage' | 'request-changes' | 'approve' | 'publish';
  pullRequest?: number;
  candidate?: {
    commit: string;
    digest: string;
    checks: string;
    summary: string;
  };
  reason?: string;
  release?: {
    kind: 'published' | 'rehearsal';
    version: string;
    notesUrl: string;
    commit: string;
    digest: string;
    evidenceUrl: string;
  };
}

export interface ProposalMilestone {
  id: string;
  state: 'in-progress' | 'delivered';
  at: string;
  phase?: 'implementing' | 'staging';
  phaseAt?: string;
  release?: {
    kind: 'published' | 'rehearsal';
    version: string;
    notesUrl: string;
  };
}

export interface ProposalNoticeReceipt {
  accepted: string[];
}

export interface ProposalNoticeRecipients {
  milestoneId: string;
  aliases: string[];
}

export interface ProposalRanking {
  cycleStart: string;
  cycleEnd: string;
  proposals: Array<{
    title: string;
    summary: string;
    id: string;
    status: 'proposed';
    publishedAt: string;
    credits: number;
    supporters: number;
    reviewStatus?: {
      revision: number;
      decision: 'clarification-requested' | 'accepted' | 'deferred' | 'declined' | 'changes-requested';
      explanation?: string;
    };
    feedbackCredits?: number;
    milestone?: {
      id: string;
      state: 'in-progress' | 'delivered';
      at: string;
      phase?: 'implementing' | 'staging';
      phaseAt?: string;
      release?: {
        kind: 'published' | 'rehearsal';
        version: string;
        notesUrl: string;
      };
    };
  }>;
}

export interface ProposalReviewInput {
  revision: number;
  decision: 'clarification-requested' | 'accepted' | 'deferred' | 'declined' | 'changes-requested';
  explanation?: string;
  feasibility: string;
  cost: string;
  risk: string;
  scope: string;
  snapshot: {
    cycleStart: string;
    credits: number;
    supporters: number;
    rank: number;
  };
}

export interface ProposalReviewQueue {
  cycleStart: string;
  cycleEnd: string;
  proposals: Array<{
    title: string;
    summary: string;
    id: string;
    status: 'proposed';
    publishedAt: string;
    credits: number;
    supporters: number;
    reviewStatus?: {
      revision: number;
      decision: 'clarification-requested' | 'accepted' | 'deferred' | 'declined' | 'changes-requested';
      explanation?: string;
    };
    feedbackCredits?: number;
    milestone?: {
      id: string;
      state: 'in-progress' | 'delivered';
      at: string;
      phase?: 'implementing' | 'staging';
      phaseAt?: string;
      release?: {
        kind: 'published' | 'rehearsal';
        version: string;
        notesUrl: string;
      };
    };
    localReview?: {
      revision: number;
      decision: 'clarification-requested' | 'accepted' | 'deferred' | 'declined' | 'changes-requested';
      explanation?: string;
      feasibility: string;
      cost: string;
      risk: string;
      scope: string;
      snapshot: {
        cycleStart: string;
        credits: number;
        supporters: number;
        rank: number;
      };
      reviewedAt: string;
    };
  }>;
}

export interface ProposalStatus {
  revision: number;
  decision: 'clarification-requested' | 'accepted' | 'deferred' | 'declined' | 'changes-requested';
  explanation?: string;
}

export interface PublicProposalEditionInput {
  id: string;
  expectedRevision: number;
  title: string;
  summary: string;
  topic?: string;
  document: string;
  changeNote: string;
}

export interface PublicProposalEditionReceipt {
  id: string;
  changeNote: string;
  revision: number;
  publishedAt: string;
}

export interface ReadinessCheck {
  /** Dependency identifier, stable across builds (`database`, `identity`). */
  name: string;
  status: 'ok' | 'degraded' | 'failed' | 'not-configured';
  /** Present for `degraded` and `failed`, and it must not contain a credential, DSN or connection string — names and reasons only (D4). */
  detail?: string;
}

export interface Ready {
  status: 'ready' | 'not-ready';
  checks: ReadinessCheck[];
}

/** Repository-style slug. Lowercase alphanumerics with interior hyphens -- it is a URL segment and a CLI argument (D45). */
export type Slug = string;

export interface SpokeCiRegistryKey {
  label: string;
  id: string;
  createdAt: string;
  repository: string;
  image: string;
}

export interface SpokeCiRegistryKeyInput {
  label: string;
  repository: string;
}

export interface StagingMarketplaceRelease {
  installed: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  active?: {
    environment: 'staging' | 'production';
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    planHash: string;
    projectId: string;
    verifiedAt: string;
    services: Array<{
      name: string;
      digest: string;
      deploymentId: string;
    }>;
    recovery?: {
      checkpointId: string;
      volumeInstanceId: string;
    };
  };
  operation?: {
    id: string;
    instanceId: string;
    environment: 'staging' | 'production';
    action: 'stage' | 'promote' | 'restore';
    state: 'recorded' | 'verified';
    cancelledAt?: string;
    requestedBy: string;
    requestedAt: string;
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    stagingOperationId?: string;
    checkpointId?: string;
    restoreVolumeInstanceId?: string;
    evidence?: {
      environment: 'staging' | 'production';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      planHash: string;
      projectId: string;
      verifiedAt: string;
      services: Array<{
        name: string;
        digest: string;
        deploymentId: string;
      }>;
      recovery?: {
        checkpointId: string;
        volumeInstanceId: string;
      };
    };
  };
  rollback?: {
    platformId: string;
    version: string;
    descriptorDigest: string;
  };
  recovery?: {
    id: string;
    instanceId: string;
    environment: 'staging' | 'production';
    action: 'stage' | 'promote' | 'restore';
    state: 'recorded' | 'verified';
    cancelledAt?: string;
    requestedBy: string;
    requestedAt: string;
    release: {
      platformId: string;
      version: string;
      descriptorDigest: string;
    };
    receiptId: string;
    stagingOperationId?: string;
    checkpointId?: string;
    restoreVolumeInstanceId?: string;
    evidence?: {
      environment: 'staging' | 'production';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      planHash: string;
      projectId: string;
      verifiedAt: string;
      services: Array<{
        name: string;
        digest: string;
        deploymentId: string;
      }>;
      recovery?: {
        checkpointId: string;
        volumeInstanceId: string;
      };
    };
  };
  production?: {
    active?: {
      environment: 'staging' | 'production';
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      planHash: string;
      projectId: string;
      verifiedAt: string;
      services: Array<{
        name: string;
        digest: string;
        deploymentId: string;
      }>;
      recovery?: {
        checkpointId: string;
        volumeInstanceId: string;
      };
    };
    operation?: {
      id: string;
      instanceId: string;
      environment: 'staging' | 'production';
      action: 'stage' | 'promote' | 'restore';
      state: 'recorded' | 'verified';
      cancelledAt?: string;
      requestedBy: string;
      requestedAt: string;
      release: {
        platformId: string;
        version: string;
        descriptorDigest: string;
      };
      receiptId: string;
      stagingOperationId?: string;
      checkpointId?: string;
      restoreVolumeInstanceId?: string;
      evidence?: {
        environment: 'staging' | 'production';
        release: {
          platformId: string;
          version: string;
          descriptorDigest: string;
        };
        receiptId: string;
        planHash: string;
        projectId: string;
        verifiedAt: string;
        services: Array<{
          name: string;
          digest: string;
          deploymentId: string;
        }>;
        recovery?: {
          checkpointId: string;
          volumeInstanceId: string;
        };
      };
    };
  };
}

export interface StarterBrandChange {
  value: string;
}

export interface StateSnapshot {
  instanceId: string;
  projectExternalId: string;
  placement?: {
    workspaceId: string;
    workspaceName: string;
    projectName: string;
  };
  capturedAt: string;
  services: Array<{
    name: string;
    environment: string;
    externalId: string;
    status: 'pending' | 'building' | 'deploying' | 'live' | 'stopped' | 'failed' | 'crashed' | 'sleeping' | 'awaiting-approval' | 'removed';
    rawStatus?: string;
    deploymentId?: string;
    deployedDigest?: string;
    image: string;
    numReplicas: number;
  }>;
  domains: Array<{
    host: string;
    dnsStatus: 'pending' | 'verified' | 'failed';
    certificateStatus: 'pending' | 'issued' | 'failed';
    records?: Array<{
      host: string;
      fqdn: string;
      zone: string;
      type: 'A' | 'CNAME' | 'TXT' | 'NS';
      value: string;
      current?: string;
      status: 'requires-update' | 'propagated' | 'unspecified';
      purpose: 'traffic' | 'ownership' | 'challenge' | 'unspecified';
    }>;
    targetService: string;
    environment?: string;
  }>;
  ceilings: Array<{
    name: string;
    cpu: number;
    memoryMB: number;
  }>;
}

export interface SupportAttachment {
  name: string;
  type: 'image/png' | 'image/jpeg' | 'text/plain';
  data: string;
}

export interface SupportAttachmentSummary {
  name: string;
  type: 'image/png' | 'image/jpeg' | 'text/plain';
}

export interface SupportDraft {
  id: string;
  revision: number;
  state: 'review' | 'approved' | 'publishing' | 'published' | 'blocked';
  kind: 'bug' | 'feature' | 'refactor';
  priority: 'urgent' | 'high' | 'normal' | 'low';
  rationale: string;
  title: string;
  summary: string;
  issueTitle: string;
  issueBody: string;
  issueNumber?: number;
  relatedCount: number;
  problem?: string;
}

export interface SupportEntry {
  id: string;
  by: 'submitter' | 'maintainer';
  automated?: true;
  at: string;
  status?: 'received' | 'under-review' | 'needs-clarification' | 'proposed' | 'closed';
  message?: string;
}

export interface SupportHandoff {
  origin: string;
  projectId: string;
  frameNonce?: string;
}

export interface SupportMaintainerReport {
  id: string;
  type: 'idea' | 'issue' | 'question' | 'general-feedback';
  message: string;
  path: string;
  attachments: Array<{
    name: string;
    type: 'image/png' | 'image/jpeg' | 'text/plain';
  }>;
  site: string;
  submittedAt: string;
  status: 'received' | 'under-review' | 'needs-clarification' | 'proposed' | 'closed';
  history: Array<{
    id: string;
    by: 'submitter' | 'maintainer';
    automated?: true;
    at: string;
    status?: 'received' | 'under-review' | 'needs-clarification' | 'proposed' | 'closed';
    message?: string;
  }>;
  proposalId?: string;
  milestone?: {
    id: string;
    state: 'in-progress' | 'delivered';
    at: string;
    phase?: 'implementing' | 'staging';
    phaseAt?: string;
    release?: {
      kind: 'published' | 'rehearsal';
      version: string;
      notesUrl: string;
    };
  };
  /** Available only to an owner reading the publisher spoke inbox. */
  issueNumber?: number;
  /** The publisher spoke has an issue repository configured. */
  agentEnabled?: true;
  draft?: {
    id: string;
    revision: number;
    state: 'review' | 'approved' | 'publishing' | 'published' | 'blocked';
    kind: 'bug' | 'feature' | 'refactor';
    priority: 'urgent' | 'high' | 'normal' | 'low';
    rationale: string;
    title: string;
    summary: string;
    issueTitle: string;
    issueBody: string;
    issueNumber?: number;
    relatedCount: number;
    problem?: string;
  };
}

export interface SupportProject {
  id: string;
  role: 'hub' | 'private';
  title: string;
  intakeOrigin: string;
  hubOrigin: string;
  allowedOrigins: string[];
}

export interface SupportProposal {
  title: string;
  summary: string;
  id: string;
  status: 'proposed';
  publishedAt: string;
}

export interface SupportProposalApproval {
  title: string;
  summary: string;
  /** Use this existing issue in the configured repository. */
  issueNumber?: number;
  /** Confirm distinct work when the suggested match is ambiguous. */
  distinct?: true;
  draftId?: string;
  draftRevision?: number;
  issueTitle?: string;
  issueBody?: string;
}

export interface SupportProposalText {
  title: string;
  summary: string;
}

export interface SupportReport {
  id: string;
  type: 'idea' | 'issue' | 'question' | 'general-feedback';
  message: string;
  path: string;
  attachments: Array<{
    name: string;
    type: 'image/png' | 'image/jpeg' | 'text/plain';
  }>;
  site: string;
  submittedAt: string;
  status: 'received' | 'under-review' | 'needs-clarification' | 'proposed' | 'closed';
  history: Array<{
    id: string;
    by: 'submitter' | 'maintainer';
    automated?: true;
    at: string;
    status?: 'received' | 'under-review' | 'needs-clarification' | 'proposed' | 'closed';
    message?: string;
  }>;
  proposalId?: string;
  milestone?: {
    id: string;
    state: 'in-progress' | 'delivered';
    at: string;
    phase?: 'implementing' | 'staging';
    phaseAt?: string;
    release?: {
      kind: 'published' | 'rehearsal';
      version: string;
      notesUrl: string;
    };
  };
}

export interface SupportRepositoryReview {
  issueNumber: number;
  title: string;
  open: boolean;
  priority: 'urgent' | 'high' | 'normal' | 'low';
  rationale: string;
}

export interface SupportSubmission {
  id: string;
  type: 'idea' | 'issue' | 'question' | 'general-feedback';
  message: string;
  path: string;
  attachments: Array<{
    name: string;
    type: 'image/png' | 'image/jpeg' | 'text/plain';
    data: string;
  }>;
}

export interface SupportTemplateDraft {
  kind: 'issue' | 'pull-request';
  reason: string;
  markdown: string;
}

export interface SupportWorkerLogin {
  verificationUrl: string;
  userCode: string;
}

export interface SupportWorkerStatus {
  state: 'disconnected' | 'idle' | 'working' | 'degraded';
  lastRunAt?: string;
  repositoryReviews?: Array<{
    issueNumber: number;
    title: string;
    open: boolean;
    priority: 'urgent' | 'high' | 'normal' | 'low';
    rationale: string;
  }>;
  templateDrafts?: Array<{
    kind: 'issue' | 'pull-request';
    reason: string;
    markdown: string;
  }>;
}

export interface TeamDevelopmentSubscription {
  status?: 'checkout' | 'scheduled' | 'active' | 'past-due' | 'canceled';
  startsAt?: string;
  nextPlan?: {
    id: string;
    title: string;
    currency: 'USD';
    amountMinor: number;
    monthlyCredits: number;
  };
  renews?: boolean;
  paidCapacity: number;
  allocatedCredits: number;
  availableCredits: number;
  checkoutUrl?: string;
  optedIn: boolean;
  profile?: {
    description: string;
    logoUrl?: string;
  };
}

export interface TeamWithRole {
  teamId: string;
  name: Slug;
  role: 'owner' | 'member';
}

export interface Version {
  name: 'control-plane';
  /** SemVer release tag for this build, or null for an untagged candidate. */
  version: (string | null);
  commit: string;
  buildTime: string;
  /** Installation role enforced by the running control plane. */
  installationRole?: 'hub' | 'private';
  providerContract: {
    name: 'infra.provider';
    version: string;
  };
}

export interface Whoami {
  /** The token `sub`. Never a secret. */
  subject: string;
  /** The `iss` that was checked against the pinned issuer. */
  issuer: string;
  /** The `aud` claim(s) that satisfied the required audience. */
  audience: string[];
  /** Authorized party (`azp` or `client_id`). */
  clientId: string;
  /** Empty when the token carries none; absence is not the same as `all`. */
  scope: string[];
  expiresAt: string;
  /** Always false, and asserted rather than implied: this token authenticates a platfolio user to platfolio and confers no authority over tenant infrastructure (docs/design/05 invariants). */
  tenantAuthority: false;
}

/**
 * The declared parameters of each operation, keyed by operationId. Path parameters are required because the
 * spec requires them; query parameters carry the optionality the spec gives them.
 *
 * GENERATED -- `pnpm run api:types:check` fails if this file stops reproducing from the committed spec.
 */
export interface ApiParameters {
  /** POST /api/v1/me/invitations/{invitationId}/accept */
  acceptInvitation: {
    invitationId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/bundle-acquisitions */
  acquireMarketplaceArtifactRelease: {
    installationId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/acquisitions */
  acquireMarketplacePlatformRelease: {
    installationId: string;
  };
  /** POST /api/v1/instances/{instanceId}/hosting/apply */
  applyInstanceHostingPlan: {
    instanceId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-restore */
  applyMarketplaceRecoveryRestore: {
    instanceId: string;
    operationId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-production */
  applyProductionMarketplaceRelease: {
    instanceId: string;
    operationId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply */
  applyStagingMarketplaceRelease: {
    instanceId: string;
    operationId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  attachHostedCustomDomain: {
    instanceId: string;
    environment: string;
    hostname: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches */
  authorizeHubInstallation: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/development */
  beginDevelopmentSubscription: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/checkout */
  beginMarketplaceCheckout: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/seller/onboard */
  beginMarketplaceSellerOnboarding: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/railway */
  beginStarterRailwayAuthorization: {
    teamId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/{capability} */
  bindCapability: {
    instanceId: string;
    capability: string;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/intent */
  bindSharedIdentity: {
    instanceId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/cancel-promotion */
  cancelMarketplacePromotion: {
    instanceId: string;
    operationId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/claim */
  claimEnrolledMarketplaceRelease: {
    installationId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/claim */
  claimFreeMarketplaceRelease: {
    teamId: string;
    installationId: string;
  };
  /** GET /api/v1/hosting/installation-authorization/callback */
  completeHubInstallationAuthorization: {
    state?: string;
    code?: string;
    iss?: string;
    error?: string;
  };
  /** GET /api/v1/railway/callback */
  completeStarterRailwayAuthorization: {
    state?: string;
    code?: string;
    iss?: string;
    error?: string;
  };
  /** PUT /api/v1/administration/mail */
  configureInstallationMail: Record<string, never>;
  /** PUT /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  connectMarketplaceInstallation: {
    teamId: string;
    installationId: string;
  };
  /** POST /api/v1/teams/{teamId}/support/agent */
  connectTeamSupportWorker: {
    teamId: string;
  };
  /** POST /api/v1/instances/{instanceId}/dispatches */
  createDispatch: {
    instanceId: string;
  };
  /** POST /api/v1/instances */
  createInstance: Record<string, never>;
  /** POST /api/v1/teams/{teamId}/invitations */
  createInvitation: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms */
  createMarketplacePlatform: {
    teamId: string;
  };
  /** POST /api/v1/instances/{instanceId}/notification-rules */
  createNotificationRule: {
    instanceId: string;
  };
  /** POST /api/v1/instances/{instanceId}/registry-keys */
  createPrivateRegistryKey: {
    instanceId: string;
  };
  /** POST /api/v1/teams/{teamId}/registry-ci-keys */
  createSpokeCiRegistryKey: {
    teamId: string;
  };
  /** POST /api/v1/teams */
  createTeam: Record<string, never>;
  /** DELETE /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  deleteNotificationRule: {
    instanceId: string;
    ruleId: string;
  };
  /** DELETE /api/v1/instances/{instanceId} */
  destroyInstance: {
    instanceId: string;
  };
  /** DELETE /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  detachHostedCustomDomain: {
    instanceId: string;
    environment: string;
    hostname: string;
  };
  /** DELETE /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  disconnectMarketplaceInstallation: {
    teamId: string;
    installationId: string;
  };
  /** DELETE /api/v1/teams/{teamId}/marketplace/seller */
  disconnectMarketplaceSeller: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/connection */
  enrollPrivateMarketplaceConnection: {
    teamId: string;
  };
  /** POST /api/v1/support/session */
  exchangeSupportHandoff: Record<string, never>;
  /** DELETE /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  forgetHubInstallation: {
    teamId: string;
    launchId: string;
  };
  /** GET /api/v1/me/emails */
  getAccountEmails: Record<string, never>;
  /** GET /api/v1/me/profile */
  getAccountProfile: Record<string, never>;
  /** GET /api/v1/me */
  getCurrentPerson: Record<string, never>;
  /** GET /api/v1/marketplace/development */
  getDevelopmentProgram: Record<string, never>;
  /** GET /api/v1/instances/{instanceId}/dispatches/{dispatchId} */
  getDispatchPlan: {
    instanceId: string;
    dispatchId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/catalog */
  getEnrolledMarketplaceCatalog: {
    installationId: string;
    format?: 'releases';
  };
  /** GET /api/v1/support/reports/{reportId}/credits */
  getFeedbackCredits: {
    reportId: string;
  };
  /** GET /healthz */
  getHealth: Record<string, never>;
  /** GET /api/v1/instances/{instanceId}/status */
  getHostedAppStatus: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  getHostedStarterBrand: {
    instanceId: string;
    environment: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/first-sign-in/{environment} */
  getHubInstallationFirstSignIn: {
    teamId: string;
    launchId: string;
    environment: 'staging' | 'production';
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  getHubInstallationLaunch: {
    teamId: string;
    launchId: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-offer */
  getHubInstallationOffer: {
    teamId: string;
  };
  /** GET /api/v1/auth/hub */
  getHubSignIn: Record<string, never>;
  /** GET /api/v1/administration/mail */
  getInstallationMail: Record<string, never>;
  /** GET /api/v1/instances/{instanceId} */
  getInstance: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/environments/{environment} */
  getInstanceEnvironment: {
    instanceId: string;
    environment: string;
  };
  /** GET /api/v1/instances/{instanceId}/hosting */
  getInstanceHostingState: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/latest-attestation */
  getLatestAttestation: {
    instanceId: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/orders/{orderId} */
  getMarketplaceOrder: {
    teamId: string;
    orderId: string;
  };
  /** GET /api/v1/marketplace/platforms/{platformId}/purchase */
  getMarketplacePurchaseOptions: {
    platformId: string;
  };
  /** GET /api/v1/instances/{instanceId}/release-updates/{operationId} */
  getMarketplaceReleaseUpdate: {
    instanceId: string;
    operationId: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/seller */
  getMarketplaceSeller: {
    teamId: string;
  };
  /** GET /api/v1/me/hub-identity */
  getMyHubIdentity: Record<string, never>;
  /** GET /api/v1/me/notification-email */
  getMyNotificationEmail: Record<string, never>;
  /** GET /api/v1/support/reports/{reportId}/attachments/{index} */
  getMySupportAttachment: {
    reportId: string;
    index: string;
  };
  /** GET /api/v1/support/votes */
  getPersonalProposalBallot: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/marketplace/connection */
  getPrivateMarketplaceConnection: {
    teamId: string;
  };
  /** GET /api/v1/instances/{instanceId}/marketplace-copy */
  getPrivateMarketplaceCopy: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/registry-release */
  getPrivateRegistryRelease: {
    instanceId: string;
  };
  /** GET /api/v1/setup */
  getPrivateSetup: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  getProposalDelivery: {
    teamId: string;
    proposalId: string;
  };
  /** GET /api/v1/marketplace/catalog */
  getPublicMarketplaceCatalog: Record<string, never>;
  /** GET /readyz */
  getReady: Record<string, never>;
  /** GET /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  getSharedIdentityClient: {
    instanceId: string;
    environment: 'production' | 'staging';
  };
  /** GET /api/v1/teams/{teamId}/starter-launch */
  getStarterLaunch: {
    teamId: string;
    template?: 'shared-identity' | 'starter-worker';
  };
  /** GET /api/v1/teams/{teamId}/starter-launch/setup */
  getStarterLaunchSetup: {
    teamId: string;
  };
  /** GET /status */
  getStatus: Record<string, never>;
  /** GET /api/v1/support/project */
  getSupportProject: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/support/agent/configuration */
  getTeamAgentConfiguration: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/development */
  getTeamDevelopmentSubscription: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/hub-sign-in */
  getTeamHubSignIn: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/support/votes */
  getTeamProposalBallot: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/support/reports/{reportId}/attachments/{index} */
  getTeamSupportAttachment: {
    teamId: string;
    reportId: string;
    index: string;
  };
  /** GET /api/v1/teams/{teamId}/support/agent */
  getTeamSupportWorker: {
    teamId: string;
  };
  /** GET /version */
  getVersion: Record<string, never>;
  /** GET /api/v1/whoami */
  getWhoami: Record<string, never>;
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao */
  initializeStarterOpenBao: {
    teamId: string;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/uploads */
  issueGitHubMarketplaceUpload: {
    intentId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/enrollment */
  issueMarketplaceEnrollment: {
    teamId: string;
    installationId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/pulls */
  issueMarketplacePullGrant: {
    installationId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/uploads */
  issueMarketplaceUploadGrant: {
    teamId: string;
    platformId: string;
  };
  /** POST /api/v1/support/handoffs */
  issueSupportHandoff: Record<string, never>;
  /** POST /api/v1/instances/{instanceId}/marketplace-copy */
  keepPrivateMarketplaceCopy: {
    instanceId: string;
  };
  /** PUT /api/v1/me/hub-identity */
  linkMyHubIdentity: Record<string, never>;
  /** GET /api/v1/audit */
  listAudit: {
    limit?: number;
  };
  /** GET /api/v1/capabilities */
  listAvailableCapabilities: {
    capability?: string;
  };
  /** GET /api/v1/instances/{instanceId}/bindings */
  listBindings: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/consumers */
  listConsumers: {
    instanceId: string;
  };
  /** GET /api/v1/marketplace/development/contributors */
  listDevelopmentContributors: Record<string, never>;
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/custom-domains */
  listHostedCustomDomains: {
    instanceId: string;
    environment: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches */
  listHubInstallationLaunches: {
    teamId: string;
  };
  /** GET /api/v1/templates */
  listInstallableTemplates: Record<string, never>;
  /** GET /api/v1/instances */
  listInstances: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/invitations */
  listInvitations: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installations */
  listMarketplaceInstallations: {
    teamId: string;
  };
  /** GET /api/v1/marketplace/projects/{projectId}/offers */
  listMarketplaceOffers: {
    projectId: string;
  };
  /** GET /api/v1/marketplace/platforms/{platformId}/releases */
  listMarketplacePlatformReleases: {
    platformId: string;
  };
  /** GET /api/v1/marketplace/platforms */
  listMarketplacePlatforms: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/marketplace/seller/orders */
  listMarketplaceSellerOrders: {
    teamId: string;
  };
  /** GET /api/v1/me/invitations */
  listMyInvitations: Record<string, never>;
  /** GET /api/v1/me/notifications */
  listMyNotifications: Record<string, never>;
  /** GET /api/v1/support/reports */
  listMySupportReports: Record<string, never>;
  /** GET /api/v1/instances/{instanceId}/registry-keys */
  listPrivateRegistryKeys: {
    instanceId: string;
  };
  /** GET /api/v1/support/ranking */
  listProposalRanking: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/support/reviews */
  listProposalReviewQueue: {
    teamId: string;
  };
  /** GET /api/v1/instances/{instanceId}/secrets */
  listSecretPresence: {
    instanceId: string;
    environment: string;
    service: string;
  };
  /** GET /api/v1/teams/{teamId}/registry-ci-keys */
  listSpokeCiRegistryKeys: {
    teamId: string;
  };
  /** GET /api/v1/support/proposals */
  listSupportProposals: Record<string, never>;
  /** GET /api/v1/teams/{teamId}/activity */
  listTeamActivity: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/members */
  listTeamMembers: {
    teamId: string;
  };
  /** GET /api/v1/teams/{teamId}/support/reports */
  listTeamSupportReports: {
    teamId: string;
  };
  /** GET /api/v1/teams */
  listTeams: Record<string, never>;
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/maintenance */
  maintainHubInstallation: {
    teamId: string;
    launchId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  placeSharedIdentityClient: {
    instanceId: string;
    environment: 'production' | 'staging';
  };
  /** POST /api/v1/attestations */
  postAttestation: Record<string, never>;
  /** POST /api/v1/teams/{teamId}/marketplace/installs */
  preparePrivateMarketplaceInstall: {
    teamId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/ci/releases */
  prepareSpokeMarketplaceRelease: {
    teamId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/promote */
  promoteMarketplaceRelease: {
    instanceId: string;
  };
  /** POST /api/v1/instances/{instanceId}/capability */
  publishCapability: {
    instanceId: string;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/bundles */
  publishGitHubMarketplaceBundle: {
    intentId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/bundles */
  publishMarketplaceArtifactBundle: {
    teamId: string;
    platformId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/releases */
  publishMarketplacePlatformRelease: {
    teamId: string;
    platformId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/releases */
  publishMarketplaceRelease: {
    teamId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/capability/identity */
  publishSharedIdentityCapability: {
    instanceId: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/reports/{reportId}/proposal */
  publishSupportProposal: {
    teamId: string;
    reportId: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/proposals/{proposalId}/editions */
  publishSupportProposalEdition: {
    teamId: string;
    proposalId: string;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/development/contributor */
  putDevelopmentContributor: {
    teamId: string;
  };
  /** PUT /api/v1/support/reports/{reportId}/credits */
  putFeedbackCredits: {
    reportId: string;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision} */
  putMarketplaceOfferRevision: {
    teamId: string;
    offerId: string;
    revision: number;
  };
  /** PUT /api/v1/support/votes */
  putPersonalProposalBallot: Record<string, never>;
  /** PUT /api/v1/instances/{instanceId}/plan */
  putPlan: {
    instanceId: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  putProposalDelivery: {
    teamId: string;
    proposalId: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId} */
  putProposalReview: {
    teamId: string;
    proposalId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/secrets/{name} */
  putSecret: {
    instanceId: string;
    name: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/votes */
  putTeamProposalBallot: {
    teamId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/receipt-artifacts */
  readMarketplaceReceiptArtifacts: {
    installationId: string;
  };
  /** GET /api/v1/instances/{instanceId}/release-updates */
  readStagingMarketplaceRelease: {
    instanceId: string;
  };
  /** GET /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  readStagingRecoveryCheckpoints: {
    instanceId: string;
  };
  /** POST /api/v1/marketplace/connect-webhook */
  receiveMarketplaceConnectEvent: Record<string, never>;
  /** POST /api/v1/marketplace/payment-webhook */
  receiveMarketplacePaymentEvent: Record<string, never>;
  /** PUT /api/v1/support/proposals/{proposalId}/delivery */
  receiveProposalDelivery: {
    proposalId: string;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/status */
  receiveProposalReviewStatus: {
    proposalId: string;
  };
  /** PUT /api/v1/support/proposals/{proposalId} */
  receiveSupportProposal: {
    proposalId: string;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/editions */
  receiveSupportProposalEdition: {
    proposalId: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/orders/{orderId}/reconcile */
  reconcileMarketplaceOrder: {
    teamId: string;
    orderId: string;
  };
  /** POST /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  recordStagingRecoveryCheckpoint: {
    instanceId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/enrollment */
  redeemMarketplaceEnrollment: {
    installationId: string;
  };
  /** POST /api/v1/support/handoffs/redeem */
  redeemSupportHandoff: Record<string, never>;
  /** POST /api/v1/instances/{instanceId}/environments/{environment}/deployments */
  redeployHostedStarter: {
    instanceId: string;
    environment: string;
  };
  /** POST /api/v1/instances/{instanceId}/redeploy */
  redeployInstance: {
    instanceId: string;
  };
  /** POST /api/v1/marketplace/installation-sign-in-client */
  registerInstallationSignInClient: Record<string, never>;
  /** POST /api/v1/instances/{instanceId}/plan/from-repository */
  registerPlanFromRepository: {
    instanceId: string;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/delivery/recipients */
  relayProposalRecipients: {
    proposalId: string;
  };
  /** POST /api/v1/instances/{instanceId}/hosting/removal */
  removeInstanceHosting: {
    instanceId: string;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/remove */
  removeStarterLaunch: {
    teamId: string;
    template?: 'shared-identity' | 'starter-worker';
  };
  /** DELETE /api/v1/teams/{teamId}/members/{personId} */
  removeTeamMember: {
    teamId: string;
    personId: string;
  };
  /** POST /api/v1/support/reports/{reportId}/reply */
  replyToSupportReport: {
    reportId: string;
  };
  /** POST /api/v1/instances/{instanceId}/artifacts */
  reportArtifact: {
    instanceId: string;
  };
  /** POST /api/v1/me/email-actions */
  requestAccountEmailAction: Record<string, never>;
  /** POST /api/v1/instances/{instanceId}/release-updates/restore */
  restoreMarketplaceRelease: {
    instanceId: string;
  };
  /** POST /api/v1/teams/{teamId}/support/reports/{reportId}/review */
  reviewSupportReport: {
    teamId: string;
    reportId: string;
  };
  /** DELETE /api/v1/instances/{instanceId}/capability/{capability}/shares/{toTeamId} */
  revokeCapabilityShare: {
    instanceId: string;
    capability: string;
    toTeamId: string;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/disconnect */
  revokeEnrolledMarketplaceCredential: {
    installationId: string;
  };
  /** DELETE /api/v1/teams/{teamId}/invitations/{invitationId} */
  revokeInvitation: {
    teamId: string;
    invitationId: string;
  };
  /** DELETE /api/v1/instances/{instanceId}/registry-keys/{keyId} */
  revokePrivateRegistryKey: {
    instanceId: string;
    keyId: string;
  };
  /** DELETE /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  revokeSharedIdentityClient: {
    instanceId: string;
    environment: 'production' | 'staging';
  };
  /** DELETE /api/v1/teams/{teamId}/registry-ci-keys/{keyId} */
  revokeSpokeCiRegistryKey: {
    teamId: string;
    keyId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/rollback */
  rollbackStagingMarketplaceRelease: {
    instanceId: string;
  };
  /** PUT /api/v1/teams/{teamId}/support/agent/configuration */
  saveTeamAgentConfiguration: {
    teamId: string;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/maintenance */
  setMarketplaceMaintenance: {
    teamId: string;
    platformId: string;
  };
  /** PUT /api/v1/support/credit-reservations/{reservationId} */
  settleFeedbackCredits: {
    reservationId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/capability/{capability}/shares */
  shareCapability: {
    instanceId: string;
    capability: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/stage */
  stageMarketplaceRelease: {
    instanceId: string;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  startHubInstallation: {
    teamId: string;
    launchId: string;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch */
  startStarterLaunch: {
    teamId: string;
    template?: 'shared-identity' | 'starter-worker';
  };
  /** POST /api/v1/support/reports */
  submitSupportReport: Record<string, never>;
  /** POST /api/v1/instances/{instanceId}/registry-release */
  syncPrivateRegistryRelease: {
    instanceId: string;
  };
  /** POST /api/v1/teams/{teamId}/support/reviews/{proposalId}/sync */
  syncProposalReview: {
    teamId: string;
    proposalId: string;
  };
  /** POST /api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger */
  triggerDispatch: {
    instanceId: string;
    dispatchId: string;
  };
  /** DELETE /api/v1/instances/{instanceId}/bindings/{capability} */
  unbindCapability: {
    instanceId: string;
    capability: string;
  };
  /** DELETE /api/v1/me/hub-identity/{subject} */
  unlinkMyHubIdentity: {
    subject: string;
    issuer?: string;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao/unlock */
  unlockStarterOpenBao: {
    teamId: string;
  };
  /** POST /api/v1/me/emails */
  updateAccountEmails: Record<string, never>;
  /** PUT /api/v1/me/profile */
  updateAccountProfile: Record<string, never>;
  /** PATCH /api/v1/teams/{teamId}/marketplace/development */
  updateDevelopmentSubscription: {
    teamId: string;
  };
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  updateHostedStarterBrand: {
    instanceId: string;
    environment: string;
  };
  /** PUT /api/v1/teams/{teamId}/hub-sign-in */
  updateHubSignIn: {
    teamId: string;
  };
  /** PUT /api/v1/me/notification-email */
  updateMyNotificationEmail: Record<string, never>;
  /** PUT /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  updateNotificationRule: {
    instanceId: string;
    ruleId: string;
  };
  /** PATCH /api/v1/teams/{teamId}/members/{personId} */
  updateTeamMemberRole: {
    teamId: string;
    personId: string;
  };
}

/**
 * Typed JSON request bodies keyed by operationId. Operations without a JSON schema are absent.
 * Signed processor notifications use raw bytes and are outside the JSON SDK body types.
 *
 * GENERATED -- `pnpm run api:types:check` fails if this file stops reproducing from the committed spec.
 */
export interface ApiRequestBodies {
  /** POST /api/v1/me/invitations/{invitationId}/accept */
  acceptInvitation: Record<string, never>;
  /** POST /api/v1/marketplace/installations/{installationId}/bundle-acquisitions */
  acquireMarketplaceArtifactRelease: MarketplacePlatformAcquisitionInput;
  /** POST /api/v1/marketplace/installations/{installationId}/acquisitions */
  acquireMarketplacePlatformRelease: MarketplacePlatformAcquisitionInput;
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches */
  authorizeHubInstallation: {
    installationId?: string;
    /** The browser action to resume after authorization. */
    resume?: ({
      action: 'launch' | 'wipe';
    } | {
      action: 'update';
      environment: 'staging' | 'production';
    });
  };
  /** POST /api/v1/teams/{teamId}/marketplace/development */
  beginDevelopmentSubscription: ({
    requestId: string;
    planId: string;
  } | {
    requestId: string;
    paidCreditQuantity: number;
  });
  /** POST /api/v1/teams/{teamId}/marketplace/checkout */
  beginMarketplaceCheckout: MarketplaceCheckoutInput;
  /** POST /api/v1/teams/{teamId}/starter-launch/railway */
  beginStarterRailwayAuthorization: {
    returnPath: string;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/{capability} */
  bindCapability: {
    providerInstanceId: string;
    destinations: Array<{
      output: string;
      into: string[];
    }>;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/intent */
  bindSharedIdentity: {
    providerInstanceId: string;
    clientType: 'public' | 'confidential';
  };
  /** PUT /api/v1/administration/mail */
  configureInstallationMail: {
    host: string;
    port: number;
    user: string;
    password: string;
    from: string;
  };
  /** POST /api/v1/instances/{instanceId}/dispatches */
  createDispatch: {
    action?: 'apply' | 'check' | 'drift' | 'suspend' | 'export';
    environment?: string;
  };
  /** POST /api/v1/instances */
  createInstance: {
    teamId: string;
    name: string;
    /** Catalog identifier, e.g. starter-web */
    template: string;
    /** An installed hosting provider identifier. */
    provider?: string;
    templateRef?: {
      repo: string;
      commitSha: string;
    };
  };
  /** POST /api/v1/teams/{teamId}/invitations */
  createInvitation: {
    email: string;
    role?: 'owner' | 'member';
    ttlDays?: number;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms */
  createMarketplacePlatform: MarketplacePlatformCreation;
  /** POST /api/v1/instances/{instanceId}/notification-rules */
  createNotificationRule: {
    event: 'deployment-failed' | 'app-outage' | 'secret-updated';
    enabled: boolean;
    environment?: string;
  };
  /** POST /api/v1/instances/{instanceId}/registry-keys */
  createPrivateRegistryKey: PrivateRegistryKeyInput;
  /** POST /api/v1/teams/{teamId}/registry-ci-keys */
  createSpokeCiRegistryKey: SpokeCiRegistryKeyInput;
  /** POST /api/v1/teams */
  createTeam: {
    name: Slug;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/connection */
  enrollPrivateMarketplaceConnection: {
    handoff: string;
  };
  /** POST /api/v1/support/session */
  exchangeSupportHandoff: {
    origin: string;
    frameNonce?: string;
    issuer: 'hub' | 'private';
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao */
  initializeStarterOpenBao: {
    publicKey: string;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/uploads */
  issueGitHubMarketplaceUpload: MarketplaceArtifactVersion;
  /** POST /api/v1/marketplace/installations/{installationId}/pulls */
  issueMarketplacePullGrant: MarketplacePlatformAcquisitionInput;
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/uploads */
  issueMarketplaceUploadGrant: MarketplaceArtifactVersion;
  /** POST /api/v1/support/handoffs */
  issueSupportHandoff: {
    origin: string;
    frameNonce?: string;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/maintenance */
  maintainHubInstallation: ({
    action: 'update';
    environment: 'staging' | 'production';
    revision: string;
  } | {
    action: 'wipe';
    confirmation: string;
  });
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  placeSharedIdentityClient: {
    providerEnvironment: 'production' | 'staging';
    /** Optional initial customer configuration. Seal only the realm manager client ID and secret to the private worker key returned by the owner setup operation. */
    setup?: {
      issuer: string;
      redirectUri: string;
      realmGrant: string;
    };
  };
  /** POST /api/v1/attestations */
  postAttestation: Attestation;
  /** POST /api/v1/teams/{teamId}/marketplace/installs */
  preparePrivateMarketplaceInstall: MarketplaceInstallInput;
  /** POST /api/v1/teams/{teamId}/marketplace/ci/releases */
  prepareSpokeMarketplaceRelease: {
    repositoryId: string;
    repository: string;
    branch: string;
    commit: string;
    platform: MarketplacePlatformCreation;
    version: string;
    offer: 'free' | 'maintenance';
    spokeDigest: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/promote */
  promoteMarketplaceRelease: MarketplacePromoteReleaseInput;
  /** POST /api/v1/instances/{instanceId}/capability */
  publishCapability: {
    capability: string;
    outputs?: Array<{
      output: string;
      kind: 'url' | 'value' | 'secret';
      state?: 'not-issued' | 'issued-and-placed' | 'placement-unknown' | 're-issue-required';
    }>;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/bundles */
  publishGitHubMarketplaceBundle: MarketplaceBundlePublication;
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/bundles */
  publishMarketplaceArtifactBundle: MarketplaceBundlePublication;
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/releases */
  publishMarketplacePlatformRelease: MarketplacePlatformPublication;
  /** POST /api/v1/teams/{teamId}/marketplace/releases */
  publishMarketplaceRelease: MarketplaceReleasePublication;
  /** PUT /api/v1/teams/{teamId}/support/reports/{reportId}/proposal */
  publishSupportProposal: SupportProposalApproval;
  /** PUT /api/v1/teams/{teamId}/support/proposals/{proposalId}/editions */
  publishSupportProposalEdition: PublicProposalEditionInput;
  /** PUT /api/v1/teams/{teamId}/marketplace/development/contributor */
  putDevelopmentContributor: {
    action: 'preview' | 'publish' | 'withdraw';
    profile: DevelopmentContributorProfile;
  };
  /** PUT /api/v1/support/reports/{reportId}/credits */
  putFeedbackCredits: FeedbackCreditInput;
  /** PUT /api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision} */
  putMarketplaceOfferRevision: MarketplaceOfferInput;
  /** PUT /api/v1/support/votes */
  putPersonalProposalBallot: ProposalBallotInput;
  /** PUT /api/v1/instances/{instanceId}/plan */
  putPlan: {
    /** An InfraPlan, whose own `planHash` is the authority. Carries topology and digests; never a credential value (D4). */
    plan: Record<string, never>;
  };
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  putProposalDelivery: ProposalDeliveryInput;
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId} */
  putProposalReview: ProposalReviewInput;
  /** PUT /api/v1/instances/{instanceId}/secrets/{name} */
  putSecret: {
    service: string;
    environment: string;
    /** The credential. Never returned by any endpoint; never written to the audit record. */
    value: string;
    /** What the write does to the RUNNING service. The default, `suppress`, writes the variable and leaves the container alone -- the behaviour every delivery had before this field existed, and still the default, because a platform that cannot read a value back (D4) must not silently restart things on a write that changed nothing. `auto` sends the write without Railway's `skipDeploys` suppression and lets the provider's own comparison decide. Measured 2026-11-15 in docs/research/: a changed value started a new deployment on its own; an identical value started nothing. So the restart is triggered by the party that holds the value, and platfolio never stores, reads, or hashes one -- which is the tradeoff this design accepts in exchange for keeping D4 intact. */
    refresh?: 'suppress' | 'auto';
  };
  /** PUT /api/v1/teams/{teamId}/support/votes */
  putTeamProposalBallot: ProposalBallotInput;
  /** POST /api/v1/marketplace/installations/{installationId}/receipt-artifacts */
  readMarketplaceReceiptArtifacts: MarketplaceAcquisitionLookup;
  /** PUT /api/v1/support/proposals/{proposalId}/delivery */
  receiveProposalDelivery: ProposalMilestone;
  /** PUT /api/v1/support/proposals/{proposalId}/status */
  receiveProposalReviewStatus: ProposalStatus;
  /** PUT /api/v1/support/proposals/{proposalId} */
  receiveSupportProposal: SupportProposalText;
  /** PUT /api/v1/support/proposals/{proposalId}/editions */
  receiveSupportProposalEdition: PublicProposalEditionInput;
  /** POST /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  recordStagingRecoveryCheckpoint: MarketplaceRecoveryInput;
  /** POST /api/v1/marketplace/installations/{installationId}/enrollment */
  redeemMarketplaceEnrollment: {
    registryDigest: string;
  };
  /** POST /api/v1/support/handoffs/redeem */
  redeemSupportHandoff: SupportHandoff;
  /** POST /api/v1/instances/{instanceId}/redeploy */
  redeployInstance: {
    environment: 'production' | 'staging' | 'preview';
    service?: string;
  };
  /** POST /api/v1/instances/{instanceId}/plan/from-repository */
  registerPlanFromRepository: {
    /** Manifest location within the repository. Default `compose.yaml`. */
    path?: string;
    /** The pinned production overlay. Default `compose.prod.yaml`. Absent is allowed only when every service in `path` already carries a digest; otherwise the refusal says which service is unpinned. */
    overlayPath?: string;
    /** YAML or JSON with separate Platfolio deployment settings. Commit references and secret names only. */
    configuration?: string;
    /** Environments to plan. Omit to include every enabled environment. */
    environments?: ('staging' | 'production')[];
  };
  /** PUT /api/v1/support/proposals/{proposalId}/delivery/recipients */
  relayProposalRecipients: ProposalNoticeRecipients;
  /** POST /api/v1/instances/{instanceId}/hosting/removal */
  removeInstanceHosting: HostingRemovalRequest;
  /** POST /api/v1/teams/{teamId}/starter-launch/remove */
  removeStarterLaunch: {
    data: 'keep' | 'wipe';
    confirmation?: string;
  };
  /** POST /api/v1/support/reports/{reportId}/reply */
  replyToSupportReport: {
    id: string;
    message: string;
  };
  /** POST /api/v1/instances/{instanceId}/artifacts */
  reportArtifact: {
    /** The compose service name this artifact belongs to. */
    service: string;
    /** Repository without tag or digest, e.g. `ghcr.io/acme/widget`. */
    image: string;
    /** The immutable identity. A tag is not accepted, because a tag is a thing that moves. */
    digest: string;
    /** Commit the artifact was built from, when the builder knows it. */
    sourceRef?: string;
    version?: string;
  };
  /** POST /api/v1/me/email-actions */
  requestAccountEmailAction: {
    action: 'verify-primary' | 'reset-password';
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/restore */
  restoreMarketplaceRelease: MarketplaceRestoreReleaseInput;
  /** POST /api/v1/teams/{teamId}/support/reports/{reportId}/review */
  reviewSupportReport: {
    id: string;
    status: 'received' | 'under-review' | 'needs-clarification' | 'closed';
    message?: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/rollback */
  rollbackStagingMarketplaceRelease: MarketplaceStageReleaseInput;
  /** PUT /api/v1/teams/{teamId}/support/agent/configuration */
  saveTeamAgentConfiguration: AgentConfigurationInput;
  /** PUT /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/maintenance */
  setMarketplaceMaintenance: MarketplaceMaintenanceInput;
  /** PUT /api/v1/support/credit-reservations/{reservationId} */
  settleFeedbackCredits: FeedbackCreditCommand;
  /** PUT /api/v1/instances/{instanceId}/capability/{capability}/shares */
  shareCapability: {
    /** A team id, or `*` to offer it to every team. Recorded, never implied. */
    toTeamId: string;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/stage */
  stageMarketplaceRelease: MarketplaceStageReleaseInput;
  /** PUT /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  startHubInstallation: InstallationLaunchInput;
  /** POST /api/v1/teams/{teamId}/starter-launch */
  startStarterLaunch: {
    release?: MarketplaceReleaseSelection;
    /** Shared Identity bootstrap material encrypted to the private worker for first setup. Restoring a verified installation uses its existing database and credentials. */
    bootstrap?: string;
  };
  /** POST /api/v1/support/reports */
  submitSupportReport: SupportSubmission;
  /** POST /api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger */
  triggerDispatch: {
    /** Branch or tag GitHub should run on. Not the plan's commit: a workflow run belongs to a branch, and the digest it must satisfy travels as an input. */
    ref: string;
    /** Workflow file name. Default `platfolio-managed.yml`. */
    workflow?: string;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao/unlock */
  unlockStarterOpenBao: {
    recovery: string;
    /** Explicitly complete a pending Shamir-to-static seal migration. */
    migrate?: true;
  };
  /** POST /api/v1/me/emails */
  updateAccountEmails: ({
    action: 'add' | 'make-primary' | 'remove';
    email: string;
  } | {
    action: 'verify';
    email: string;
    code: string;
  });
  /** PUT /api/v1/me/profile */
  updateAccountProfile: {
    username: string;
    displayName: string;
    /** HTTPS image URL or an empty string to remove it. */
    avatarUrl?: string;
  };
  /** PATCH /api/v1/teams/{teamId}/marketplace/development */
  updateDevelopmentSubscription: ({
    action: 'change-plan';
    planId: string;
  } | {
    action: 'change-quantity';
    paidCreditQuantity: number;
  } | {
    action: 'cancel-renewal';
  });
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  updateHostedStarterBrand: StarterBrandChange;
  /** PUT /api/v1/teams/{teamId}/hub-sign-in */
  updateHubSignIn: {
    enabled: boolean;
  };
  /** PUT /api/v1/me/notification-email */
  updateMyNotificationEmail: {
    enabled: boolean;
  };
  /** PUT /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  updateNotificationRule: {
    event: 'deployment-failed' | 'app-outage' | 'secret-updated';
    enabled: boolean;
    environment?: string;
  };
  /** PATCH /api/v1/teams/{teamId}/members/{personId} */
  updateTeamMemberRole: {
    role: 'owner' | 'member';
  };
}

/**
 * Every response body the spec declares, per operation and status code. A status with no content -- the 204
 * that secret delivery answers with -- is `void`: the spec says there is no body, which is a different claim
 * from an unchecked one.
 *
 * GENERATED -- `pnpm run api:types:check` fails if this file stops reproducing from the committed spec.
 */
export interface ApiResponses {
  /** POST /api/v1/me/invitations/{invitationId}/accept */
  acceptInvitation: {
    '200': {
      teamId: string;
      role: 'owner' | 'member';
      personId: string;
    };
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/bundle-acquisitions */
  acquireMarketplaceArtifactRelease: {
    '200': MarketplaceArtifactAcquisition;
    '400': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/acquisitions */
  acquireMarketplacePlatformRelease: {
    '200': MarketplacePlatformAcquisition;
    '400': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/hosting/apply */
  applyInstanceHostingPlan: {
    '200': ApplyResult;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-restore */
  applyMarketplaceRecoveryRestore: {
    '200': MarketplaceReleaseUpdateStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-production */
  applyProductionMarketplaceRelease: {
    '200': MarketplaceReleaseUpdateStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply */
  applyStagingMarketplaceRelease: {
    '200': MarketplaceReleaseUpdateStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  attachHostedCustomDomain: {
    '200': HostedCustomDomain;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches */
  authorizeHubInstallation: {
    '201': {
      id: string;
      authorizationUrl: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/development */
  beginDevelopmentSubscription: {
    '200': TeamDevelopmentSubscription;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/checkout */
  beginMarketplaceCheckout: {
    '200': MarketplaceCheckout;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/seller/onboard */
  beginMarketplaceSellerOnboarding: {
    '200': {
      url: string;
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/railway */
  beginStarterRailwayAuthorization: {
    '200': {
      authorizationUrl: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/{capability} */
  bindCapability: {
    '200': BindingRecord;
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/intent */
  bindSharedIdentity: {
    '200': BindingRecord;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/cancel-promotion */
  cancelMarketplacePromotion: {
    '200': MarketplaceReleaseUpdateStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/claim */
  claimEnrolledMarketplaceRelease: {
    '200': {
      installationId: string;
      template: 'starter-web';
      repo: string;
      version: string;
      revision: string;
      priceMinor: 0;
    };
    '400': Error;
    '404': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/claim */
  claimFreeMarketplaceRelease: {
    '200': {
      installationId: string;
      template: 'starter-web';
      repo: string;
      version: string;
      revision: string;
      priceMinor: 0;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/hosting/installation-authorization/callback */
  completeHubInstallationAuthorization: {
    '303': void;
    '404': Error;
  };
  /** GET /api/v1/railway/callback */
  completeStarterRailwayAuthorization: {
    '303': void;
    '404': Error;
  };
  /** PUT /api/v1/administration/mail */
  configureInstallationMail: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  connectMarketplaceInstallation: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/teams/{teamId}/support/agent */
  connectTeamSupportWorker: {
    '200': SupportWorkerLogin;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/dispatches */
  createDispatch: {
    '201': {
      intent: DispatchIntent;
    };
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** POST /api/v1/instances */
  createInstance: {
    '201': Instance;
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** POST /api/v1/teams/{teamId}/invitations */
  createInvitation: {
    '201': {
      invitation: Invitation;
      delivery: {
        sent: boolean;
        reason?: string;
      };
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms */
  createMarketplacePlatform: {
    '201': MarketplacePublisherPlatform;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/instances/{instanceId}/notification-rules */
  createNotificationRule: {
    '201': NotificationRule;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/instances/{instanceId}/registry-keys */
  createPrivateRegistryKey: {
    '201': IssuedPrivateRegistryKey;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/registry-ci-keys */
  createSpokeCiRegistryKey: {
    '201': IssuedSpokeCiRegistryKey;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams */
  createTeam: {
    '201': TeamWithRole;
    '400': Error;
    '401': Error;
    '409': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  deleteNotificationRule: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** DELETE /api/v1/instances/{instanceId} */
  destroyInstance: {
    '202': {
      instanceId: string;
      state: 'deprovisioning';
      recorded: true;
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  detachHostedCustomDomain: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  disconnectMarketplaceInstallation: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/marketplace/seller */
  disconnectMarketplaceSeller: {
    '200': MarketplaceSeller;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/connection */
  enrollPrivateMarketplaceConnection: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/support/session */
  exchangeSupportHandoff: {
    '200': {
      sessionCredential: string;
      expiresAt: string;
    };
    '400': Error;
    '401': Error;
    '404': Error;
    '503': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  forgetHubInstallation: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** GET /api/v1/me/emails */
  getAccountEmails: {
    '200': AccountEmails;
    '401': Error;
    '403': Error;
    '503': void;
  };
  /** GET /api/v1/me/profile */
  getAccountProfile: {
    '200': {
      username: string;
      displayName: string;
      email: string;
      emailVerified: boolean;
      avatarUrl?: string;
    };
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** GET /api/v1/me */
  getCurrentPerson: {
    '200': CurrentPerson;
    '401': Error;
  };
  /** GET /api/v1/marketplace/development */
  getDevelopmentProgram: {
    '200': DevelopmentProgram;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/dispatches/{dispatchId} */
  getDispatchPlan: {
    '200': {
      plan: Record<string, never>;
      planHash: string;
      issuedAt: string;
      expiresAt: string;
    };
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/catalog */
  getEnrolledMarketplaceCatalog: {
    '200': MarketplaceRelease[];
    '400': Error;
    '404': Error;
  };
  /** GET /api/v1/support/reports/{reportId}/credits */
  getFeedbackCredits: {
    '200': FeedbackCreditView;
    '401': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /healthz */
  getHealth: {
    '200': Health;
  };
  /** GET /api/v1/instances/{instanceId}/status */
  getHostedAppStatus: {
    '200': {
      environment: 'staging';
      state: 'checking' | 'up' | 'down' | 'paused' | 'removed';
      checkedAt?: string;
      updates: Array<{
        id: string;
        at: string;
        state: 'down' | 'up' | 'paused' | 'removed';
      }>;
    };
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  getHostedStarterBrand: {
    '200': {
      value: (string | null);
      state: 'ready' | 'deploying' | 'failed';
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/first-sign-in/{environment} */
  getHubInstallationFirstSignIn: {
    '200': {
      temporaryPassword: string;
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '503': void;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  getHubInstallationLaunch: {
    '200': HubInstallationLaunch;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-offer */
  getHubInstallationOffer: {
    '200': {
      provider: string;
      revision: string;
      managedFirstSignIn?: boolean;
    };
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/auth/hub */
  getHubSignIn: {
    '200': {
      enabled: boolean;
      issuer?: string;
      clientId?: string;
      scope?: string;
    };
    '503': Error;
  };
  /** GET /api/v1/administration/mail */
  getInstallationMail: {
    '200': {
      canConfigure: boolean;
      configured: boolean;
      /** Active SMTP settings visible to the local installation administrator. */
      relay?: {
        host: string;
        port: number;
        user?: string;
        from?: string;
      };
    };
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId} */
  getInstance: {
    '200': InstanceResponse;
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/environments/{environment} */
  getInstanceEnvironment: {
    '200': {
      planned: boolean;
      hosting?: HostedStarter;
      services: Array<{
        name: string;
        secrets: string[];
      }>;
      domains: Array<{
        host: string;
        service: string;
      }>;
      deployments: Array<{
        id: string;
        result: 'ok' | 'partial' | 'failed' | 'noop';
        reportedAt: string;
        commit?: string;
        problem?: string;
      }>;
    };
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/hosting */
  getInstanceHostingState: {
    '200': StateSnapshot;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/latest-attestation */
  getLatestAttestation: {
    '200': AttestationRecord;
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/orders/{orderId} */
  getMarketplaceOrder: {
    '200': MarketplaceOrder;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/marketplace/platforms/{platformId}/purchase */
  getMarketplacePurchaseOptions: {
    '200': {
      listingUrl: string;
      offers: MarketplaceOfferRevision[];
    };
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/release-updates/{operationId} */
  getMarketplaceReleaseUpdate: {
    '200': MarketplaceReleaseUpdateStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/seller */
  getMarketplaceSeller: {
    '200': MarketplaceSeller;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/me/hub-identity */
  getMyHubIdentity: {
    '200': {
      canLink: boolean;
      links: Array<{
        issuer: string;
        subject: string;
      }>;
    };
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/me/notification-email */
  getMyNotificationEmail: {
    '200': {
      available: boolean;
      enabled: boolean;
    };
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** GET /api/v1/support/reports/{reportId}/attachments/{index} */
  getMySupportAttachment: {
    '200': SupportAttachment;
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/support/votes */
  getPersonalProposalBallot: {
    '200': ProposalBallot;
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/connection */
  getPrivateMarketplaceConnection: {
    '200': {
      state: 'unconfigured' | 'openbao-required' | 'disconnected' | 'connected' | 'unavailable';
      release?: {
        template: string;
        version: string;
        revision: string;
      };
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/marketplace-copy */
  getPrivateMarketplaceCopy: {
    '200': MarketplaceCopyStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/registry-release */
  getPrivateRegistryRelease: {
    '200': PrivateRegistryReleaseStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/setup */
  getPrivateSetup: {
    '200': {
      smtpRequired: boolean;
      smtpConfigured: boolean;
      temporaryPasswordActive: boolean;
    };
    '503': void;
  };
  /** GET /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  getProposalDelivery: {
    '200': ProposalDelivery;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/marketplace/catalog */
  getPublicMarketplaceCatalog: {
    '200': MarketplaceRelease[];
    '503': Error;
  };
  /** GET /readyz */
  getReady: {
    '200': Ready;
    '503': Ready;
  };
  /** GET /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  getSharedIdentityClient: {
    '200': IdentityClientPlacement;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/starter-launch */
  getStarterLaunch: {
    '200': {
      state: 'idle' | 'running' | 'ready' | 'failed' | 'removing' | 'kept' | 'wiped';
      template: string;
      revision: string;
      version?: string;
      registration?: 'pending' | 'recorded' | 'conflict';
      instanceName?: string;
      projectId?: string;
      /** The project identified by the verified permanent removal receipt. */
      removedProjectId?: string;
      deploymentId?: string;
      origin?: string;
      retainedVolumes: string[];
      events: Array<{
        at: string;
        step: string;
        state: string;
        resourceId?: string;
        detail?: string;
      }>;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/starter-launch/setup */
  getStarterLaunchSetup: {
    '200': {
      openBao: 'unreachable' | 'uninitialized' | 'sealed' | 'setup-required' | 'ready';
      openBaoAutoUnseal?: 'configured' | 'migration-required';
      railway: 'connect' | 'connected';
      workerKey: string;
      canWipeData?: boolean;
      identityPolicyNeedsRecovery?: boolean;
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /status */
  getStatus: {
    '200': {
      status: 'ok';
    };
  };
  /** GET /api/v1/support/project */
  getSupportProject: {
    '200': SupportProject;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/agent/configuration */
  getTeamAgentConfiguration: {
    '200': AgentConfigurationView;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/development */
  getTeamDevelopmentSubscription: {
    '200': TeamDevelopmentSubscription;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/hub-sign-in */
  getTeamHubSignIn: {
    '200': {
      available: boolean;
      enabled: boolean;
    };
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/votes */
  getTeamProposalBallot: {
    '200': ProposalBallot;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/reports/{reportId}/attachments/{index} */
  getTeamSupportAttachment: {
    '200': SupportAttachment;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/agent */
  getTeamSupportWorker: {
    '200': SupportWorkerStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /version */
  getVersion: {
    '200': Version;
  };
  /** GET /api/v1/whoami */
  getWhoami: {
    '200': Whoami;
    '401': Error;
    '403': Error;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao */
  initializeStarterOpenBao: {
    '200': {
      recovery: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/uploads */
  issueGitHubMarketplaceUpload: {
    '200': MarketplaceArtifactGrant;
    '400': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/enrollment */
  issueMarketplaceEnrollment: {
    '201': {
      enrollmentCode: string;
      expiresAt: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/pulls */
  issueMarketplacePullGrant: {
    '200': MarketplaceArtifactGrant;
    '400': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/uploads */
  issueMarketplaceUploadGrant: {
    '200': MarketplaceArtifactGrant;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/support/handoffs */
  issueSupportHandoff: {
    '200': {
      code: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/marketplace-copy */
  keepPrivateMarketplaceCopy: {
    '202': MarketplaceCopyStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** PUT /api/v1/me/hub-identity */
  linkMyHubIdentity: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** GET /api/v1/audit */
  listAudit: {
    '200': AuditEntry[];
    '400': Error;
    '401': Error;
  };
  /** GET /api/v1/capabilities */
  listAvailableCapabilities: {
    '200': CapabilityOffer[];
    '401': Error;
  };
  /** GET /api/v1/instances/{instanceId}/bindings */
  listBindings: {
    '200': BindingRecord[];
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/consumers */
  listConsumers: {
    '200': BindingRecord[];
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/marketplace/development/contributors */
  listDevelopmentContributors: {
    '200': DevelopmentContributorCard[];
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/custom-domains */
  listHostedCustomDomains: {
    '200': HostedCustomDomain[];
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches */
  listHubInstallationLaunches: {
    '200': HubInstallationJournal[];
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/templates */
  listInstallableTemplates: {
    '200': MarketplaceRelease[];
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** GET /api/v1/instances */
  listInstances: {
    '200': InstanceResponse[];
    '401': Error;
  };
  /** GET /api/v1/teams/{teamId}/invitations */
  listInvitations: {
    '200': Invitation[];
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/installations */
  listMarketplaceInstallations: {
    '200': MarketplaceInstallation[];
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/marketplace/projects/{projectId}/offers */
  listMarketplaceOffers: {
    '200': MarketplaceOfferRevision[];
    '400': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/marketplace/platforms/{platformId}/releases */
  listMarketplacePlatformReleases: {
    '200': MarketplacePlatformRelease[];
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/marketplace/platforms */
  listMarketplacePlatforms: {
    '200': MarketplacePlatform[];
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/teams/{teamId}/marketplace/seller/orders */
  listMarketplaceSellerOrders: {
    '200': MarketplaceSellerSale[];
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/me/invitations */
  listMyInvitations: {
    '200': Invitation[];
    '401': Error;
    '409': Error;
  };
  /** GET /api/v1/me/notifications */
  listMyNotifications: {
    '200': {
      rules: NotificationRule[];
      updates: Array<{
        id: string;
        instanceId: string;
        event: 'deployment-failed' | 'app-outage' | 'secret-updated';
        at: string;
        environment?: string;
      }>;
    };
    '401': Error;
    '403': Error;
  };
  /** GET /api/v1/support/reports */
  listMySupportReports: {
    '200': SupportReport[];
    '401': Error;
    '404': Error;
  };
  /** GET /api/v1/instances/{instanceId}/registry-keys */
  listPrivateRegistryKeys: {
    '200': PrivateRegistryKey[];
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/support/ranking */
  listProposalRanking: {
    '200': ProposalRanking;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/reviews */
  listProposalReviewQueue: {
    '200': ProposalReviewQueue;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/secrets */
  listSecretPresence: {
    '200': {
      instanceId: string;
      environment: string;
      service: string;
      presence: Array<{
        name: string;
        state: 'set' | 'missing' | 'unverifiable';
      }>;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '501': Error;
  };
  /** GET /api/v1/teams/{teamId}/registry-ci-keys */
  listSpokeCiRegistryKeys: {
    '200': SpokeCiRegistryKey[];
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** GET /api/v1/support/proposals */
  listSupportProposals: {
    '200': SupportProposal[];
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/activity */
  listTeamActivity: {
    '200': AuditEntry[];
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/members */
  listTeamMembers: {
    '200': Array<{
      personId: string;
      role: 'owner' | 'member';
      addedAt: string;
      self: boolean;
      invitedAddress?: string;
    }>;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams/{teamId}/support/reports */
  listTeamSupportReports: {
    '200': SupportMaintainerReport[];
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** GET /api/v1/teams */
  listTeams: {
    '200': Array<{
      teamId: string;
      name: Slug;
      role: 'owner' | 'member';
    }>;
    '401': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/maintenance */
  maintainHubInstallation: {
    '202': HubInstallationLaunch;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  placeSharedIdentityClient: {
    '200': IdentityClientPlacement;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/attestations */
  postAttestation: {
    '202': {
      accepted: true;
      dispatchId: string;
      result: 'ok' | 'partial' | 'failed' | 'noop';
    };
    '400': Error;
    '401': Error;
    '409': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/installs */
  preparePrivateMarketplaceInstall: {
    '200': MarketplaceInstall;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/ci/releases */
  prepareSpokeMarketplaceRelease: {
    '201': {
      actionsUrl: string;
      expiresAt: string;
      release: {
        intentId: string;
        teamId: string;
        platformId: string;
        version: string;
        offer: 'free' | 'maintenance';
        spokeDigest: string;
        toolsCommit: string;
      };
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/promote */
  promoteMarketplaceRelease: {
    '202': MarketplaceReleaseUpdate;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/capability */
  publishCapability: {
    '200': CapabilityOffer;
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** POST /api/v1/marketplace/github/releases/{intentId}/bundles */
  publishGitHubMarketplaceBundle: {
    '200': MarketplacePlatformRelease;
    '400': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/bundles */
  publishMarketplaceArtifactBundle: {
    '200': MarketplacePlatformRelease;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/releases */
  publishMarketplacePlatformRelease: {
    '200': MarketplacePlatformRelease;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/releases */
  publishMarketplaceRelease: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/capability/identity */
  publishSharedIdentityCapability: {
    '200': CapabilityOffer;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/reports/{reportId}/proposal */
  publishSupportProposal: {
    '200': SupportMaintainerReport;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/proposals/{proposalId}/editions */
  publishSupportProposalEdition: {
    '200': PublicProposalEditionReceipt;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/development/contributor */
  putDevelopmentContributor: {
    '200': {
      card?: DevelopmentContributorCard;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** PUT /api/v1/support/reports/{reportId}/credits */
  putFeedbackCredits: {
    '200': FeedbackCreditView;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision} */
  putMarketplaceOfferRevision: {
    '200': MarketplaceOfferRevision;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/support/votes */
  putPersonalProposalBallot: {
    '200': ProposalBallot;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/plan */
  putPlan: {
    '200': {
      instanceId: string;
      planHash: string;
    };
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  putProposalDelivery: {
    '200': ProposalDelivery;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId} */
  putProposalReview: {
    '200': ProposalReviewQueue;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/secrets/{name} */
  putSecret: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '501': Error;
    '502': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/votes */
  putTeamProposalBallot: {
    '200': ProposalBallot;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/receipt-artifacts */
  readMarketplaceReceiptArtifacts: {
    '200': (MarketplacePlatformAcquisition | MarketplaceArtifactAcquisition);
    '400': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/release-updates */
  readStagingMarketplaceRelease: {
    '200': StagingMarketplaceRelease;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** GET /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  readStagingRecoveryCheckpoints: {
    '200': MarketplaceRecoveryStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/connect-webhook */
  receiveMarketplaceConnectEvent: {
    '204': void;
    '400': Error;
    '401': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/payment-webhook */
  receiveMarketplacePaymentEvent: {
    '204': void;
    '400': Error;
    '401': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/delivery */
  receiveProposalDelivery: {
    '200': ProposalMilestone;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/status */
  receiveProposalReviewStatus: {
    '200': ProposalStatus;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** PUT /api/v1/support/proposals/{proposalId} */
  receiveSupportProposal: {
    '200': SupportProposal;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/editions */
  receiveSupportProposalEdition: {
    '200': PublicProposalEditionReceipt;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/marketplace/orders/{orderId}/reconcile */
  reconcileMarketplaceOrder: {
    '200': MarketplaceOrder;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  recordStagingRecoveryCheckpoint: {
    '200': MarketplaceRecoveryCheckpoint;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/enrollment */
  redeemMarketplaceEnrollment: {
    '204': void;
    '400': Error;
    '404': Error;
  };
  /** POST /api/v1/support/handoffs/redeem */
  redeemSupportHandoff: {
    '200': {
      reporter: string;
    };
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** POST /api/v1/instances/{instanceId}/environments/{environment}/deployments */
  redeployHostedStarter: {
    '202': {
      state: 'requested';
    };
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/redeploy */
  redeployInstance: {
    '202': {
      instanceId: string;
      environment: string;
      /** Physical names the provider was asked to redeploy, in the order it acted. */
      services: string[];
      /** Names it could not act on -- no such service, no instance here, or a deploy the provider accepted without starting. */
      refused: Array<{
        service: string;
        code: 'no-project' | 'no-environment' | 'no-service' | 'not-in-environment' | 'deployment-unchanged';
        reason: string;
      }>;
      /** Names suppressed because the provider's deploy ceiling was already spent. Distinct from `refused`: this is "not allowed to", not "nothing there". */
      budgetSkipped: string[];
      /** True only when every service asked about was observed to have a NEW deployment id. */
      verified: boolean;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '501': {
      error: 'provider-cannot-redeploy';
      message: string;
    };
    '502': Error;
  };
  /** POST /api/v1/marketplace/installation-sign-in-client */
  registerInstallationSignInClient: {
    '204': void;
    '400': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/plan/from-repository */
  registerPlanFromRepository: {
    '200': {
      instanceId: string;
      planHash: string;
      source: {
        repo: string;
        ref: string;
        /** Every file that contributed to the plan, with GitHub's blob identity. */
        files: Array<{
          path: string;
          blobSha: string;
          size?: number;
        }>;
      };
      summary: {
        services: number;
        databases?: number;
        environments: string[];
      };
      /** Non-fatal truths the caller must see -- an unpinned public image, a reference the provider could not verify. Never used to soften a failure into a pass. */
      warnings?: Array<{
        code: string;
        message: string;
      }>;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** PUT /api/v1/support/proposals/{proposalId}/delivery/recipients */
  relayProposalRecipients: {
    '200': ProposalNoticeReceipt;
    '400': Error;
    '401': Error;
    '404': Error;
  };
  /** POST /api/v1/instances/{instanceId}/hosting/removal */
  removeInstanceHosting: {
    '200': DeleteResult;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/remove */
  removeStarterLaunch: {
    '200': {
      state: 'idle' | 'running' | 'ready' | 'failed' | 'removing' | 'kept' | 'wiped';
      template: string;
      revision: string;
      version?: string;
      registration?: 'pending' | 'recorded' | 'conflict';
      instanceName?: string;
      projectId?: string;
      /** The project identified by the verified permanent removal receipt. */
      removedProjectId?: string;
      deploymentId?: string;
      origin?: string;
      retainedVolumes: string[];
      events: Array<{
        at: string;
        step: string;
        state: string;
        resourceId?: string;
        detail?: string;
      }>;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/members/{personId} */
  removeTeamMember: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/support/reports/{reportId}/reply */
  replyToSupportReport: {
    '200': SupportReport;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/instances/{instanceId}/artifacts */
  reportArtifact: {
    '201': {
      instanceId: string;
      service: string;
      image: string;
      digest: string;
      reportedAt: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/me/email-actions */
  requestAccountEmailAction: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '409': Error;
    '429': void;
    '503': void;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/restore */
  restoreMarketplaceRelease: {
    '202': MarketplaceReleaseUpdate;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/support/reports/{reportId}/review */
  reviewSupportReport: {
    '200': SupportReport;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/capability/{capability}/shares/{toTeamId} */
  revokeCapabilityShare: {
    '200': {
      revoked: true;
    };
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/marketplace/installations/{installationId}/disconnect */
  revokeEnrolledMarketplaceCredential: {
    '204': void;
    '400': Error;
    '404': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/invitations/{invitationId} */
  revokeInvitation: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/registry-keys/{keyId} */
  revokePrivateRegistryKey: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  revokeSharedIdentityClient: {
    '200': IdentityClientPlacement;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** DELETE /api/v1/teams/{teamId}/registry-ci-keys/{keyId} */
  revokeSpokeCiRegistryKey: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/rollback */
  rollbackStagingMarketplaceRelease: {
    '202': MarketplaceReleaseUpdate;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/support/agent/configuration */
  saveTeamAgentConfiguration: {
    '200': AgentConfigurationView;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/maintenance */
  setMarketplaceMaintenance: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** PUT /api/v1/support/credit-reservations/{reservationId} */
  settleFeedbackCredits: {
    '200': FeedbackCreditView;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/capability/{capability}/shares */
  shareCapability: {
    '200': CapabilityShare;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/instances/{instanceId}/release-updates/stage */
  stageMarketplaceRelease: {
    '202': MarketplaceReleaseUpdate;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  startHubInstallation: {
    '202': HubInstallationLaunch;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch */
  startStarterLaunch: {
    '200': {
      state: 'idle' | 'running' | 'ready' | 'failed' | 'removing' | 'kept' | 'wiped';
      template: string;
      revision: string;
      version?: string;
      registration?: 'pending' | 'recorded' | 'conflict';
      instanceName?: string;
      projectId?: string;
      /** The project identified by the verified permanent removal receipt. */
      removedProjectId?: string;
      deploymentId?: string;
      origin?: string;
      retainedVolumes: string[];
      events: Array<{
        at: string;
        step: string;
        state: string;
        resourceId?: string;
        detail?: string;
      }>;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/support/reports */
  submitSupportReport: {
    '200': SupportReport;
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** POST /api/v1/instances/{instanceId}/registry-release */
  syncPrivateRegistryRelease: {
    '202': PrivateRegistryReleaseStatus;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** POST /api/v1/teams/{teamId}/support/reviews/{proposalId}/sync */
  syncProposalReview: {
    '200': ProposalReviewQueue;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger */
  triggerDispatch: {
    '202': {
      instanceId: string;
      dispatchId: string;
      repo: string;
      ref: string;
      workflow: string;
      state: 'requested';
    };
    '400': Error;
    '401': Error;
    '404': Error;
    '409': Error;
    '502': Error;
    '503': Error;
  };
  /** DELETE /api/v1/instances/{instanceId}/bindings/{capability} */
  unbindCapability: {
    '204': void;
    '401': Error;
    '404': Error;
    '409': Error;
  };
  /** DELETE /api/v1/me/hub-identity/{subject} */
  unlinkMyHubIdentity: {
    '204': void;
    '401': Error;
    '403': Error;
    '404': Error;
  };
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao/unlock */
  unlockStarterOpenBao: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '503': Error;
  };
  /** POST /api/v1/me/emails */
  updateAccountEmails: {
    '200': AccountEmails;
    '400': Error;
    '401': Error;
    '403': Error;
    '409': Error;
    '429': void;
    '503': void;
  };
  /** PUT /api/v1/me/profile */
  updateAccountProfile: {
    '200': {
      username: string;
      displayName: string;
      email: string;
      emailVerified: boolean;
      avatarUrl?: string;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** PATCH /api/v1/teams/{teamId}/marketplace/development */
  updateDevelopmentSubscription: {
    '200': TeamDevelopmentSubscription;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  updateHostedStarterBrand: {
    '202': {
      state: 'requested';
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/teams/{teamId}/hub-sign-in */
  updateHubSignIn: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
    '503': Error;
  };
  /** PUT /api/v1/me/notification-email */
  updateMyNotificationEmail: {
    '200': {
      available: boolean;
      enabled: boolean;
    };
    '400': Error;
    '401': Error;
    '403': Error;
    '503': Error;
  };
  /** PUT /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  updateNotificationRule: {
    '200': NotificationRule;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
  /** PATCH /api/v1/teams/{teamId}/members/{personId} */
  updateTeamMemberRole: {
    '204': void;
    '400': Error;
    '401': Error;
    '403': Error;
    '404': Error;
    '409': Error;
  };
}

/** Every operationId in the document -- the key type of the three maps above. */
export type OperationId = keyof ApiResponses;

/** The request body of one operation, or `undefined` where the spec declares none. */
export type RequestBodyOf<O extends OperationId> = O extends keyof ApiRequestBodies ? ApiRequestBodies[O] : undefined;

/** The path and query parameters of one operation, or an empty record where it takes none. */
export type ParamsOf<O extends OperationId> = O extends keyof ApiParameters ? ApiParameters[O] : Record<string, never>;

/** The body type the spec declares for one operation at one status. */
export type ResponseOf<O extends OperationId, S extends keyof ApiResponses[O]> = ApiResponses[O][S];

/** The 2xx status codes one operation declares, exactly as the map writes them: quoted three-digit strings. */
export type SuccessStatuses<O extends OperationId> = Extract<keyof ApiResponses[O], '200' | '201' | '202' | '204'>;

/** The success body of an operation -- whatever its declared 2xx statuses produce, unionled. */
export type SuccessOf<O extends OperationId> = { [S in SuccessStatuses<O>]: ApiResponses[O][S] }[SuccessStatuses<O>];

/**
 * The HTTP methods a path item may be written under, spelled as the document spells them.
 *
 * The key of the path item, lowercase: this is the document's own notation, not the wire form, and a
 * transport upper-cases it when it builds the request rather than the generator inventing a second
 * spelling of the same verb.
 */
export type HttpMethod = 'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace';

/**
 * One operation's route: the verb it answers to, and the path as the spec wrote it.
 */
export interface Endpoint {
  readonly method: HttpMethod;
  /** The spec's own notation, so `{instanceId}` matches rather than `:instanceId`. */
  readonly path: string;
}

/**
 * Every operationId, mapped to the method and templated path the document gives it.
 *
 * `satisfies Record<OperationId, Endpoint>` is the rule, not a style choice: an operation the document
 * declares and this table lacks is a compile error, and an entry whose operation has left the document
 * is a compile error too (`pnpm run api:types:check` then refuses the file from the other side, because
 * the table no longer reproduces from the spec). A transport therefore never has to ask whether the
 * routes are complete -- the type it reads was built by checking that.
 *
 * GENERATED -- `pnpm run api:types:check` fails if this file stops reproducing from the committed spec.
 */
export const ENDPOINTS = {
  /** POST /api/v1/me/invitations/{invitationId}/accept */
  acceptInvitation: { method: 'post', path: '/api/v1/me/invitations/{invitationId}/accept' },
  /** POST /api/v1/marketplace/installations/{installationId}/bundle-acquisitions */
  acquireMarketplaceArtifactRelease: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/bundle-acquisitions' },
  /** POST /api/v1/marketplace/installations/{installationId}/acquisitions */
  acquireMarketplacePlatformRelease: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/acquisitions' },
  /** POST /api/v1/instances/{instanceId}/hosting/apply */
  applyInstanceHostingPlan: { method: 'post', path: '/api/v1/instances/{instanceId}/hosting/apply' },
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-restore */
  applyMarketplaceRecoveryRestore: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/{operationId}/apply-restore' },
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply-production */
  applyProductionMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/{operationId}/apply-production' },
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/apply */
  applyStagingMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/{operationId}/apply' },
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  attachHostedCustomDomain: { method: 'put', path: '/api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname}' },
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches */
  authorizeHubInstallation: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/installation-launches' },
  /** POST /api/v1/teams/{teamId}/marketplace/development */
  beginDevelopmentSubscription: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/development' },
  /** POST /api/v1/teams/{teamId}/marketplace/checkout */
  beginMarketplaceCheckout: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/checkout' },
  /** POST /api/v1/teams/{teamId}/marketplace/seller/onboard */
  beginMarketplaceSellerOnboarding: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/seller/onboard' },
  /** POST /api/v1/teams/{teamId}/starter-launch/railway */
  beginStarterRailwayAuthorization: { method: 'post', path: '/api/v1/teams/{teamId}/starter-launch/railway' },
  /** PUT /api/v1/instances/{instanceId}/bindings/{capability} */
  bindCapability: { method: 'put', path: '/api/v1/instances/{instanceId}/bindings/{capability}' },
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/intent */
  bindSharedIdentity: { method: 'put', path: '/api/v1/instances/{instanceId}/bindings/identity/intent' },
  /** POST /api/v1/instances/{instanceId}/release-updates/{operationId}/cancel-promotion */
  cancelMarketplacePromotion: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/{operationId}/cancel-promotion' },
  /** POST /api/v1/marketplace/installations/{installationId}/claim */
  claimEnrolledMarketplaceRelease: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/claim' },
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/claim */
  claimFreeMarketplaceRelease: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/installations/{installationId}/claim' },
  /** GET /api/v1/hosting/installation-authorization/callback */
  completeHubInstallationAuthorization: { method: 'get', path: '/api/v1/hosting/installation-authorization/callback' },
  /** GET /api/v1/railway/callback */
  completeStarterRailwayAuthorization: { method: 'get', path: '/api/v1/railway/callback' },
  /** PUT /api/v1/administration/mail */
  configureInstallationMail: { method: 'put', path: '/api/v1/administration/mail' },
  /** PUT /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  connectMarketplaceInstallation: { method: 'put', path: '/api/v1/teams/{teamId}/marketplace/installations/{installationId}' },
  /** POST /api/v1/teams/{teamId}/support/agent */
  connectTeamSupportWorker: { method: 'post', path: '/api/v1/teams/{teamId}/support/agent' },
  /** POST /api/v1/instances/{instanceId}/dispatches */
  createDispatch: { method: 'post', path: '/api/v1/instances/{instanceId}/dispatches' },
  /** POST /api/v1/instances */
  createInstance: { method: 'post', path: '/api/v1/instances' },
  /** POST /api/v1/teams/{teamId}/invitations */
  createInvitation: { method: 'post', path: '/api/v1/teams/{teamId}/invitations' },
  /** POST /api/v1/teams/{teamId}/marketplace/platforms */
  createMarketplacePlatform: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/platforms' },
  /** POST /api/v1/instances/{instanceId}/notification-rules */
  createNotificationRule: { method: 'post', path: '/api/v1/instances/{instanceId}/notification-rules' },
  /** POST /api/v1/instances/{instanceId}/registry-keys */
  createPrivateRegistryKey: { method: 'post', path: '/api/v1/instances/{instanceId}/registry-keys' },
  /** POST /api/v1/teams/{teamId}/registry-ci-keys */
  createSpokeCiRegistryKey: { method: 'post', path: '/api/v1/teams/{teamId}/registry-ci-keys' },
  /** POST /api/v1/teams */
  createTeam: { method: 'post', path: '/api/v1/teams' },
  /** DELETE /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  deleteNotificationRule: { method: 'delete', path: '/api/v1/instances/{instanceId}/notification-rules/{ruleId}' },
  /** DELETE /api/v1/instances/{instanceId} */
  destroyInstance: { method: 'delete', path: '/api/v1/instances/{instanceId}' },
  /** DELETE /api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname} */
  detachHostedCustomDomain: { method: 'delete', path: '/api/v1/instances/{instanceId}/environments/{environment}/custom-domains/{hostname}' },
  /** DELETE /api/v1/teams/{teamId}/marketplace/installations/{installationId} */
  disconnectMarketplaceInstallation: { method: 'delete', path: '/api/v1/teams/{teamId}/marketplace/installations/{installationId}' },
  /** DELETE /api/v1/teams/{teamId}/marketplace/seller */
  disconnectMarketplaceSeller: { method: 'delete', path: '/api/v1/teams/{teamId}/marketplace/seller' },
  /** POST /api/v1/teams/{teamId}/marketplace/connection */
  enrollPrivateMarketplaceConnection: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/connection' },
  /** POST /api/v1/support/session */
  exchangeSupportHandoff: { method: 'post', path: '/api/v1/support/session' },
  /** DELETE /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  forgetHubInstallation: { method: 'delete', path: '/api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}' },
  /** GET /api/v1/me/emails */
  getAccountEmails: { method: 'get', path: '/api/v1/me/emails' },
  /** GET /api/v1/me/profile */
  getAccountProfile: { method: 'get', path: '/api/v1/me/profile' },
  /** GET /api/v1/me */
  getCurrentPerson: { method: 'get', path: '/api/v1/me' },
  /** GET /api/v1/marketplace/development */
  getDevelopmentProgram: { method: 'get', path: '/api/v1/marketplace/development' },
  /** GET /api/v1/instances/{instanceId}/dispatches/{dispatchId} */
  getDispatchPlan: { method: 'get', path: '/api/v1/instances/{instanceId}/dispatches/{dispatchId}' },
  /** POST /api/v1/marketplace/installations/{installationId}/catalog */
  getEnrolledMarketplaceCatalog: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/catalog' },
  /** GET /api/v1/support/reports/{reportId}/credits */
  getFeedbackCredits: { method: 'get', path: '/api/v1/support/reports/{reportId}/credits' },
  /** GET /healthz */
  getHealth: { method: 'get', path: '/healthz' },
  /** GET /api/v1/instances/{instanceId}/status */
  getHostedAppStatus: { method: 'get', path: '/api/v1/instances/{instanceId}/status' },
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  getHostedStarterBrand: { method: 'get', path: '/api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand' },
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/first-sign-in/{environment} */
  getHubInstallationFirstSignIn: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/first-sign-in/{environment}' },
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  getHubInstallationLaunch: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}' },
  /** GET /api/v1/teams/{teamId}/marketplace/installation-offer */
  getHubInstallationOffer: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/installation-offer' },
  /** GET /api/v1/auth/hub */
  getHubSignIn: { method: 'get', path: '/api/v1/auth/hub' },
  /** GET /api/v1/administration/mail */
  getInstallationMail: { method: 'get', path: '/api/v1/administration/mail' },
  /** GET /api/v1/instances/{instanceId} */
  getInstance: { method: 'get', path: '/api/v1/instances/{instanceId}' },
  /** GET /api/v1/instances/{instanceId}/environments/{environment} */
  getInstanceEnvironment: { method: 'get', path: '/api/v1/instances/{instanceId}/environments/{environment}' },
  /** GET /api/v1/instances/{instanceId}/hosting */
  getInstanceHostingState: { method: 'get', path: '/api/v1/instances/{instanceId}/hosting' },
  /** GET /api/v1/instances/{instanceId}/latest-attestation */
  getLatestAttestation: { method: 'get', path: '/api/v1/instances/{instanceId}/latest-attestation' },
  /** GET /api/v1/teams/{teamId}/marketplace/orders/{orderId} */
  getMarketplaceOrder: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/orders/{orderId}' },
  /** GET /api/v1/marketplace/platforms/{platformId}/purchase */
  getMarketplacePurchaseOptions: { method: 'get', path: '/api/v1/marketplace/platforms/{platformId}/purchase' },
  /** GET /api/v1/instances/{instanceId}/release-updates/{operationId} */
  getMarketplaceReleaseUpdate: { method: 'get', path: '/api/v1/instances/{instanceId}/release-updates/{operationId}' },
  /** GET /api/v1/teams/{teamId}/marketplace/seller */
  getMarketplaceSeller: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/seller' },
  /** GET /api/v1/me/hub-identity */
  getMyHubIdentity: { method: 'get', path: '/api/v1/me/hub-identity' },
  /** GET /api/v1/me/notification-email */
  getMyNotificationEmail: { method: 'get', path: '/api/v1/me/notification-email' },
  /** GET /api/v1/support/reports/{reportId}/attachments/{index} */
  getMySupportAttachment: { method: 'get', path: '/api/v1/support/reports/{reportId}/attachments/{index}' },
  /** GET /api/v1/support/votes */
  getPersonalProposalBallot: { method: 'get', path: '/api/v1/support/votes' },
  /** GET /api/v1/teams/{teamId}/marketplace/connection */
  getPrivateMarketplaceConnection: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/connection' },
  /** GET /api/v1/instances/{instanceId}/marketplace-copy */
  getPrivateMarketplaceCopy: { method: 'get', path: '/api/v1/instances/{instanceId}/marketplace-copy' },
  /** GET /api/v1/instances/{instanceId}/registry-release */
  getPrivateRegistryRelease: { method: 'get', path: '/api/v1/instances/{instanceId}/registry-release' },
  /** GET /api/v1/setup */
  getPrivateSetup: { method: 'get', path: '/api/v1/setup' },
  /** GET /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  getProposalDelivery: { method: 'get', path: '/api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery' },
  /** GET /api/v1/marketplace/catalog */
  getPublicMarketplaceCatalog: { method: 'get', path: '/api/v1/marketplace/catalog' },
  /** GET /readyz */
  getReady: { method: 'get', path: '/readyz' },
  /** GET /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  getSharedIdentityClient: { method: 'get', path: '/api/v1/instances/{instanceId}/bindings/identity/environments/{environment}' },
  /** GET /api/v1/teams/{teamId}/starter-launch */
  getStarterLaunch: { method: 'get', path: '/api/v1/teams/{teamId}/starter-launch' },
  /** GET /api/v1/teams/{teamId}/starter-launch/setup */
  getStarterLaunchSetup: { method: 'get', path: '/api/v1/teams/{teamId}/starter-launch/setup' },
  /** GET /status */
  getStatus: { method: 'get', path: '/status' },
  /** GET /api/v1/support/project */
  getSupportProject: { method: 'get', path: '/api/v1/support/project' },
  /** GET /api/v1/teams/{teamId}/support/agent/configuration */
  getTeamAgentConfiguration: { method: 'get', path: '/api/v1/teams/{teamId}/support/agent/configuration' },
  /** GET /api/v1/teams/{teamId}/marketplace/development */
  getTeamDevelopmentSubscription: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/development' },
  /** GET /api/v1/teams/{teamId}/hub-sign-in */
  getTeamHubSignIn: { method: 'get', path: '/api/v1/teams/{teamId}/hub-sign-in' },
  /** GET /api/v1/teams/{teamId}/support/votes */
  getTeamProposalBallot: { method: 'get', path: '/api/v1/teams/{teamId}/support/votes' },
  /** GET /api/v1/teams/{teamId}/support/reports/{reportId}/attachments/{index} */
  getTeamSupportAttachment: { method: 'get', path: '/api/v1/teams/{teamId}/support/reports/{reportId}/attachments/{index}' },
  /** GET /api/v1/teams/{teamId}/support/agent */
  getTeamSupportWorker: { method: 'get', path: '/api/v1/teams/{teamId}/support/agent' },
  /** GET /version */
  getVersion: { method: 'get', path: '/version' },
  /** GET /api/v1/whoami */
  getWhoami: { method: 'get', path: '/api/v1/whoami' },
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao */
  initializeStarterOpenBao: { method: 'post', path: '/api/v1/teams/{teamId}/starter-launch/openbao' },
  /** POST /api/v1/marketplace/github/releases/{intentId}/uploads */
  issueGitHubMarketplaceUpload: { method: 'post', path: '/api/v1/marketplace/github/releases/{intentId}/uploads' },
  /** POST /api/v1/teams/{teamId}/marketplace/installations/{installationId}/enrollment */
  issueMarketplaceEnrollment: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/installations/{installationId}/enrollment' },
  /** POST /api/v1/marketplace/installations/{installationId}/pulls */
  issueMarketplacePullGrant: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/pulls' },
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/uploads */
  issueMarketplaceUploadGrant: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/platforms/{platformId}/uploads' },
  /** POST /api/v1/support/handoffs */
  issueSupportHandoff: { method: 'post', path: '/api/v1/support/handoffs' },
  /** POST /api/v1/instances/{instanceId}/marketplace-copy */
  keepPrivateMarketplaceCopy: { method: 'post', path: '/api/v1/instances/{instanceId}/marketplace-copy' },
  /** PUT /api/v1/me/hub-identity */
  linkMyHubIdentity: { method: 'put', path: '/api/v1/me/hub-identity' },
  /** GET /api/v1/audit */
  listAudit: { method: 'get', path: '/api/v1/audit' },
  /** GET /api/v1/capabilities */
  listAvailableCapabilities: { method: 'get', path: '/api/v1/capabilities' },
  /** GET /api/v1/instances/{instanceId}/bindings */
  listBindings: { method: 'get', path: '/api/v1/instances/{instanceId}/bindings' },
  /** GET /api/v1/instances/{instanceId}/consumers */
  listConsumers: { method: 'get', path: '/api/v1/instances/{instanceId}/consumers' },
  /** GET /api/v1/marketplace/development/contributors */
  listDevelopmentContributors: { method: 'get', path: '/api/v1/marketplace/development/contributors' },
  /** GET /api/v1/instances/{instanceId}/environments/{environment}/custom-domains */
  listHostedCustomDomains: { method: 'get', path: '/api/v1/instances/{instanceId}/environments/{environment}/custom-domains' },
  /** GET /api/v1/teams/{teamId}/marketplace/installation-launches */
  listHubInstallationLaunches: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/installation-launches' },
  /** GET /api/v1/templates */
  listInstallableTemplates: { method: 'get', path: '/api/v1/templates' },
  /** GET /api/v1/instances */
  listInstances: { method: 'get', path: '/api/v1/instances' },
  /** GET /api/v1/teams/{teamId}/invitations */
  listInvitations: { method: 'get', path: '/api/v1/teams/{teamId}/invitations' },
  /** GET /api/v1/teams/{teamId}/marketplace/installations */
  listMarketplaceInstallations: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/installations' },
  /** GET /api/v1/marketplace/projects/{projectId}/offers */
  listMarketplaceOffers: { method: 'get', path: '/api/v1/marketplace/projects/{projectId}/offers' },
  /** GET /api/v1/marketplace/platforms/{platformId}/releases */
  listMarketplacePlatformReleases: { method: 'get', path: '/api/v1/marketplace/platforms/{platformId}/releases' },
  /** GET /api/v1/marketplace/platforms */
  listMarketplacePlatforms: { method: 'get', path: '/api/v1/marketplace/platforms' },
  /** GET /api/v1/teams/{teamId}/marketplace/seller/orders */
  listMarketplaceSellerOrders: { method: 'get', path: '/api/v1/teams/{teamId}/marketplace/seller/orders' },
  /** GET /api/v1/me/invitations */
  listMyInvitations: { method: 'get', path: '/api/v1/me/invitations' },
  /** GET /api/v1/me/notifications */
  listMyNotifications: { method: 'get', path: '/api/v1/me/notifications' },
  /** GET /api/v1/support/reports */
  listMySupportReports: { method: 'get', path: '/api/v1/support/reports' },
  /** GET /api/v1/instances/{instanceId}/registry-keys */
  listPrivateRegistryKeys: { method: 'get', path: '/api/v1/instances/{instanceId}/registry-keys' },
  /** GET /api/v1/support/ranking */
  listProposalRanking: { method: 'get', path: '/api/v1/support/ranking' },
  /** GET /api/v1/teams/{teamId}/support/reviews */
  listProposalReviewQueue: { method: 'get', path: '/api/v1/teams/{teamId}/support/reviews' },
  /** GET /api/v1/instances/{instanceId}/secrets */
  listSecretPresence: { method: 'get', path: '/api/v1/instances/{instanceId}/secrets' },
  /** GET /api/v1/teams/{teamId}/registry-ci-keys */
  listSpokeCiRegistryKeys: { method: 'get', path: '/api/v1/teams/{teamId}/registry-ci-keys' },
  /** GET /api/v1/support/proposals */
  listSupportProposals: { method: 'get', path: '/api/v1/support/proposals' },
  /** GET /api/v1/teams/{teamId}/activity */
  listTeamActivity: { method: 'get', path: '/api/v1/teams/{teamId}/activity' },
  /** GET /api/v1/teams/{teamId}/members */
  listTeamMembers: { method: 'get', path: '/api/v1/teams/{teamId}/members' },
  /** GET /api/v1/teams/{teamId}/support/reports */
  listTeamSupportReports: { method: 'get', path: '/api/v1/teams/{teamId}/support/reports' },
  /** GET /api/v1/teams */
  listTeams: { method: 'get', path: '/api/v1/teams' },
  /** POST /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/maintenance */
  maintainHubInstallation: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}/maintenance' },
  /** PUT /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  placeSharedIdentityClient: { method: 'put', path: '/api/v1/instances/{instanceId}/bindings/identity/environments/{environment}' },
  /** POST /api/v1/attestations */
  postAttestation: { method: 'post', path: '/api/v1/attestations' },
  /** POST /api/v1/teams/{teamId}/marketplace/installs */
  preparePrivateMarketplaceInstall: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/installs' },
  /** POST /api/v1/teams/{teamId}/marketplace/ci/releases */
  prepareSpokeMarketplaceRelease: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/ci/releases' },
  /** POST /api/v1/instances/{instanceId}/release-updates/promote */
  promoteMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/promote' },
  /** POST /api/v1/instances/{instanceId}/capability */
  publishCapability: { method: 'post', path: '/api/v1/instances/{instanceId}/capability' },
  /** POST /api/v1/marketplace/github/releases/{intentId}/bundles */
  publishGitHubMarketplaceBundle: { method: 'post', path: '/api/v1/marketplace/github/releases/{intentId}/bundles' },
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/bundles */
  publishMarketplaceArtifactBundle: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/platforms/{platformId}/bundles' },
  /** POST /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/releases */
  publishMarketplacePlatformRelease: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/platforms/{platformId}/releases' },
  /** POST /api/v1/teams/{teamId}/marketplace/releases */
  publishMarketplaceRelease: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/releases' },
  /** PUT /api/v1/instances/{instanceId}/capability/identity */
  publishSharedIdentityCapability: { method: 'put', path: '/api/v1/instances/{instanceId}/capability/identity' },
  /** PUT /api/v1/teams/{teamId}/support/reports/{reportId}/proposal */
  publishSupportProposal: { method: 'put', path: '/api/v1/teams/{teamId}/support/reports/{reportId}/proposal' },
  /** PUT /api/v1/teams/{teamId}/support/proposals/{proposalId}/editions */
  publishSupportProposalEdition: { method: 'put', path: '/api/v1/teams/{teamId}/support/proposals/{proposalId}/editions' },
  /** PUT /api/v1/teams/{teamId}/marketplace/development/contributor */
  putDevelopmentContributor: { method: 'put', path: '/api/v1/teams/{teamId}/marketplace/development/contributor' },
  /** PUT /api/v1/support/reports/{reportId}/credits */
  putFeedbackCredits: { method: 'put', path: '/api/v1/support/reports/{reportId}/credits' },
  /** PUT /api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision} */
  putMarketplaceOfferRevision: { method: 'put', path: '/api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision}' },
  /** PUT /api/v1/support/votes */
  putPersonalProposalBallot: { method: 'put', path: '/api/v1/support/votes' },
  /** PUT /api/v1/instances/{instanceId}/plan */
  putPlan: { method: 'put', path: '/api/v1/instances/{instanceId}/plan' },
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery */
  putProposalDelivery: { method: 'put', path: '/api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery' },
  /** PUT /api/v1/teams/{teamId}/support/reviews/{proposalId} */
  putProposalReview: { method: 'put', path: '/api/v1/teams/{teamId}/support/reviews/{proposalId}' },
  /** PUT /api/v1/instances/{instanceId}/secrets/{name} */
  putSecret: { method: 'put', path: '/api/v1/instances/{instanceId}/secrets/{name}' },
  /** PUT /api/v1/teams/{teamId}/support/votes */
  putTeamProposalBallot: { method: 'put', path: '/api/v1/teams/{teamId}/support/votes' },
  /** POST /api/v1/marketplace/installations/{installationId}/receipt-artifacts */
  readMarketplaceReceiptArtifacts: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/receipt-artifacts' },
  /** GET /api/v1/instances/{instanceId}/release-updates */
  readStagingMarketplaceRelease: { method: 'get', path: '/api/v1/instances/{instanceId}/release-updates' },
  /** GET /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  readStagingRecoveryCheckpoints: { method: 'get', path: '/api/v1/instances/{instanceId}/recovery-checkpoints/staging' },
  /** POST /api/v1/marketplace/connect-webhook */
  receiveMarketplaceConnectEvent: { method: 'post', path: '/api/v1/marketplace/connect-webhook' },
  /** POST /api/v1/marketplace/payment-webhook */
  receiveMarketplacePaymentEvent: { method: 'post', path: '/api/v1/marketplace/payment-webhook' },
  /** PUT /api/v1/support/proposals/{proposalId}/delivery */
  receiveProposalDelivery: { method: 'put', path: '/api/v1/support/proposals/{proposalId}/delivery' },
  /** PUT /api/v1/support/proposals/{proposalId}/status */
  receiveProposalReviewStatus: { method: 'put', path: '/api/v1/support/proposals/{proposalId}/status' },
  /** PUT /api/v1/support/proposals/{proposalId} */
  receiveSupportProposal: { method: 'put', path: '/api/v1/support/proposals/{proposalId}' },
  /** PUT /api/v1/support/proposals/{proposalId}/editions */
  receiveSupportProposalEdition: { method: 'put', path: '/api/v1/support/proposals/{proposalId}/editions' },
  /** POST /api/v1/teams/{teamId}/marketplace/orders/{orderId}/reconcile */
  reconcileMarketplaceOrder: { method: 'post', path: '/api/v1/teams/{teamId}/marketplace/orders/{orderId}/reconcile' },
  /** POST /api/v1/instances/{instanceId}/recovery-checkpoints/staging */
  recordStagingRecoveryCheckpoint: { method: 'post', path: '/api/v1/instances/{instanceId}/recovery-checkpoints/staging' },
  /** POST /api/v1/marketplace/installations/{installationId}/enrollment */
  redeemMarketplaceEnrollment: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/enrollment' },
  /** POST /api/v1/support/handoffs/redeem */
  redeemSupportHandoff: { method: 'post', path: '/api/v1/support/handoffs/redeem' },
  /** POST /api/v1/instances/{instanceId}/environments/{environment}/deployments */
  redeployHostedStarter: { method: 'post', path: '/api/v1/instances/{instanceId}/environments/{environment}/deployments' },
  /** POST /api/v1/instances/{instanceId}/redeploy */
  redeployInstance: { method: 'post', path: '/api/v1/instances/{instanceId}/redeploy' },
  /** POST /api/v1/marketplace/installation-sign-in-client */
  registerInstallationSignInClient: { method: 'post', path: '/api/v1/marketplace/installation-sign-in-client' },
  /** POST /api/v1/instances/{instanceId}/plan/from-repository */
  registerPlanFromRepository: { method: 'post', path: '/api/v1/instances/{instanceId}/plan/from-repository' },
  /** PUT /api/v1/support/proposals/{proposalId}/delivery/recipients */
  relayProposalRecipients: { method: 'put', path: '/api/v1/support/proposals/{proposalId}/delivery/recipients' },
  /** POST /api/v1/instances/{instanceId}/hosting/removal */
  removeInstanceHosting: { method: 'post', path: '/api/v1/instances/{instanceId}/hosting/removal' },
  /** POST /api/v1/teams/{teamId}/starter-launch/remove */
  removeStarterLaunch: { method: 'post', path: '/api/v1/teams/{teamId}/starter-launch/remove' },
  /** DELETE /api/v1/teams/{teamId}/members/{personId} */
  removeTeamMember: { method: 'delete', path: '/api/v1/teams/{teamId}/members/{personId}' },
  /** POST /api/v1/support/reports/{reportId}/reply */
  replyToSupportReport: { method: 'post', path: '/api/v1/support/reports/{reportId}/reply' },
  /** POST /api/v1/instances/{instanceId}/artifacts */
  reportArtifact: { method: 'post', path: '/api/v1/instances/{instanceId}/artifacts' },
  /** POST /api/v1/me/email-actions */
  requestAccountEmailAction: { method: 'post', path: '/api/v1/me/email-actions' },
  /** POST /api/v1/instances/{instanceId}/release-updates/restore */
  restoreMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/restore' },
  /** POST /api/v1/teams/{teamId}/support/reports/{reportId}/review */
  reviewSupportReport: { method: 'post', path: '/api/v1/teams/{teamId}/support/reports/{reportId}/review' },
  /** DELETE /api/v1/instances/{instanceId}/capability/{capability}/shares/{toTeamId} */
  revokeCapabilityShare: { method: 'delete', path: '/api/v1/instances/{instanceId}/capability/{capability}/shares/{toTeamId}' },
  /** POST /api/v1/marketplace/installations/{installationId}/disconnect */
  revokeEnrolledMarketplaceCredential: { method: 'post', path: '/api/v1/marketplace/installations/{installationId}/disconnect' },
  /** DELETE /api/v1/teams/{teamId}/invitations/{invitationId} */
  revokeInvitation: { method: 'delete', path: '/api/v1/teams/{teamId}/invitations/{invitationId}' },
  /** DELETE /api/v1/instances/{instanceId}/registry-keys/{keyId} */
  revokePrivateRegistryKey: { method: 'delete', path: '/api/v1/instances/{instanceId}/registry-keys/{keyId}' },
  /** DELETE /api/v1/instances/{instanceId}/bindings/identity/environments/{environment} */
  revokeSharedIdentityClient: { method: 'delete', path: '/api/v1/instances/{instanceId}/bindings/identity/environments/{environment}' },
  /** DELETE /api/v1/teams/{teamId}/registry-ci-keys/{keyId} */
  revokeSpokeCiRegistryKey: { method: 'delete', path: '/api/v1/teams/{teamId}/registry-ci-keys/{keyId}' },
  /** POST /api/v1/instances/{instanceId}/release-updates/rollback */
  rollbackStagingMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/rollback' },
  /** PUT /api/v1/teams/{teamId}/support/agent/configuration */
  saveTeamAgentConfiguration: { method: 'put', path: '/api/v1/teams/{teamId}/support/agent/configuration' },
  /** PUT /api/v1/teams/{teamId}/marketplace/platforms/{platformId}/maintenance */
  setMarketplaceMaintenance: { method: 'put', path: '/api/v1/teams/{teamId}/marketplace/platforms/{platformId}/maintenance' },
  /** PUT /api/v1/support/credit-reservations/{reservationId} */
  settleFeedbackCredits: { method: 'put', path: '/api/v1/support/credit-reservations/{reservationId}' },
  /** PUT /api/v1/instances/{instanceId}/capability/{capability}/shares */
  shareCapability: { method: 'put', path: '/api/v1/instances/{instanceId}/capability/{capability}/shares' },
  /** POST /api/v1/instances/{instanceId}/release-updates/stage */
  stageMarketplaceRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/release-updates/stage' },
  /** PUT /api/v1/teams/{teamId}/marketplace/installation-launches/{launchId} */
  startHubInstallation: { method: 'put', path: '/api/v1/teams/{teamId}/marketplace/installation-launches/{launchId}' },
  /** POST /api/v1/teams/{teamId}/starter-launch */
  startStarterLaunch: { method: 'post', path: '/api/v1/teams/{teamId}/starter-launch' },
  /** POST /api/v1/support/reports */
  submitSupportReport: { method: 'post', path: '/api/v1/support/reports' },
  /** POST /api/v1/instances/{instanceId}/registry-release */
  syncPrivateRegistryRelease: { method: 'post', path: '/api/v1/instances/{instanceId}/registry-release' },
  /** POST /api/v1/teams/{teamId}/support/reviews/{proposalId}/sync */
  syncProposalReview: { method: 'post', path: '/api/v1/teams/{teamId}/support/reviews/{proposalId}/sync' },
  /** POST /api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger */
  triggerDispatch: { method: 'post', path: '/api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger' },
  /** DELETE /api/v1/instances/{instanceId}/bindings/{capability} */
  unbindCapability: { method: 'delete', path: '/api/v1/instances/{instanceId}/bindings/{capability}' },
  /** DELETE /api/v1/me/hub-identity/{subject} */
  unlinkMyHubIdentity: { method: 'delete', path: '/api/v1/me/hub-identity/{subject}' },
  /** POST /api/v1/teams/{teamId}/starter-launch/openbao/unlock */
  unlockStarterOpenBao: { method: 'post', path: '/api/v1/teams/{teamId}/starter-launch/openbao/unlock' },
  /** POST /api/v1/me/emails */
  updateAccountEmails: { method: 'post', path: '/api/v1/me/emails' },
  /** PUT /api/v1/me/profile */
  updateAccountProfile: { method: 'put', path: '/api/v1/me/profile' },
  /** PATCH /api/v1/teams/{teamId}/marketplace/development */
  updateDevelopmentSubscription: { method: 'patch', path: '/api/v1/teams/{teamId}/marketplace/development' },
  /** PUT /api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand */
  updateHostedStarterBrand: { method: 'put', path: '/api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand' },
  /** PUT /api/v1/teams/{teamId}/hub-sign-in */
  updateHubSignIn: { method: 'put', path: '/api/v1/teams/{teamId}/hub-sign-in' },
  /** PUT /api/v1/me/notification-email */
  updateMyNotificationEmail: { method: 'put', path: '/api/v1/me/notification-email' },
  /** PUT /api/v1/instances/{instanceId}/notification-rules/{ruleId} */
  updateNotificationRule: { method: 'put', path: '/api/v1/instances/{instanceId}/notification-rules/{ruleId}' },
  /** PATCH /api/v1/teams/{teamId}/members/{personId} */
  updateTeamMemberRole: { method: 'patch', path: '/api/v1/teams/{teamId}/members/{personId}' },
} as const satisfies Record<OperationId, Endpoint>;

/**
 * The `{name}` placeholders in a templated path, read out of the literal `as const` preserved.
 */
type PathPlaceholders<T extends string> = T extends `${infer _Segment}{${infer Name}}${infer Rest}`
  ? Name | PathPlaceholders<Rest>
  : never;

/** Which parameters one operation must be *given*, because its path names them. */
export type PathParamsOf<O extends OperationId> = PathPlaceholders<(typeof ENDPOINTS)[O]['path']>;

/**
 * The fillability proof, and it is the half the shape guard above cannot give.
 *
 * `satisfies Record<OperationId, Endpoint>` proves the table is complete and well-shaped. It cannot
 * prove a route is *completable*: renaming `{instanceId}` to `{id}` is a legal `string`, and the shape
 * guard stays happy while the transport refuses, at request time, a request no caller could have typed
 * -- measured on this file. So every placeholder is checked against the operation's own REQUIRED
 * parameters, once per operation, at compile time. `ROUTES_ARE_FILLABLE` is `true` today, and the pair
 * naming the offender the moment a hand edit or a partial regeneration makes it not. (`api:types:check`
 * refuses the same edit from the other side, as staleness; this is the refusal that still speaks when
 * only the compiler is run.)
 */
type RequiredParamKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type UnfillableRoutes = {
  [O in OperationId]: Exclude<PathParamsOf<O>, RequiredParamKeys<ParamsOf<O>>>
}[OperationId];
type RoutesAreFillable = UnfillableRoutes extends never
  ? true
  : ['a route templates a hole that operation does not declare as a required parameter', UnfillableRoutes];
export const ROUTES_ARE_FILLABLE: RoutesAreFillable = true;
