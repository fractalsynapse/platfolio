# Server runner setup, certificates and fleet placement

## Proposed shared Server fleet

Use one Server fleet per fleet owner. In **Connections → Server runners**,
show **Servers** and **Awaiting approval**, with a **Runner installer** card
and inline health, capacity and update progress. Copy one private fleet installer
to the servers that should join that fleet. A hub
and its authorized spokes can use the same fleet through installation- and
team-scoped grants. The fleet owner governs membership and the release pin.
Each installation retains authority over its own workloads and DNS grants.
The runner keeps a host identity and separate scoped bindings for each
installation. The hub keeps its temporary bootstrap consent and each spoke
keeps long-lived provider credentials in its own Vault.

### Reuse a fleet installer across servers and installations

The maintainer approved the matched installer filename and Fleet access
revision `959e52f0f9e94cdaf81baf4df07384769138b2bc` on December 19, 2026.

Download one private zero-argument installer from the fleet owner’s Server
runners page. Copy the same file to each host and run the displayed command
from a local sudo session. The installer is valid for new registrations for
seven days from issuance. Each host generates its own key and appears in
**Awaiting approval** with its own fingerprint. Once registration is recorded,
the owner can review it after the enrollment window closes.

The fleet’s enrolled hosts can serve its hub and authorized spokes through
their existing Fleet access grants. The installer enrolls each host with the
fleet owner’s installation and team. It does not create a second identity or
grant access to another team. Linked installations can use approved runners
as deployment destinations and continue to review delegations independently.

Preparing an installer requires an interactive fleet owner. A protected
download link discloses its bytes once to that same session. The downloaded
file carries the current fleet enrollment grant, which accepts one
registration per distinct runner key. Downloading another copy during an
active enrollment window retains the grant and its existing deadline. Show
the filename `platfolio-runner-installer.sh`, the seven-day deadline and the
current registration count. The download and installation command use the
same filename for every generation. Server runners has one **Download
installer** action. Under **Fleet access**, the owner can **Replace
enrollment grant** if a copy was shared accidentally. Confirmation
invalidates older files and unused challenges and makes a current copy
available. A release activation change also fences old installer grants.
Submitted registrations and approved hosts retain their original identities,
TLS policy and work.

Keep issued credentials out of logs, URLs, MCP and inventory projections.
Retain a verifier and exact grant metadata, including the issuer, owner team,
fleet, release and deadline. The server reserves a distinct runner target per
public key and validates existing short-lived machine proofs against that
target. A retried registration for the same key can recover its original
receipt without making another registration. Require the normal owner
fingerprint approval for deployment eligibility. Previously issued per-host
installers and exact updater bootstraps keep their original behavior.

Verify with at least three hosts using one file, including concurrent
registration, a lost response, retry after restart, reuse the following day,
and review after expiry. Verify a replaced or expired file refuses new
registrations while staged approvals and running workloads remain usable.
Check that an authorized spoke can place work on the shared fleet and another
team or fleet cannot reuse its enrollment authority. Capture the first
blocker and verified outcome on hub and spoke at 360 px and desktop, in both
themes. Use an exact native pin and the existing staged hosts for live
acceptance.

#### Runner sign-in and continuation proposal

The maintainer approved revision `018b89fc364802b1d18ddec2b0c3e56cbca2dfa3` on December 19, 2026.

**Download installer** serves the current private installer using the owner's
existing interactive session. Each request issues a separate browser
download for the same grant and deadline. If there is no usable grant for the
current release, creation requires fresh sign-in. **Replace enrollment grant**
still confirms the consequences before submission. The existing five-minute
freshness check still applies to creation, replacement and other runner
actions that already require step-up. Routine reads use the regular owner
session.

When a submitted action needs fresh sign-in, retain its exact validated
intent with the server-held identity handoff. The same authorized owner
returns to the chosen task. For installer creation or replacement, start the
download and show the result on the originating page. For a runner decision,
show the recorded result on that runner. For DNS authorization, open the
reviewed provider consent. For a plan, complete only the submitted action.
If the owner chose **Approve and apply**, complete the reviewed sequence.
If the browser blocks the attachment, offer another download of the
current grant from the result.

Check the browser, owner identity, current authority, resource and reviewed
state before resuming once. Keep the original idempotency key. If a grant,
runner review, provider scope or plan changed, show the relevant review with
an explanation. A cancelled sign-in, expired handoff or different account
cannot complete the action. A lost result after success can be recovered
without replacing a grant again. Browser handoff expiry has no effect on
pending runner approvals or the enrollment deadline.

Acceptance covers a repeat download with an owner session older than five
minutes, grant creation and replacement with exactly one submitted action,
permission loss, concurrent replacement, changed runner evidence, wrong
browser or account, cancelled and replayed callbacks, and automatic
navigation to the verified result or provider consent. Verify signed bytes,
deadlines and enrollment effects against the active Server pin. Confirm
existing scope and MCP boundaries and exercise both hub and spoke browsers
at desktop and 360 px in both themes. Existing pinned Server releases keep
their declared wire shapes. Validate their exact contribution metadata
before changing the gateway policy and test that their active bindings
recover after restart.

### Place workloads across the fleet

Select **Server fleet** for a workspace or app environment. The existing
placement seam sends the reviewed services and resource requirements to the
fleet. Eligible runners compare the request against fresh CPU, memory, disk
and GPU observations and their reservations. The first eligible claim
acquires a fenced lease and an atomic reservation. Use one capacity ledger
across participating installations so a hub launch and a spoke app deploy
cannot claim the same headroom. Keep existing workloads and volumes on
their recorded placement until an approved migration. Retire SSH app
hosting after the fleet path verifies deployment, ingress and rollback for
existing workloads. Preserve their running Compose projects and recovery
evidence through the transition.

### Keep ingress running during runner updates

The runner owns the lifecycle of a separate, digest-pinned proxy service
running as its own Compose project on each server. It renders approved
routes, mounts the required TLS material, checks HTTPS, and applies
validated configuration. The proxy retains its last verified routes and
certificates across runner upgrades. Keep its management endpoint private
to the host and scoped to the runner. The runner obtains certificates
through Marketplace DNS-01 and keeps private keys on the host.

Give the fleet one ingress endpoint that private DNS resolves for hosted
names. The fleet ingress receives the hostname and forwards it to the
current placement over an authenticated private connection between hosts.
Keep placement out of user-facing DNS and URLs. Publish routes after backend
health checks. A verified placement keeps its route while its approved runner
checks readiness after an upgrade. Withdraw the route when the placement is
retired or its runner binding is revoked. A hostname can have several backends
only when the workload and its data support replicas. A proxy
configuration reload and a proxy image replacement have separate
availability requirements. A redundant fleet entry point allows proxy
replacements to proceed one instance at a time.

### Proposed private fleet ingress and attested workspace releases

#### One private workspace suffix

In **Connections → Server runners → Fleet access**, the fleet owner reviews a
dedicated workspace suffix within the approved certificate scope. Platfolio
derives an ingress gateway from approved discovery and pins its address and
binding in the plan. The owner copies one wildcard A or AAAA record into the
private DNS resolver. For example, `*.fleet.treeseed.dev` points at the reviewed
private gateway address. Use a private wildcard record for the fleet. ACME
DNS-01 writes the separate challenge TXT record through the selected Marketplace
DNS connection. Saving a private record grants no public DNS provider access.

The first rollout uses one bound gateway, with no implicit DNS failover. If that
gateway becomes unavailable, report the ingress blocker and retain existing
route configuration. Replacing the gateway requires a reviewed endpoint change.
Its DNS record remains independent of workload placement. Gateway redundancy can
use an independently managed private entry address after that topology is verified.

The gateway keeps a separate fleet wildcard certificate and private key alongside
its existing host TLS. It obtains the wildcard through the existing reviewed TLS
rollout and Marketplace DNS-01 flow for the single fleet challenge owner. The
hub keeps temporary provider consent only and the spoke uses its own Vault
connection. The runner on the gateway owns the local wildcard key. Placement
runners retain their own host certificates and mutually authenticated private
listeners.

Give Site, API, Identity and Registry single-label service names under the shared
suffix. Put the exact four origins in the approved placement. The winning runner
starts the Compose workspace, verifies the local backends and reports the approved
service digest with its live lease. The gateway installs only the signed routes for
that deployment and forwards to the authenticated placement runner. Complete the
operation after resolving the shared names from the private network and verifying
HTTPS and the workspace release. Withdraw an incomplete route when its lease is
revoked or expires. Existing workspace origins and their certificate bindings
remain stable until an explicit address migration.

#### CI signs the exact workspace build

Render the Server workspace bytes from the same tested candidate and reviewed
Railway recipe. The protected first-party GitHub Actions workflow attests the exact
manifest with its short-lived GitHub OIDC identity using GitHub artifact
attestations. Publish the manifest and its Sigstore bundle together at an immutable
HTTPS address, verify the readback, and register the exact envelope digest and
approved image pin. Register nothing if attestation, publication or readback
fails. Use the repository release identity already associated with the build.
The staging job accepts the exact tested staging commit. Stable production
publication remains under the authorized repository tag and release gate.

Bundle a maintained Sigstore verifier or the approved GitHub verifier with the
native runner. Verify the attestation independently on the runner before any
Compose write. Bind the artifact subject to the manifest bytes and require the
locally approved trust roots, GitHub issuer, first-party repository identity,
approved workflow, hosted runner, source reference and exact commit in the review.
Pin the trust policy independently of job and registry inputs. Package the
attestation evidence so the runner can verify it using its approved trust
material without a GitHub login. Check that the manifest still matches the
installer digest, exact release pin, plugin profile and reviewed image digests.
The separately signed placement job continues to authorize the attempt.

When the approved installation template configures a hub artifact registry,
carry that HTTPS origin in the signed workspace manifest. Set it on both the
workspace API and worker. The API uses it to prepare the retained release recipe
and the worker uses it to check the scoped publication intake before copying
images. Previously signed manifests remain usable without the optional origin.

Use keyless publication for new compatible workspace launches. Keep existing
Ed25519 workspace artifacts available for their retained authorizations and use
the current publisher verification for the native runner installer and update.
Do not offer the new manifest or ingress configuration to a native release that
does not advertise both capabilities in its admitted native distribution
evidence. Resolve the capability through the observed exact release ID so the
older native update wire shape still works. A staged
workspace selection shows the first missing prerequisite before a plan can be
approved.

Local acceptance uses the same candidate for both providers and rejects changed
manifest bytes, wrong workflow, repository, ref or commit, a self-hosted signer,
and mismatched image pins. Exercise retained signatures and existing placements.
With three local runners, point one private wildcard at the gateway, place a
private workspace on another host, verify its four HTTPS routes and local
first sign-in, then verify the same names following a reviewed move. Exercise
a failed certificate, wrong DNS target, unreachable or revoked peer, stale
route, failed rollout and restart before staging. On staging verify the approved
native upgrade and both prerequisites before trying the first private workspace.

[GitHub artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations) · [Verifier policy options](https://cli.github.com/manual/gh_attestation_verify)

## Proposed automatic private ingress failover

The Server integration keeps one workspace suffix and one reserved private
virtual IP (VIP). In **Fleet access**, the owner enters the reserved IP.
Select three compatible, approved runners on the shared LAN from current
discovery. Bind the exact member and enrollment revisions, suffix, TLS policy,
address and wildcard record to the existing interactive fleet review. Report
an incompatible release, ambiguous interface, conflicting address, or
unverified LAN reachability before enabling the VIP. VPN clients reach this
LAN through their normal routing. Operator networks reserve and route the
VIP and add the one wildcard record during setup.

Each of the reviewed runners stages the same signed workspace routes and
keeps its Caddy Compose service ready. The Server package installs and
manages Keepalived locally. Use VRRP to move the address and announce the
new link-layer destination. Gate advertisement on exclusive ownership
from a local three-member quorum and verified Caddy, certificate and
interface checks. Use a bounded lease and local fencing so a paused,
partitioned or stale owner loses VIP service before a replacement claims
it. Rendezvous, ownership and HTTPS forwarding stay on the private fleet.
The owning Platfolio installation can be hosted on the same fleet.
The recovered node rejoins as a standby after validating its local state.
[VRRP specification](https://www.rfc-editor.org/rfc/rfc9568.html) · [Keepalived health tracking](https://keepalived.org/documentation/user-guide/configuration-synopsis/)

Keep a single wildcard certificate for the ingress. The authorized issuance
runner renews it through the configured certificate policy. Stage the exact
leaf and key using authenticated, encrypted peer transfer restricted to the
current approved gateway bindings. Keep private keys on those runners and
keep provider grants in their existing installation-specific custody.
Reload each proxy and verify the certificate identity before marking it
eligible. Fence key delivery and address ownership when a member is
revoked. The browser, API and MCP expose status and public evidence.

An active gateway forwards over the existing authenticated proxy path to
the workload's placement. Gateway takeover retains the stable URL and
certificate. New requests reach healthy workloads after address
convergence. Existing connections may reconnect, and recovering services
or data from a failed workload host remains a separate operation.
Retain single-gateway ingress through upgrade until a reviewed floating IP
passes DNS, TLS and gateway checks. Preserve the existing URLs, placements,
provider grants and enrollment. Subsequent automatic elections inside the
reviewed member set require no browser approval. Review a changed VIP,
suffix or member binding. Delegated owners retain domain and readiness reads.

The [Fleet access mockups](../mockups/README.md#shared-server-fleet-draft)
show the VIP review, the first unavailable standby, and a verified takeover.
The matched sitemap exposes these states under the existing Fleet access
and Server runners routes. OpenAPI adds the reviewed VIP, member evidence
and the versioned runner observation and route fields. MCP uses the existing
read and preview tools. The runner package keeps the privileged local
service, proxy and host checks behind the Server integration boundary.

Test a three-host shared LAN locally before staging. Exercise Caddy
failure, power loss, loss of quorum, owner pause and recovery, a revoked
or replaced member, address conflict, stale routes and certificate changes.
Verify that the live VIP has only one owner through each transition and
that a healthy backend on another host serves the same hostname and
certificate while the hub is unreachable. Measure interruption from a
routed VPN client and confirm that permitted runner upgrades preserve
ownership and quorum. Test retained single-gateway deployments and mixed
versions before introducing the signed failover-capable release.
Run the gateway test with Keepalived inside the packaged engine's read-only
filesystem layout. A standby must report an explicit Keepalived backup role.
Keep a reviewed gateway's peer identity in the quorum configuration when its
proxy becomes unhealthy. Exclude it from traffic routes while it checks
readiness, and withdraw its peer trust if the binding is revoked or changes.
Keep the three reviewed voter identities and the existing lease state. Two
still-authorized members can continue serving the shared address after one
binding is revoked. Both must remain reachable to grant an address lease.
Approved bindings with prior peer observations keep reading signed route
changes while their readiness checks run.

### Converge on the approved Server release

Marketplace approval authorizes a signed release. The fleet owner's
activation selects the exact integration, native runner artifacts and proxy
image digest from the same repository release tag. It immediately records
durable update assignments for all enrolled servers. Each runner stops claiming new
deployments, reports what is draining, verifies the assignment and native
package under its local policy, and updates as soon as active writes finish
or are reconciled. Host enrollment grants this narrowly scoped update authority.
Report desired and observed versions separately. Require the expected
artifact, binding and proxy health before admitting new work. A compatible
previous revision can finish work already leased to it. Offline runners
recover the assignment when they reconnect. On failure the local updater
restores the verified previous package and reports the blocker. Preserve
the proxy project, routes, certificates and workload state during that
recovery, including when the local server hosts the issuing spoke.

A floating endpoint that has never served traffic can take a recovery release
one runner at a time if it has no active gateway or workloads and both other
members report healthy local proxies. Bind that recovery to the reviewed
ingress revision. If a gateway becomes active during the rollout, keep it in
service while the other runners finish their upgrades. Established endpoints
and fleets with active workloads require two peers with verified ingress TLS
during an update.

Each fleet has one desired release for the runner, even when several
installations submit work. Joining a fleet and changing a consumer's
Marketplace integration must check compatibility with that release. The
fleet owner drives native upgrades, while each participating installation
governs activation of its own adapter. Gate new work from mismatched
versions unless the signed release declares the required compatibility.

### Ship the feature in the integration

`@platfolio/server` owns the page descriptions, HTTP and MCP contributions,
fleet operations, telemetry, placement adapter, runner, installer, updater,
proxy recipe and release artifacts. Core exposes generic Cordis lifecycle,
contribution registration, scoped authorization, persistence, review,
and operation status. Core renders approved page descriptions using shared
components registered at build time. Package activation loads handlers and
tool definitions within the matched sitemap, OpenAPI and MCP contract.
The matched revision records these extension boundaries and the SSH
workflow removal alongside implementation.

This design replaces the separate per-installation runner processes and
named fabrics described below.

### Matched contract review

The maintainer approved [revision 1716ca50](https://github.com/fractalsynapse/platfolio/commit/1716ca50c04cb6545a492ae1498c181d54956a32) on December 18, 2026. It contains Sitemap 0.1.18, OpenAPI 0.1.41, and MCP 0.1.29. The
Server-owned browser destinations are **Server runners**, **Fleet access**,
**Review Server fleet change**, and **Fleet update**. The former discovery
inventory URL redirects after checking the team. Recorded fabric and
rollout links retain authorized historical readback. Transition metadata
never grants deployment or credential authority.

| Review location | Contract decision |
| --- | --- |
| Server package contributions | The immutable release declares approved route IDs, operation IDs and tool names plus the schema digest. Core rejects collisions and mismatches before activation. The gateway applies the reviewed policy, and in-flight work keeps the active integration revision recorded in its operation. |
| Shared fleet and delegations | The fleet owner retains membership and the desired release. A consumer installation and team receive an independently revocable binding after owner review on both sides. Consumer views disclose only usable capacity, their own workloads, and scoped rollout status. Keep approval fingerprints in the interactive browser, and installer contents in the protected download. |
| Placement and proxy | Consumers submit the exact reviewed plan through the scoped installation grant. A host claims one authoritative lease against shared resource reservations. Keep uncertain writes on the original reservation until verified. The runner reports route, TLS and proxy evidence, while the proxy runs in a separate Compose project. A deployment keeps its stable HTTPS name across reviewed moves. |
| Updater | Owner activation pins the native and proxy artifacts in one durable generation. The runner fetches its signed assignment, drains writes, applies at idle, and reports the verified revision or local rollback. A consumer's integration update checks compatibility separately. Keep host bootstrap and per-installation DNS credentials in their agreed scopes. |
| Migration and failure | Provision the shared binding alongside recorded fleet state. Preserve the existing lease and old route through adoption or migration review. After successful readback, retire the old SSH path for new work. Keep previous artifacts and state for recovery. Block release if migration requires losing data, widening a provider grant, or skipping unresolved deployment reconciliation. |
| Agent boundary | MCP allows scoped fleet and rollout reads and an immutable change preview. Fleet apply, enrollment, consent, credential downloads, and machine calls keep their separate authorization. The browser uses the existing interactive approval and operation history. |

[Sitemap](../sitemap.yaml) · [OpenAPI](../openapi.yaml) · [MCP](../mcp.yaml)

## Scoped private registry pulls

This workflow covers an app deployed by a spoke through an active fleet delegation. The repository image
is verified by digest in that spoke's private container registry. The fleet's app deployment review shows
the selected private images and the first blocker on the existing review page. The review creates no
registry access. The existing owner approval starts placement, and shared operation status shows image
pull and verified deployment evidence. Open app uses the verified HTTPS destination in a new tab.

1. The spoke reads capacity through the accepted installation link. The spoke negotiates `server-app-private-registry-v1` only with an admitted adapter
   exposing the delegated app operation, a reachable local registry broker and a fleet release advertising
   the profile in its verified native descriptor. The profile travels with capacity rather than the
   installed release object so older updaters can accept the signed replacement.
   A review stores both exact bundle digests independently and restricts placement to runners verified
   on the profile. This lets a staging fleet candidate and the spoke's approved integration work together
   when their adapters support the same profile. A change to either reviewed activation fences new work.
2. The recipe contains the immutable image references and names of services using the originating spoke's
   registry. An exposed app binds the verified fleet DNS suffix into the recipe. The runner verifies
   its local backend, and the spoke verifies the final shared HTTPS route before declaring deployment complete.
   A verified runner acknowledges the exact placement lease and contacts the spoke's existing
   input broker over HTTPS. The spoke checks the saved owner approval, the live delegation and lease, the
   runner's proof, and that the requested set matches the verified images. It resolves the registry origin
   and image descriptors from the saved scope and recipe.
3. The spoke issues a read-only credential limited to HEAD and GET on those manifest digests and their
   verified descriptor graphs in the approved repositories. It seals the credential to the runner's
   ephemeral recipient key using a separate registry payload purpose. The grant expires with the lease
   or after ten minutes, whichever comes first. Completion, revocation or loss of assignment ends access.
   The hub receives placement status and digests. Registry credentials stay within the spoke and the
   assigned runner's transient pull process, outside Compose, containers, saved Docker configuration and logs.
4. Continue only after the exact pulls verify. A retry checks the same authorization again. Rollback
   keeps the original placement and obtains a fresh grant for its reviewed predecessor pin. An older
   release can continue its existing public-image workflow under exact-bundle matching. A private pull
   waits for a compatible runner and never falls back to a general registry credential.

Acceptance covers lease expiry, delegation revocation, plaintext and token absence in hub evidence,
sibling repository and manifest denial, denial of tag resolution and writes, one retry after interruption,
and rollback to the exact prior digest. The staging rehearsal must use the locally built Starter Web image
already in the private registry, verify the live HTTPS health endpoint through the fleet, and open app
links in new tabs. MCP keeps its existing preview and authorized status tools and carries only sanitized
blockers and image digest evidence. [Sitemap](../sitemap.yaml) · [OpenAPI](../openapi.yaml) · [MCP](../mcp.yaml)

## Bootstrap with temporary DNS authorization

The hub persists no DNS provider credentials. A hub owner can authorize one
certificate operation on a reviewed target. The owner chooses an admitted
Marketplace DNS adapter, account and zone in TLS settings. The registration and
fingerprint review happen before provider consent. This keeps bootstrap
independent of the spoke the fleet will host. The runner generates its ACME
account and TLS private keys locally. Existing certificate files remain a
supported policy.

At **Set up this server**, the owner approves the runner fingerprint and starts
**Authorize DNS for this server**. The provider flow uses authorization code
with S256 PKCE and the adapter's registered authorization and callback origins.
Prefer a public PKCE client for hub custody and request access for the reviewed
operation without offline access. Before accepting the return, re-check owner
and session, issuer, team, rollout, open wave, target, install profile, binding
revision, adapter pin, account, zone and granted permissions. The web session
must prove it initiated the continuation even if the callback uses a separate
API origin. Cloudflare documents account selection during consent. Verify the
actual Cloudflare permissions and authoritative zone with a staging grant before
availability. Use a dedicated validation zone if the desired provider-side scope
cannot be enforced on the workload zone.
[Cloudflare OAuth clients](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/) · [Cloudflare consent](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/)

Keep the PKCE verifier and access token in volatile custody at the hub's DNS
broker. Limit each attempt to 15 minutes or the provider expiry, whichever is
earlier. Only the pinned adapter can use the grant through the broker. Expose
the attempt's state and expiry to owners. A certificate order may need two TXT
values at one reviewed owner for the base name and its wildcard. Record the
provider evidence and delete only the exact values this attempt wrote. On
cancel, revoke the temporary token where supported, discard it and retain only
the sanitized audit. An interrupted attempt or expiry can leave recorded TXT
cleanup pending. Allow fresh cleanup-only OAuth for those recorded values. Loss
of process memory requires fresh consent. It never resets an approved runner
or invalidates the installed certificate. The runner continues its outbound
channel and never receives DNS credentials.

A spoke owner connects Cloudflare from the spoke's Connections page. The
spoke's Cloudflare adapter can request a refresh grant for ongoing work and
save it in that spoke's Vault. Refresh and rotation occur within that spoke.
The spoke reauthorizes through its own owner if the grant is revoked or
expires. Its Vault does not grant access to the hub's runner bindings. For this
revision a hub-issued runner renews with fresh temporary consent or an existing
certificate policy. Unattended renewal of a hub-issued certificate using a
spoke grant would require a separately approved delegation across the two
installations. Receipt of a temporary token on the hub never enrolls a spoke
or transfers a grant to it.

This design extends the [reviewed private
Server runner journey](30-integration-journeys.md#contract-review-scope). Review
the [sitemap](../sitemap.yaml), [OpenAPI](../openapi.yaml) and [MCP](../mcp.yaml)
at the same revision.

## Connect DNS and choose a certificate policy

A hub team uses **Connections → Server runners** to host private workspaces.
A spoke team uses its own Connections to add runners for local app environments.
Each installation owns its runner inventory, enrollment, placement, DNS grants
and operations. A server serving both authorities needs separately installed
runner instances with distinct identities and state.

1. In **Connections → Server runners → TLS settings**, choose an existing DNS
   connection or a reviewed temporary OAuth policy on the hub. Only choices backed by a currently
   admitted and enabled Marketplace adapter that provides the DNS-01 challenge
   capability are selectable. Pick an authoritative zone or verified delegation
   for the requested names. Review the provider grant and ACME agreement before
   applying. A runner can override the team default. Changes to defaults affect
   future reviews. Existing hosts adopt a change through an approved rollout
   against their current binding.
2. The reviewed profile pins the connection revision, adapter release, permitted
   challenge owner, and certificate names. After enrollment is approved, the
   runner generates and keeps its ACME account and certificate private keys
   locally. It orders a certificate and asks the **issuing installation** to
   publish the DNS-01 TXT value. The issuer resolves the selected adapter through
   Cordis and uses its temporary OAuth authorization on the hub or its own Vault connection on a spoke. It scopes the call to the approved runner,
   zone or delegation, exact challenge owner and TXT value. Signed runner
   requests can publish and read back the value and clean up only their own
   challenge. They carry no provider credential.
3. The certificate authority checks public DNS. Private application records stay
   under the operator's VPN DNS. For `cp1`, public DNS serves the proof under
   `_acme-challenge.staging.cp1.treeseed.dev`. The VPN resolver can still point
   the private workspace names at `10.10.10.101`. Once issued, the runner checks
   the names, expiry and private listener readback before making the host ready.
   [DNS-01 validation and delegation](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge)
4. The runner schedules renewal using the applied connection and its local keys.
   Renewal requires the issuing installation, the applicable DNS authorization
   and the provider API. Raise an owner action when a hub target needs fresh
   consent. A Marketplace catalog outage can be tolerated with retained
   admitted adapter bytes. Preserve the last working certificate if renewal or
   HTTPS readback fails and surface the expiring certificate and first blocker.

The **Existing certificate** policy uses administrator-provided certificate and
key files already on the host. The owner selects the host-local slots in the
review and the installer resolves them automatically. An external PKI or ACME
client can renew those files. Display the desired policy, its source, the
applied policy, and observed certificate status together.

## Discovery-first setup

From **Server fabrics**, download one installer per server. Select a named fabric
only when the team wants a group separate from its default fleet. The download
contains the issuer, team, optional named group, one-use enrollment credential
and signed package matrix. It has no input fields for server details or network
topology. The launcher detects the native package manager and CPU architecture,
selects the verified DEB or RPM package and takes zero arguments.

Run the download from the server’s own sudo session. The runner discovers its
hostname, usable private addresses and local listener. It generates a key
locally and calls home over outbound HTTPS. The original host facts and package
selection are bound to the key proof. Compare the fingerprint from the server
with the pending record in **Server fabrics**. Approve the reported facts and
the certificate suffix derived from the team’s DNS policy. An ambiguous listener
requires a correction on the server. The staged hub and spoke neither SSH into
the server nor use VPN or LAN information to establish authority.

After approval, the runner verifies the signed applied profile and proves TLS
and local readiness before taking work. For DNS-01, a short hostname uses the
selected DNS zone as its suffix. A fully qualified hostname in that zone keeps
its full name. Existing certificates use the fully qualified local hostname. Use the approved DNS authorization
for the ensuing certificate step. Existing target-specific installers and
approved runner bindings can finish under their signed profiles. Discovery
requires a new signed Server native release that includes the launcher protocol.

Previously reviewed rollout records and approved runner bindings remain available
for inventory, TLS, and workload management. The matched removal revision
`95a179c35a93e6a9fa6cdd1a4da33ab61543cce9` retires the public installer and
manual fabric creation and editing. Use the signed discovery download for new
servers. See the [current discovery mockups](../history.md#hub-server-runners-draft).

## Package and trust boundaries

`integrations/server` owns the native runner, launcher, installer, service units,
release descriptor, Server-specific Cordis assembly and placement adapter.
The approved Marketplace release binds the npm bundle to the exact native
launcher and package digests, architecture, signature and runner protocol.
Surface evidence on the existing release and review views. The shared SDK
owns the typed lifecycle and Cordis seams. The platform provides common review,
scoped adapter invocation, Vault access and operation journals. Keep provider
package imports and provider-specific flags out of the managed Server package.

Hub installations use admitted official releases. A spoke operator can qualify
a compatible enterprise fork and explicitly pin the trusted native publisher.
Native permission is a separate operator decision from npm sandbox activation.
Community DNS code stays within its existing broker and sandbox permissions.
Offer native package build and protocol conformance checks from the Server
integration directory. [Cordis seams](10-cordis-kernel-and-extension-seams.md)

## Remove a Server Fleet app environment

Use the existing Lifecycle removal review. The spoke owner confirms the exact
running environment, placement, workloads, local disks, and HTTPS route. The
review preserves the acquired receipt and its images and protects active
dependants. The approving spoke submits a signed removal for the verified
predecessor to the Fleet owner. The Fleet grants a lease only on the runner
and binding that hold the placement, with a signed reference to the exact
deployment being removed. The runner reports removal support in a signed observation
after the issuing Hub advertises protocol support. The delegated removal
capacity view includes only current runners that reported that support.

The runner checks the retained recipe and resource ownership before any writes.
It withdraws the placement's local route and removes only the reviewed project
containers, networks, and local volumes. It reads back absence before confirming
completion. A signed read-back releases the existing Fleet reservation and
withdraws the shared gateway route. An interrupted or repeated removal uses the
same placement and cannot recreate the workload or target another runner.
Retain the operation and acquired release records in the spoke.

## Observe the fabric and place a new deployment

The runner periodically reports signed observations covering CPU capacity and
utilization over a measurement interval, installed and used memory, placement
disk capacity, used and allocatable bytes, GPU models and device counts, GPU
memory and current GPU usage when readable. Keep unknown observations explicit.
Record the observation time and mark old or missing samples unavailable for
automatic placement. Use a 30-second reporting interval and a 90-second
freshness limit initially. An offer claim includes a new local capacity sample.
Readiness, existing allocations, active reservations,
credential and registry reachability, TLS, compatibility and operator holds
remain separate from instantaneous load. Review of a GPU workload requires a
compatible allocatable GPU and driver. Idle metrics alone do not imply capacity.

The hub can place a **new private workspace** and a spoke can place a **new app
environment** on a fabric. The owner can pin a runner directly where supported,
or choose **Automatic**. The initial automatic policy uses the first eligible
claim with these controls:

1. Preview and approve the workload, exact artifact and service plan, resource
   needs, fabric revision and eligible runner bindings. Show candidate hosts,
   fresh capacity, the reason any host was excluded, and the automatic policy.
   Resolve resource reservations from the approved service configuration. If a
   workload's required resources are incomplete, collect an explicit reservation
   before preview. Preview causes no reservations or writes.
2. After apply, the issuer makes one offer for that placement round available
   to the approved runners over their outbound channel. The offer contains the
   service and resource summary and plan digest. The winning runner gets the
   exact approved executable plan through its lease. Each runner compares the
   offer with its own freshly observed and already reserved capacity.
3. The first eligible claim wins an **atomic placement and capacity reservation**
   at the issuer. Recheck binding revision, readiness, available reservations,
   workload compatibility and that the runner is still in the approved
   candidate set. The issuer returns a fenced execution lease. The runner must
   obtain a recorded start acknowledgment before writing. Other runners get no
   execution authority. Two concurrent workloads cannot overbook the same
   reservation. This admits only hosts with sufficient headroom. Among eligible
   hosts it favors response time. Packing and fairness policies can be reviewed
   separately after observing real fleet behavior.
4. A failed or expired lease can open a new round on another approved runner
   once the journal proves the first runner never started, or that its writes
   were reconciled and cleaned up. If it may have started and is unreachable,
   hold the operation for reconciliation. Preserve uncertain placements and
   local volumes. A successful deployment binds the workload to that runner.
   Updates, rollback and recovery stay on the recorded placement. Moving a
   running workload or its data needs its own approved migration.

In staging, `cp1`, `cp2` and `cp3` form one private VPN fabric. The owner
reported 10 Xeon cores, 64 GB of RAM and 512 GB SSD per host. Keep those figures
as operator expectations and populate inventory from observed measurements.
Use `cp1` as canary for runner enrollment and upgrades. Open `cp2` and `cp3`
only after `cp1` is ready. Record independent identities and certificate
suffixes for each host. Show the first blocker and preserve finished hosts when
retrying a wave.

For acceptance, use the existing D49 targets. Exercise delayed owner approval
after the download would have expired, per-host reset, both TLS modes, provider
disable during renewal, and a second DNS adapter or delegated validation
zone. Exercise signed telemetry, stale samples, GPU exclusions, racing
claims, concurrent reservations, failed and uncertain starts, and verified
placement recovery. Verify desktop and compact review, blocker and success
states against the matched contract. The single-host mockups remain the visual
reference for this draft.

## Fleet certificates and the runner CLI proposal

### Certificate inventory and renewal

Open **Runner certificates** from **Connections → Server runners**. Show the
DNS name, runner, exact expiration timestamp, last verified observation and
renewal state for each binding. The default **Expiring in 30 days** view freezes
its cutoff at the installation's current UTC time plus 30 days. Show expired
certificates in a separate recovery group. **All certificates** includes
operator-managed files and bindings without recent evidence. Show the date of
the last observation on stale evidence. A recently renewed row remains visible
in the batch results even if its new expiration puts it outside the window.

A spoke attempts renewal before expiry for each Marketplace DNS-01 binding
covered by its current Vault connection. Preserve the runner's existing window
of the lesser of 30 days and one third of the leaf lifetime to avoid repeatedly
renewing short-lived certificates. Hold the prior certificate until the
separate ingress service loads and serves the replacement. Retry transient
errors, show the first actionable blocker, and continue serving the prior
certificate while it remains usable. Never involve the hub in access to the
spoke's Vault or send provider secrets to the runner.

On a spoke, **Renew due certificates** reviews the entire eligible snapshot
across pages. The owner authorizes the batch once through the existing plan
approval and apply flow. This uses the already approved DNS connection on
each binding. Show all affected rows if a shared connection needs attention
and surface one connection action for it. Keep expired, external certificate
files, stale observations, foreign bindings and unsupported runner releases
outside that batch. Give expired certificates an explicit recovery state.

Persist one in-flight renewal per binding and prior leaf digest whether it
originates from scheduled renewal or a bulk request. Dispatch exact assignments
through the existing signed profile and heartbeat channel, which stays
available when ingress is degraded. Fence the binding revision and DNS
connection revision. Preserve successful results when another target fails.
Recheck the snapshot and approvals when the scope edits, cancel stale work
before provider writes, and deduplicate a concurrently renewed certificate.
Verify the live proxy serves the expected DNS identity and later expiration
before marking a result complete. On the hub, show the verified expirations and
route action to temporary per-target DNS consent. Hub consent continues to
expire and be consumed after issuance and DNS cleanup.

### `platfolio` command gateway and local runner tools

The existing root command is repository tooling for locked plugin profiles.
Introduce `apps/cli` as the customer command gateway. Keep the repository
`plugin` subcommands available. The gateway handles argument parsing, help,
output, and Cordis-backed registration. The kernel keeps the only Cordis
import and resolves framework-independent command declarations from the exact
approved contribution. `@platfolio/server` owns the top-level `runner`
namespace and implements its command handlers. Ship the full `platfolio`
binary with the signed native Server package alongside the runner and its
managed proxy assets. Routine runner commands require no Node.js, pnpm or
source checkout. Compile and verify bundled command contributions during the
signed build. A native update switches the CLI and runner to the same pin
with rollback and keeps the proxy serving independently. Only a verified, bundled contribution can register a native command.
Keep exact previously admitted Server releases usable with their original
contribution IDs and immutable digest. New IDs and renewal fields require
a compatible active release and native runner. Preserve old binding wire
shapes until the runner updates, and leave the prior signed package available
for rollback.

| Command below `platfolio runner` | Behavior |
| --- | --- |
| `status` | Show local runner and proxy health, installed and desired signed releases, last heartbeat per installation, TLS dates and first blocker. |
| `doctor` | Check services, local relay access, time, disk, capacity, proxy and current HTTPS evidence. Identify whether the failure is local, in outbound connectivity, in update or enrollment policy, or in DNS renewal. |
| `logs` | Read redacted structured events by service, installation and time. Offer bounded `--since` and `--lines`, with an explicit `--follow`. Return JSON Lines when following in JSON mode. |
| `jobs list`, `jobs show <job-id>` | Show local assignments, progress, approved scope, operation IDs and last observed result. |
| `certificates list` | Show public leaf identities, expiration, observation time, HTTPS verification and renewal status as seen on this runner. |
| `connections list`, `connections show <installation>` | Show the owning installation and separately verified delegated installations, endpoints, pending decisions and last accepted observation. |
| `connections connect <origin>` | Verify the endpoint and show the local runner identity and the authenticated Fleet access review destination. Reuse the existing two-owner fleet access approval and verified endpoint flow. Keep the fleet owner and running work intact. |
| `connections disconnect <installation>` | Show the existing revocation or detach review for the addressed linked installation. Show affected work and retain required audit evidence. No implicit owner transfer or running-work deletion. |
| `updates status`, `updates check`, `updates retry` | Report the installed pin, approved target and drain or recovery state. Check the existing signed assignment. Retry only that assignment, with local admin authority and the existing drain, signature and readiness gates. |

The runner retains the latest workspace deployment or reconciliation result for
each local placement. Operators can use the operation ID from the hub in
`platfolio runner jobs show <job-id> --json`. Report the phase and a bounded
error code when Compose, the installer, or service verification fails. Include
the blocking operation in `doctor` and its latest failure event in `logs`.
Keep provider output and workspace credentials in the private execution context.

Use a restricted local read channel for diagnostics. Local mutation requires
administrator authority and follows the corresponding installation approval.
For commands that act on an installation, require explicit `--installation`
when multiple could apply. Only machine channels verify locally held runner
identity. Agent-facing results omit enrollment credentials, private keys,
provider tokens, Vault contents, raw signed envelopes and other installations'
work. Reuse opaque request, operation and job IDs when available.

All commands support `--json` with a versioned response containing
`schemaVersion`, `code`, `observedAt` and the scoped result. Include a structured
first blocker and remediation with a review URL when applicable. Distinguish
fresh evidence, cached evidence and unknown state without waiting for a remote
sign-in. Use exit codes 0 for a successful result, 1 for an actionable blocker,
2 for invalid arguments, 3 for missing authority and 4 when required evidence
is stale or unreachable. JSON mode does not prompt. When a human decision is
required, return its review details instead of requesting credentials.

Start on the runner host with:

```sh
platfolio runner status --json
platfolio runner doctor --json
platfolio runner logs --service proxy --since 15m --lines 100 --json
platfolio runner connections list --json
platfolio runner updates status --json
```

A diagnostic can return `dns_connection_requires_reauthorization` with the
affected certificate identity, the time it was last verified, and the
installation's authenticated review URL. An offline installation returns
its last contact time and marks any remote evidence as cached.

### Acceptance

Verify the due cutoff at entry and across pages, displayed expiry from the
live leaf, automatic spoke renewal with a saved grant, one batch approval,
expired and unverified groups, partial success and concurrent automatic and
manual renewal. Verify offline recovery, stale revisions, revoked DNS scope
and an older runner in the batch. Exercise two installations sharing a host and
prove that the spoke's browser, HTTP and MCP cannot reach the hub's
certificate, DNS grant or unrelated binding. Verify staged DNS records are
removed and the old leaf remains usable if issuance or proxy verification
fails.

Install and update signed deb and rpm artifacts on clean supported Linux
hosts. Exercise the full CLI through paths available to an ordinary operator
and a local administrator. Prove that an agent can diagnose an offline
installation, a proxy and leaf mismatch, a pending access approval, and a
drained or rolled-back update from structured output. Exercise linked hub and
spoke authority, expired enrollment, revoked access and secret redaction.
Verify the proxy continues serving while the runner and CLI update. Use
local acceptance before staged acceptance on the existing approved hosts.
