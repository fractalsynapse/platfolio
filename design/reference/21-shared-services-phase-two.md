# Phase 2 backend record · Shared services and identity

A service binding records the consumer, provider, permitted contract and
environment. The private worker places credentials through its own OpenBao and
authorized provider connection. Removal checks active dependants. Shared
Identity has an app-specific client, scope, and callback. The app's end users
have their own access policy.

Optional hub sign-in uses a linked identity. A local user must authorize the
link and retains only their existing local access. The workspace's own
Keycloak and local owner sign-in continue independently of the hub.
[Identity boundaries](05-identity.md) · [Bindings tests](../../apps/control-plane/test/bindings.test.ts) ·
[Hub sign-in tests](../../apps/control-plane/test/hub-sign-in.test.ts)

## Hosted acceptance on 2026-11-27

The earlier rehearsal tested Shared Identity and an OIDC-capable Starter Web
release in distinct Railway projects. The
[acceptance and rollout record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/21-shared-services-phase-two.md#hosted-acceptance-on-2026-11-27)
retains the measured connectivity, credential placement, revocation and
recovery results. Use the [app and shared-service workflows](../workflows.md#5-connect-apps-into-a-larger-system)
and product contracts for interface work.
