declare namespace App {
  interface Locals {
    gateway: ReturnType<typeof import('./server/gateway.ts').webGateway>;
    browserOrigin: string;
    identity: import('./server/session.ts').RequestIdentity;
    catalogUnavailable?: boolean;
    workspaceOutcome?: string;
    privateSetup?: import('@platfolio/api-contract/product-types').components['schemas']['Setup'];
  }
}
