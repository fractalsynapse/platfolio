# Distribution and licensing

GitHub Actions builds and smoke-tests immutable OCI images. CI deploys the hub
from the shared [Compose topology](../../compose.yaml) and the hub's dedicated
configuration. The hub launches private workspaces from a pinned image-only
package. A workspace owns its own identity and secret services.
[Installation roles](18-hub-and-private-installations.md#installation-roles) ·
[Hub and private workspace release](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)

Docker Compose starts the local development stack. Marketplace publishers
release a pinned source starter or a pinned OCI recipe. A buyer's receipt and
the retained images support recovery of a previously acquired release.
[Compose-first execution](13-compose-first-and-execution.md) ·
[Publishing and access workflows](../workflows.md#8-publish-platforms-and-manage-marketplace-access)

## Licensing

The [repository license](../../LICENSE) records the Apache-2.0 grant.
[D18](01-product-and-decisions.md#decision-register) records the maintainer's choice.

### Remaining under D18

The earlier packaging and licensing discussion considered trademark policy and
how to document any separately distributed assets. Those proposals do not
establish release or licensing policy for those assets. The original discussion
remains in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/08-distribution-and-licensing.md).
