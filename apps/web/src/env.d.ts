declare namespace App {
  interface Locals {
    gateway: ReturnType<typeof import('./server/gateway.ts').webGateway>;
    browserOrigin: string;
    identity: import('./server/session.ts').RequestIdentity;
    catalogUnavailable?: boolean;
    privateSetup?: import('@platfolio/api-contract/product-types').components['schemas']['Setup'];
  }
}

declare module '*.yaml?raw' {
  const content: string;
  export default content;
}
