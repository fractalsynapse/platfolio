# Phase 1 backend record · Platform catalog

A listing identifies the platform. A release pins what the publisher shipped.
An acquisition records what the team acquired. An instance records the team's
own deployment. The [hosting input reference](03-manifest-spec.md#kind-and-mode-defaults)
describes the difference between a marketplace variant and an execution kind.

| Variant | Delivery |
| --- | --- |
| Starter template | Pinned source, Compose and CI materials that the buyer can build in its own repository |
| Shared service | Pinned recipe and images for an API or a background worker, with declared outputs where applicable |
| Hosted application | Pinned recipe and images for an app that serves its own users |

The catalog migration retains existing release identities and pins. Acquiring
a release produces a scoped receipt. The private installer verifies the
receipt, recipe, and images before it deploys the app. The
[catalog tests](../../apps/control-plane/test/platform-catalog.test.ts) and
[private installer tests](../../apps/control-plane/test/private-marketplace-install.test.ts)
protect the retained backend behavior.

The [November 27 hosted apply and cold redeploy](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/20-platform-catalog-phase-one.md#hosted-apply-and-cold-redeploy-measured-on-2026-11-27)
records acceptance against the former staging deployment. For the redesigned
experience, start with [acquiring a release](../workflows.md#acquire-and-prepare-a-shared-service-or-hosted-application).
