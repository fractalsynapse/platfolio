import { Context, Service } from 'cordis';
import type { GatewayProfile } from './gateway-profile.ts';

export class GatewayProfileService extends Service<GatewayProfile> {
  static provide = 'gatewayProfile' as const;

  readonly profile: GatewayProfile;

  constructor(ctx: Context, profile: GatewayProfile) {
    super(ctx, 'gatewayProfile');
    this.profile = profile;
  }
}

declare module 'cordis' {
  interface Context {
    gatewayProfile: GatewayProfileService;
  }
}
