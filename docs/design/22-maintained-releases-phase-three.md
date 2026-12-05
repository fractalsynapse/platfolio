# Phase 3 implementation plan

> Backend implementation and acceptance record. For current product workflows and interfaces,
> use the [design guide](../design.md), [workflow guide](../workflows.md), and product contracts.

A publisher ships an immutable OCI release. A private Platfolio owner acquires it, deploys it to
staging, and promotes the tested images to production. The owner can restore a previously acquired
release and its data with the hub offline, even after maintenance eligibility expires. This plan
implements the maintained releases phase of the [marketplace roadmap](19-marketplace-migration.md).
Payments, automated updates across customer fleets, and updates to source projects imported from
starter templates are outside this phase.

## Starting point

- The hub already issues version-scoped upload grants, publishes immutable bundles, records
  acquisitions, checks maintenance eligibility, and issues short-lived pull grants from receipts.
  Use the existing [OpenAPI operations](../../apps/control-plane/backend-operation-schemas.yaml) and
  [Phase 1 artifact delivery model](20-platform-catalog-phase-one.md).
- A private installation retains the receipt and plan for an exact release. Preparing the same
  install again returns the existing instance. Selecting a different release under that name
  currently returns a conflict. The existing redeploy path uses the retained release.
  See [private install preparation](../../apps/control-plane/src/private-marketplace-install.ts).
- The Phase 2 customer worker places credentials and tracks dependencies within the private
  installation. The staging spoke has demonstrated a vault restart and saved credential read
  with the hub API offline. That check covers secret recovery. Phase 3 also needs to exercise
  application artifacts and data from customer-controlled storage.
  [Shared Identity acceptance](21-shared-services-phase-two.md#hosted-acceptance-on-2026-11-27) ·
  [Staging vault acceptance](https://github.com/fractalsynapse/platfolio/pull/372)

## 3A — Define the API and preserve existing pins

Start in [OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml). Add private, instance-scoped operations
to stage an acquired release, read update status, promote the verified candidate, and restore a
retained release. Use explicit platform ID, version, and descriptor digest to select a release.
Mutation requests carry an idempotency key. Promotion names the staged operation and the expected
current production release. The API records the requesting owner and returns a durable operation
ID for polling. Read access uses the existing instance scope. Mutations require the local owner.

Record the active release per environment, the staged candidate, and its verified deployment
evidence. Store the acquisition reference, image set, applied plan hash, and provider deployment
identity alongside the operation. Reuse the existing control-plane store and deployment read-back
paths. Keep recovery and provider credential references in customer infrastructure. Status and
audits carry identifiers, observed outcomes, and redacted failure reasons.

Use a forward-only migration alongside the [existing persistence migrations](../../db/migrations/).
Initialize release tracking from the retained receipt and verified environment state. An older
install with no confirmed deployment pin can still use its established redeploy path. Require
read-back of the active deployment before offering it an upgrade. Preserve existing instance IDs,
initial receipts, and plan history. Keep the original install and redeploy API contracts compatible.

**Acceptance.** Run the API, generated type, and contract checks. Exercise the migration against
PostgreSQL with a pre-Phase 3 install. Its original pin still reads and redeploys. A repeat request
returns the same operation, a conflicting request returns a conflict, and cross-team lookups reveal
no instance or operation. An interrupted job resumes from recorded evidence without creating a
second deployment for the same action.

The 3A API records requests and last verified pins. Promotion requires stored staging evidence.
A restore request records a checkpoint reference for verification in 3D. The workers that apply
and reconcile these operations arrive in 3C and 3D.

## 3B — Publish, acquire, and retain two immutable releases

Use publisher CI for the selected application to build a release once. Reuse the hub's upload
grant and bundle publication operations. CI supplies the Compose recipe, the companion Platfolio
configuration, and the verified image digests. Keep the publisher's source repository and build
credentials in the publisher's account. Preserve the development Compose definition. Apply
hosting choices in the companion configuration and resolve service image pins when preparing the
deployment plan.

Use the existing offer and maintenance term to grant access to newly acquired maintained releases.
Acquisition still requires the exact descriptor digest. An existing receipt continues to allow
pull-grant renewal while marketplace enrollment is active, even after the maintenance term ends.
Keep explicit enrollment revocation separate. A customer-owned copy remains available through
the customer's own registry and credentials.

Before offering an offline restore for a release, have the private worker verify a customer-owned
copy of its receipt, recipe, image manifests, and layers. Preserve all published digests, including
indexes and their child manifests. Record the verified copy location and the mapping from each
published image to its customer registry reference. Resolve registry credentials through the
customer's OpenBao or provider path. Mark a release recoverable only after an independent pull
from that copy verifies the digest set.

**Acceptance.** Publish two versions of one approved OCI app. A repeat publication of identical
content returns the same descriptor. Different content at the same version is refused. Acquire
the first release and expire the maintenance term. A clean client can still obtain a grant for
the acquired version, and acquisition of the previously unacquired maintained version is refused.
The second version's digest alone grants no access. Exercise a separate buyer team and reject an
incomplete or altered registry copy. To continue into promotion with the same buyer, renew the
test term and acquire the second version explicitly.

Run `pnpm run marketplace:releases:smoke /path/to/platfolio-starter-web` with the OIDC-capable
publisher checkout. The smoke builds Starter Web twice, publishes both versions through a local
hub, and uses separate OCI registries for delivery and retention. It starts each retained image
after shutting down the hub and verifying the digest set through the customer registry.

For retention, configure `PLATFOLIO_RETAINED_REGISTRY`, `PLATFOLIO_RETAINED_REGISTRY_USER`, and
`PLATFOLIO_RETAINED_REGISTRY_PASSWORD` on the private installation worker in customer infrastructure.
Use a separate OCI Distribution registry with HTTPS, basic authentication, and direct blob reads.
The credential needs push and pull in the private worker's `platfolio/` repository prefix. The
worker writes verified receipts and released-to-retained image references under
`retained-marketplace-releases` on its persistent volume. A failed copy fails verification and
can be retried with the same acquisition. Phase 3D uses these artifacts for offline restore.

The staging hub's CI deployment enables OCI delivery when `PLATFOLIO_HUB_ARTIFACT_HOST` is set in
`staging-hub`. It gives the authenticated gateway its own HTTPS hostname and keeps Distribution
and its retained volume on the hub's private network. CI seeds the gateway's signing key once
and references it from the hub API. Use the existing Hub DNS artifact to set up that hostname.

### Publisher and buyer onboarding

On the hub, use **Connections → Publish from GitHub**. Approve the GitHub App for the selected
repository and authorize it as a publishing team owner. Pick the repository, marketplace listing,
release version, and offer. For an existing listing, use the same title, slug, and platform type.
The repository's default branch must include the Platfolio publishing workflow. GitHub Actions
builds inside the publisher's account and signs in with its job identity. The hub checks the
repository ID, workflow path, exact commit, release version, and offer before it issues an upload
grant or accepts publication. A publisher supplies no deployment token or Keycloak credentials.
OAuth approval and the pending release request expire and can be recreated after a hub restart.

On the spoke, prepare an OCI release from the marketplace, open **Manage app**, and select
**Keep a private copy**. The spoke worker saves a verified OCI image layout and the original
receipt, which includes the Compose recipe and configuration, on the spoke's persistent volume.
The action works before provisioning. The [spoke registry rollout](#integrated-private-registry)
will import these saved copies and replace this workflow with Docker and Podman access.
When the provider confirms that a prepared app has no hosting project yet, **Manage app**
shows **Ready to deploy**. If Platfolio cannot check the provider, the panel offers a retry.
The spoke worker replies with an empty 204 for a confirmed missing project. A refused or
unavailable worker continues to report a failed check.

For the staging hub, register the GitHub App callback at
`https://<staging-api-host>/api/v1/marketplace/github/callback` and configure the App variables
and secret in the `staging-hub` GitHub environment as declared in [the environment registry](../../environment.yaml).
Use a dedicated App for rollout. Repository dispatch needs Contents write on the selected repository.

### R2 storage for the staging registry

The staging registry can use a private R2 bucket as its Distribution storage backend. The OCI
hostname and digest pins stay the same. When Distribution sends a signed download for a blob,
the gateway forwards it only after confirming the grant covers the blob and the redirect targets
that digest in the configured bucket. Cloudflare serves the body directly. Keep the bucket private
and use a bucket-scoped Object Read & Write token for Distribution. GitHub Actions delivers the
S3 credentials to the backend and only that service. Use the staging R2 settings in
[the environment registry](../../environment.yaml). Unset those settings for the filesystem backend.

Before switching storage for an existing registry, copy its objects or mirror every referenced
manifest and blob without rewriting any digest. Check a clean client's push, authorized pull,
denied pull, and copy using the new storage, including Railway's fresh pull behavior. Preserve the
old volume until the new backend is verified. The signed R2 URL can be used until its own expiry,
including after a new registry request would be denied.

### Integrated private registry

Complete this rollout before the first 3C release deployment. The hub remains the publishing
registry and issues exact-release pull grants from acquisition receipts. Each spoke can enable
one OCI Distribution registry in its own infrastructure, with an authenticated HTTPS gateway,
durable storage, and a repository namespace per local team. Keep the storage backend on the
spoke's private network. Verify that the gateway is reachable from the hosting provider's image
pull path. Reuse the existing registry gateway, OCI graph verification and
[copy worker](../../scripts/customer-marketplace-retention.ts).
The hub and spoke have separate credentials and signing authority.

Start in [OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml) with team-scoped registry status,
release sync, and key creation, listing and revocation. An owner creates a registry key with
pull access to selected repositories or releases within the team. The spoke displays the secret
once, stores a verifier locally, and returns only key metadata on later reads. Docker and
Podman use the key as the registry password. The first gateway checks the key's local verifier
and exact release scope on every read. Revocation stops new requests, including those from a
client that already ran login. Check access before serving manifests, child manifests, and blobs,
including when teams share storage for identical content. Use a separate, narrowly scoped
service credential for deployments and a separate write identity for the spoke worker.

Expose the spoke registry on a listener dedicated to OCI traffic. The worker management
listener stays on the spoke's private network. Keep the registry key verifier on the worker's
persistent volume. An app owner creates and revokes keys from **Manage app** after the registry
verifies the acquired release. Key metadata and the scoped image list are local to the spoke.
The listener uses `PLATFOLIO_SPOKE_REGISTRY_ORIGIN` and `PLATFOLIO_SPOKE_REGISTRY_PORT`
(default `8081`). It uses the worker's configured retained registry as its backend. Route
the registry hostname to the OCI port, and keep the management port private.

On Railway, place one pinned Distribution backend with a persistent volume in the spoke
environment. Use its Railway private-network origin for the retained registry and attach
the worker's HTTPS domain to port 8081. Installation maintenance accepts the optional
backend and verifies that it has no public ingress. It checks that the worker's only
public route targets the OCI port.

After acquisition, the worker can sync the exact manifests, image indexes, child manifests and
blobs from the release's authorized registry source. Use the receipt's short-lived hub grant for
hub-hosted images. Reuse local blobs by digest, resume an interrupted sync against the same receipt,
and make a release available only after the destination graph and its digests verify. The spoke
can check for newer releases and show them in the UI.
For marketplace content, retain releases the team has acquired. Acquiring a successor and
promoting it are distinct owner actions. Retain releases referenced by a deployment, receipt
or recovery checkpoint across restarts, maintenance expiry and hub disconnect.

Roll out the registry and its credential issuer alongside the existing copy paths. Import
verified worker-volume layouts and existing customer registry copies using the original receipts.
Keep existing pins, published digest references and saved copies during import. Switch an
installation's pull source through an explicit verified deployment or recovery action. Preserve
the original Starter Web 0.1.0 deployment and its current pull path.

A first Railway apply can use a verified retained copy when a spoke OCI gateway is configured.
Resolve the provider pull reference from the original acquisition receipt and require the same
digest. Keep the catalog image and plan hash in the stored plan. On reapply, redeploy, and identity
placement, use the current provider image reference so existing services keep their pull source.
Issue a separate release-scoped deployment credential from the spoke. Its derivation seed and
verifier live on the private worker volume and the credential goes directly to Railway.

The first API reports and syncs the original OCI acquisition for an existing app. It uses the
spoke's configured retained registry. An older installation without this configuration can
still use its saved layout. Sync prefers a verified saved layout when available and records the
repository references only after verifying the destination. Team-issued pull keys and the
spoke registry gateway build on these recorded references.

Show registry setup, DNS instructions and key management under team **Connections**. Show sync
status, the exact image reference, and copyable Docker and Podman login and pull commands under
**Manage app**. The commands prompt for the key or read it from standard input. Retire the
manual copy workflow after retained images have a verified registry path. Use the spoke's
registry for 3C deployments and cold redeploys when the release is available there.

**Acceptance.** Import a release already saved on the worker and sync a second acquired release.
Use clean Docker and Podman clients to pull both releases by digest. Deny a different team's
key, an out-of-scope digest and a revoked key. Interrupt sync midway and verify that it resumes
without publishing an incomplete release or fetching already verified blobs again. With the hub
API and registry offline, repeat a fresh client pull and a Railway cold redeploy from the spoke.
Confirm the same digest set, the original 0.1.0 pin, and the UI's registry and sync status.

### Spoke-owned images and publication

Team CI pushes internal project images to the spoke registry by default. A team can create,
pull, and deploy its own images locally with the hub disconnected. Scope push keys to the
team's private image repositories. Scope deployment and operator keys to the images they
can pull. The spoke owns the private repository names, image bytes, and lifecycle.

An explicit publisher action selects the exact release descriptor, deployment files and
image digests for the hub. Publish only those coordinates and their required OCI objects.
For hub-hosted delivery, an authorized submission can upload to the version-scoped namespace
for verification. Grant marketplace access after publication succeeds and reclaim abandoned
uploads after their publication window. For upstream delivery, publish the exact references
and leave image bytes upstream. Spoke enrollment and a private image push create no hub
listing or upload. Acquisition sync moves published releases toward the spoke.

The spoke team owner issues a revocable push and pull key for one image repository from
Connections. Standard OCI clients use the key from their own CI secret store. These keys
cannot access acquired releases.

For explicit GitHub publication, the hub dispatches the selected digest. The approved job
reads that digest from the private repository configured in its own Actions settings.
It copies the exact OCI graph using the existing release upload grant and submits the
deployment recipe. The hub checks the release against the selected digest.

**Acceptance.** Push and cold-pull a private build with the hub offline. Confirm that the
hub receives no requests, catalog entry, or image objects. Select one exact release and
publish it explicitly. Confirm that the hub can grant access only to that release's image
graph and that the team's other builds remain visible only on the spoke.

### Upstream registry delivery

For open-source applications with anonymous OCI pulls, use the publisher's upstream registry.
The hub distributes the release metadata and pins. Resolve the spoke's image alias to the
verified upstream digest and let the client download from that upstream wherever the client
supports it. When a client needs a proxy, serve that request through the spoke. Keep mirroring
into the spoke's durable storage optional for public releases that need offline recovery.

Allow customers to connect an existing private OCI registry under team **Connections**. A local
owner approves its HTTPS origin, repository scope and pull credential. Put the credential in the
spoke's OpenBao and retain its reference locally. The spoke can serve authorized pulls through its
own registry or sync the acquired digests for durable retention. Marketplace listings for an
external private registry need a publisher-approved way to delegate narrowly scoped pull access.
Use the hub acquisition receipt to authorize the release and resolve delegated access at the spoke.
Keep publisher and buyer upstream credentials separate from the marketplace record and client login keys.

Record delivery mode, upstream repository and immutable digests in the hashed release descriptor
when publishing external image bundles. The absence of a delivery mode continues to mean the
existing registry route. Show **Pulls from upstream** and **Available offline** as distinct
states. Enable offline recovery after the spoke verifies a complete local copy. Route public and
private reads only to verified upstreams and approved token or storage origins. Scope token
requests to the exact repository and strip credentials on cross-origin redirects. For public
image verification, start with the existing anonymous registry allowlist and reuse the OCI
manifest graph checks. Then add public bundle delivery, followed by private connections and
delegated pulls, through OpenAPI and the spoke gateway.

**Acceptance.** Exercise an anonymous upstream and a private upstream by digest. For a public
proxied release, confirm that the hub serves metadata and no image bytes or retained objects.
For a private release, verify authorized pulls and reject cross-team, revoked and out-of-scope
credentials. Confirm that the upstream sees only its own credential. An upstream outage makes a
proxy-only release unavailable and leaves a locally retained release pullable. Repeat with both
Docker and Podman, and preserve all existing release digests.

## 3C — Verify staging and promote the same images

Use the [integrated private registry](#integrated-private-registry) as the pull source for the
candidate. Stage a release on the existing instance in a separately configured staging environment.
Before applying, verify the acquired receipt, expected current pin, target project and environment,
required configuration, and declared dependencies. Check that Shared Identity bindings and
credential placements still resolve for the target when the release declares them. The worker
applies through the existing provider integration. Read back the running image set, provider
readiness, and application health. Tie the verification result to the staged operation and its
resolved plan.

For an image-only staging upgrade, keep the hosting recipe and existing placements unchanged.
Record the selected immutable release before applying it. The worker uses the spoke registry
and updates only the existing staging image sources. Verify the live digests before advancing
the active pin. Image-only staging rollback uses the previous verified release through the same
path. Treat data checkpoint recovery as a separate operation.

Offer production promotion only for a verified staging operation. Show the owner the exact
candidate and any production configuration or dependency failures. Resolve production
configuration locally and use the identical service-to-image digest set from staging. Recheck
that the staged deployment still matches its evidence and that the expected production pin is
current. Serialize operations against the same environment and reconcile after lost responses
before retrying provider changes. Advance the active pin only after the candidate is observed
healthy in that environment. Record any mismatch between the last verified pin and the observed
provider deployment while a failed change is being recovered.

Deliver the update, verification, and promotion states through the spoke's existing Deployments
screen and generated API SDK. Surface the specific failed prerequisite and the action the owner
can take. The first promotion demonstration can use an update with no data migration. A stateful
upgrade requires the verified recovery checkpoint in 3D before production apply.

**Acceptance.** Deploy the successor to staging while production keeps its original pin. A
missing binding, unhealthy deployment, changed staged image, or stale production pin blocks
promotion. After explicit approval, Railway read-back shows the same staged and production image
digests. Record each environment's plan hash and deployment ID. Verify that a retry and a
concurrent request cannot advance the release twice.

## 3D — Rehearse stateful recovery and an offline restore

Start with the staging spoke and the installed Starter Web OCI rehearsal. Resolve its single
Postgres volume from the verified release plan and Railway's live service placement. The owner
records when writes paused and selects a Railway backup created after that cutoff. Verify the
active deployment and reread every retained image layer from the spoke registry before saving
the checkpoint. Store the backup and volume identifiers, timing, and release evidence on the
spoke. This checkpoint records the backup; recovery readiness requires a successful restore rehearsal.

Railway volume backups restore within the same project and environment. Railway stages a
replacement volume and retains the previous volume unmounted. Keep the volume swap in Railway's
review flow. Stop the staging app deployments before swapping the database volume. The spoke
prepares a scoped recovery operation, then reads back the replacement
volume, cold-deploys the locally retained image and verifies the application data before updating
the active release. Replaying verification uses the recorded deployment and recovery evidence. See
[Railway Backups](https://docs.railway.com/volumes/backups).

The immutable release companion can declare a schema and a GET verification path for one app
service. The app returns the schema and a digest of its recovery probe. The spoke records that
evidence with the backup and requires a matching read after recovery. The first version of this
workflow supports a single staging Postgres volume. Production promotion stays gated for declared
schema changes until production recovery checkpoint review and rehearsal are available.

Before applying a stateful upgrade, require a customer-owned checkpoint that pairs the previous
release, its verified registry copy, and the matching application data backup. Record the scope
of the backup, the data or schema compatibility declared by the release, the restoration target,
and the evidence from a restore rehearsal. Establish the write cutoff and show the owner the
recovery point that will be restored. Refuse stateful production apply until the checkpoint is
usable and the owner has reviewed the recovery point.

Use the existing provider and storage paths to verify one recovery method for the chosen app.
Confirm whether that method can restore the required state to the authorized target before adding
provider automation. A restore uses the saved release and verified customer registry copy,
the matching data backup, and current environment configuration from the private installation.
Keep secret values in the owner's infrastructure. Verify the data restore and app health before
marking the restored release active. Expose a resumable operation when the provider accepts a
restore but the final read-back is interrupted.

**Acceptance.** Write a known record before a versioned data migration. Rehearse restoring the
previous schema and verify the exact record with the previous pinned image. Apply the successor
and verify that its migration ran and the record remains readable. Expire maintenance and make
the hub API and marketplace registry unavailable to the restoration target. Start from a fresh
runtime that must pull from the customer's registry. With local owner access and the spoke's
saved credentials, restore the previous release and its matching data. Verify startup, the
digest, and the saved record through the application. A missing backup, missing layer, mismatched
digest, or incompatible checkpoint stops recovery with a specific failure.

## Delivery and sign-off

Start with the OIDC-capable Starter Web OCI line as the approved stateful test app. Confirm an
authorized existing staging target for it before any Railway apply. Keep the original staging
Starter Web **0.1.0** deployment on its recorded revision. Check that pin before and after hosted
acceptance. Keep the hosted owner sign-in outage check and the production spoke's first pinned
app deployment visible in [#288](https://github.com/fractalsynapse/platfolio/issues/288).

Exercise the contracts and the full release and recovery sequence locally before using Railway
quota. Run `pnpm run verify` for implementation changes, including its OpenAPI, generated API
types, contract and UI checks. Run Postgres conformance against migrated data. For hosted
acceptance, use the approved projects and record observed deployment IDs, image digests,
health results, backup and restore identifiers, and the offline read-back. Verify promotion and
recovery through the spoke UI. Follow the [release policy](../MAINTAINING.md#release-policy) for
production approval and the [tenant safety checks](../../.agents/skills/tenant-safety-check/SKILL.md)
for authorization, credential custody, and tenant isolation.

Start implementation with 3A. Schedule the hosted run after the local stateful recovery rehearsal
and confirmation of the existing test target and its backup method.
