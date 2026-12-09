declare namespace App {
  interface Locals {
    browserOrigin: string;
    identity: import('./server/session.ts').RequestIdentity;
    catalogUnavailable?: boolean;
    privateSetup?: import('@platfolio/api-contract/product-types').components['schemas']['Setup'];
  }
}
