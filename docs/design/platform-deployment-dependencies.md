# Platform deployment dependencies

**Draft for exact maintainer review.** The prior dependency contract was
approved at `a65873d023e1f83fb6bd41e6d124c42ff924a395`.

The Platforms release carries dependency requirements in
`x-platfolio.dependencies` in the exact approved Compose recipe. The recipe
digest covers the declarations, image map, and input inventory. It pins contract names and
versions, placement modes, and the mapping from named outputs to app inputs.
Configuration shows the requirements and saves choices for one app environment.
The existing deployment review binds the chosen placement and shared-service
request to the definition, hosting connection, and environment. The review
lists dependency placements with the existing changes and blockers, so its
shared response schema keeps the approved contribution digest for Server.
The added public fields belong to the app definition and hosting mappings.
[Sitemap](../sitemap.yaml) · [OpenAPI](../openapi.yaml) · [MCP](../mcp.yaml)

Cordis resolves reviewed capability adapters when the private deployment
worker starts. A declaration selects a registered, versioned capability.
The adapter owns its available modes, output types, validation, and receipt
reconciliation. The host validates the declared service, input name, and
output against that capability and the selected provider before apply.
One adapter can resolve values through native provider references. Another
can resolve an approved shared-service grant and deliver credentials through
the private worker's scoped Vault. A release names outputs and inputs only.
Provider addresses, values, and credentials belong to the buyer environment.
[Cordis seams](10-cordis-kernel-and-extension-seams.md)

| TreeSeed requirement | Placement | Execution |
| --- | --- | --- |
| PostgreSQL | Managed | Provision the logical database for this app environment and map the selected PostgreSQL outputs into the app. Verify the database before the app starts. |
| OpenID Connect | Shared | Use the spoke's default team application issuer when the environment has no explicit identity-service selection. Register a separate public PKCE client for the app environment and its exact callbacks before startup. An approved identity-service request can override the default. |
| TreeDX | Shared | Approve the running service for the consumer environment on the same spoke. Allocate and verify the environment's own private repository and scoped credential before startup. |

Apply reserves the final app origin before registering the OIDC callback.
Shared approval proves that the consumer can receive the scoped credential.
If a dependency is pending, unavailable, revoked, or mismatched, the
operation records the reason and resumes from saved receipts. It opens the
application only after every required dependency supplies its reviewed
outputs. Retries reuse receipts scoped to the exact app environment, dependency
and placement. Failure preserves pre-existing shared resources and the last
verified running deployment. A changed selection requires a fresh review.

Requirements without a supported adapter and mode produce a blocker. The
dependency contract is shared across hosting providers. The first
installation rehearsal uses the Railway hosting lane. Server qualification
is owned by the separate Server workstream.

Releases without dependencies keep the previous recipe digest and
configuration behavior. Pin all bundled service images through the existing
release flow. A shared choice starts only the selected services while
preserving the approved image map. Use backward-compatible storage for
dependency receipts and placement records so pre-existing apps and releases
remain usable. When rolling back a deployment, keep dependency ownership
and retained data until the prior configuration is verified.

The Railway rehearsal exercises default team OIDC and same-spoke TreeDX on
a disposable paired spoke with managed PostgreSQL and an exact TreeSeed image.
Verify login through the common issuer, distinct clients and private repositories
for the consumer environments, exact edition writes and reads, replay, and
credential renewal and revocation scoped to one consumer. Rehearse the exact packed
TreeSeed SDK in TeamSeed's cooperative profile before publication.

## Installer behavior

The portable compiler retains dependency requirements inside the reviewed
Compose recipe. Capability-owned inputs stay outside the buyer's value and
secret inventory. The reviewed placement for PostgreSQL uses the hosting
provider's managed database and references its named outputs through the
Cordis registry.

The API and installation worker load executable dependency adapters from
the same locked Cordis spoke profile. The profile pins each package module.
A deployment review includes the module digest, declared inputs, approved
shared-service request or bundled companion, and any exact callback
binding. The worker requires that digest and binds only the mapped outputs.
It gives an adapter access to a receipt scoped to its capability, app,
environment, and dependency. Shared authorities may be read only for the
approved provider, service, contract version, and approval.

The host owns readiness sequencing, managed PostgreSQL references, private
configuration delivery, and renewal deployment journals. Adapters can
supply variables for a reviewed private companion. The provider verifies
the companion before starting consumers. A full-environment redeploy can
renew a credential without replacing the service or volume.

The spoke API and installation worker both register Platfolio's OIDC and
TreeDX Cordis adapters. Applications declare capabilities and named inputs in
Compose. They configure hosting defaults in `.platfolio/hosting.yaml`.
TreeSeed's Platforms recipe chooses a shared TreeDX deployment. Its
`@platfolio/treeseed` package supplies Knowledge on the marketplace hub.

## Team identity default

The Railway spoke installer provisions a `platfolio-apps` realm on its
Keycloak deployment. It generates a realm-local client registration
credential and shares it with the installation worker. The existing
operator realm has independent users and permissions. An application can
omit the explicit OIDC service selection to use this default. The review
pins its public origin and callback paths. The worker verifies the
application realm and registers the client's exact callbacks before the
application starts.

## Same-spoke TreeDX

Deploy TreeDX as a separate shared service with a reachable HTTPS endpoint
and repository-scoped writable workspaces. Offer the running service to the
workspace with capability `treedx` and contract version `1.0.0`. Use the same
request and provider approval operations from the consumer and provider
environments. The spoke records those decisions locally. Review and apply
the app deployment with that approved request as its TreeDX selection.

The shared service operator authorizes repository provisioning once per
service publication. In the spoke's OpenBao KV, store the provider's exact
HTTPS `origin`, administrative `token`, delegated signing `issuer`,
`audience`, `kid`, and PKCS#8 `key` under
`customer-launch/data/integrations/deployment-dependencies/local/<key>`.
The key is the lowercase SHA-256 of the JSON array
`["treedx@1", installationId, serviceId, contractVersion, publicationPlanId]`.
Use owner-controlled Vault access to configure the authority. It is shared
across approved consumers of this service publication. The worker never
places that authority in an application. The review and apply checks bind
the approval to the same publication, provider deployment, consumer and
environment. Each app environment receives access to its own repository.

Platfolio also retains the generic bundled TreeDX adapter and companion
image source. A recipe that uses it pins the private companion image and its
data volume. TreeSeed's hosted recipe selects the separate shared service.
