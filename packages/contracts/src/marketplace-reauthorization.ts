export interface MarketplaceReauthorization {
  id: string;
  expiresAt: string;
}

export interface MarketplaceReauthorizationRequest extends MarketplaceReauthorization {
  teamId: string;
  installationId: string;
  actorId: string;
  requestKey: string;
  now: string;
}

export interface MarketplaceReauthorizationRedemption {
  id: string;
  teamId: string;
  installationId: string;
  registryDigest: string;
  now: string;
}
