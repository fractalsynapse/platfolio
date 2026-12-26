# Phase 3 backend record · Maintained releases

Each released descriptor binds the recipe, image digests, and release identity.
Each private app environment records its applied pin. A promotion uses the
images that were verified on staging. A rollback or stateful restore resolves
its original target and retained artifacts before execution.
[Release update tests](../../apps/control-plane/test/private-release-updates.test.ts) ·
[Release and recovery workflows](../workflows.md#7-recover-move-or-leave)

## Integrated private registry

The hub delivers published release artifacts through its OCI interface. The
spoke can retain an acquired release in its own registry for offline pulls.
Provide scoped pull and CI push access. A retained copy carries verified
manifests and blobs for the receipt. [Artifact tests](../../apps/control-plane/test/marketplace-artifacts.test.ts)

## Spoke-owned images and publication

Private CI pushes images to its own spoke registry. Publish explicitly
approved release digests and deployment recipes to the hub. Keep unrelated
images, source, and registry credentials with the publisher's installation.

## Upstream registry delivery

A public upstream or an authorized private upstream can supply an immutable
image. Private upstream credentials remain under the responsible workspace's
custody. Online availability and verified offline retention are separate states.
[Sync or retain a release](../workflows.md#sync-or-retain-an-acquired-release)

The [implementation and staging evidence](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/22-maintained-releases-phase-three.md)
records the earlier OCI, promotion, rollback, and offline restore rehearsals.
