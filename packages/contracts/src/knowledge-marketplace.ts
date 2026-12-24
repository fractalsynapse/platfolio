/** The host owns the catalog and authorization. The provider validates and projects the exchange format. */
export type KnowledgeEdition = { editionId: string; bookId: string; number: number; title: string; citation: string };

export interface KnowledgeDescriptor {
  sourceInstallationId: string;
  sourceCollectionId: string;
  sourceReleaseId: string;
  citation: string;
  format: 'treeseed-collection-xml/1';
  sha256: string;
  bytes: number;
  reuseTerms: string;
  editions: KnowledgeEdition[];
}

export type KnowledgePublicationInput = { title: string; summary: string; descriptor: KnowledgeDescriptor };

export interface KnowledgeMarketplaceBinding {
  project(input: KnowledgePublicationInput, artifact: Uint8Array): Promise<
    { ok: true; editions: readonly { editionId: string; markdown: string }[] } |
    { ok: false; reason: string }
  >;
}

export type KnowledgeReceipt = {
  id: string;
  listingId: string;
  releaseId: string;
  status: 'awaiting_artifact' | 'verifying' | 'published' | 'failed' | 'withdrawn';
  failure?: string;
};

export type KnowledgeGrant = { id: string; teamId: string; sourceInstallationId: string; sourceOrigin: string };
export type KnowledgeLocation = { repositoryId: string; commitSha: string };
export type KnowledgeRelease = { id: string; listingId: string; publishedAt: string; descriptor: KnowledgeDescriptor };
export type StoredKnowledgeRelease = KnowledgeRelease & { location: KnowledgeLocation; teamId: string; title: string; summary: string };
export type KnowledgeVerification = {
  id: string; listingId: string; releaseId: string; input: KnowledgePublicationInput; xml: Buffer; leaseId: string;
};
export type KnowledgeWindow = { after?: string | undefined; limit: number };

export interface KnowledgeCatalog {
  grant(grant: KnowledgeGrant, credentialDigest: string, requestKey: string): Promise<boolean>;
  authorize(teamId: string, credentialDigest: string): Promise<KnowledgeGrant | undefined>;
  revoke(teamId: string, grantId: string): Promise<boolean>;
  begin(grant: KnowledgeGrant, input: KnowledgePublicationInput, requestKey: string): Promise<KnowledgeReceipt | 'conflict' | undefined>;
  receipt(grant: KnowledgeGrant, publicationId: string): Promise<KnowledgeReceipt | undefined>;
  upload(grant: KnowledgeGrant, publicationId: string, xml: Buffer): Promise<KnowledgeReceipt | 'invalid' | undefined>;
  claim(): Promise<KnowledgeVerification | undefined>;
  complete(work: KnowledgeVerification, outcome: KnowledgeLocation | { failure: string } | 'retry'): Promise<boolean>;
  withdraw(teamId: string, releaseId: string, grant?: KnowledgeGrant): Promise<boolean>;
  listing(listingId: string): Promise<StoredKnowledgeRelease | undefined>;
  listings(window: KnowledgeWindow & { query?: string | undefined }): Promise<StoredKnowledgeRelease[]>;
  releases(listingId: string, window: KnowledgeWindow): Promise<StoredKnowledgeRelease[]>;
  release(releaseId: string, listingId?: string): Promise<StoredKnowledgeRelease | undefined>;
}
