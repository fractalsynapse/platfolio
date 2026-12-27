# Compose input and hosting execution

The [hosting input reference](03-manifest-spec.md) defines how a normal Compose
file and separate Platfolio settings produce one provider plan. The app's
repository remains the source of its local Compose definition. The installation
owns the hosting choices and verifies the running result.

## Where execution happens

| Path | Execution |
| --- | --- |
| Official hub release | GitHub Actions builds, smoke-tests and publishes exact images. The hub deploy action applies the CI configuration with the hub's provider grant. |
| Private workspace launch or upgrade | The hub uses the pinned, image-only workspace installer in the customer-authorized Railway target. The owner completes identity, mail, vault and marketplace setup in their workspace. |
| App installed from a retained OCI release | The private workspace resolves the release and its receipt into a provider plan. Its installation worker applies the pinned images with its own provider connection. |
| Repository-based build | The repository's CI owns builds and pushes. Platfolio tracks the source revision, immutable build artifact, and deployment evidence. The managed GitHub Actions workflow remains available for configured repositories. |

[Hub and workspace release runbook](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release) ·
[Managed GitHub execution](04-execution-plane-github-workflows.md)

## Where to build a hosting feature

- Start with the normal user entry and the draft
  [sitemap](../sitemap.yaml), [OpenAPI](../openapi.yaml), and [MCP](../mcp.yaml).
  The app review shows Compose input, hosted settings, and resolved resources
  together. [Reviewed Configure deployment states](../mockups/README.md#compose-and-platfolio-hosting-settings)
- Reuse the capability and provider boundary from the
  [backend architecture](02-architecture.md). Each provider declares the
  features it can represent. A validation result identifies the conflicting
  service or setting before work is approved.
- Record the source, environment and intended digest before execution. Read
  provider state and health before calling a deployment verified. A retry
  reconciles with the previous operation. A cold redeploy resolves the
  existing pin. [Release and recovery workflows](../workflows.md#7-recover-move-or-leave)

The original execution proposals remain in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/13-compose-first-and-execution.md).
