declare namespace App {
  interface Locals {
    identity: import('./server/session.ts').RequestIdentity;
    catalogUnavailable?: boolean;
  }
}
