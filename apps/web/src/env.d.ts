declare namespace App {
  interface Locals {
    presentation: typeof import('./server/presentation.ts').presentation;
    gateway: ReturnType<typeof import('./server/gateway.ts').webGateway>;
    browserOrigin: string;
    /** Trusted mount path for gateways hosted below the site root. */
    cookiePathPrefix?: string;
    identity: import('./server/session.ts').RequestIdentity;
    catalogUnavailable?: boolean;
    workspaceOutcome?: string;
    productUrl?: URL;
    pageInputs?: import('./server/page-inputs.d.ts').PageInputs;
    privateSetup?: import('@platfolio/api-contract/product-types').components['schemas']['Setup'];
  }
}
