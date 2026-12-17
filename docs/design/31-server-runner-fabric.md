# Server runner setup, DNS and fabric rollout

Draft for exact maintainer review. This proposal extends the [approved private
Server runner journey](30-integration-journeys.md#contract-review-scope). The
matched review covers the [sitemap](../sitemap.yaml), [OpenAPI](../openapi.yaml)
and [MCP](../mcp.yaml). The current installer stays available while these
contracts are under review.

## Configure the runner where it will be managed

The hub team owner starts in **Connections → Server runners** to add a host for
private workspace launch. A spoke team owner can use the same flow on an
already running spoke to set up a locally owned runner for its apps. Each
installation issues setup material for its own team, keeps its own inventory,
and verifies its own runner proofs. Hub approval covers hub-owned workspace
placements. Spoke approval covers local runner setup and app authority. A
server may serve two authorities only through separate operator-installed
instances with distinct identities, state, listener addresses and grants.
The hub remains the entry point for launching the first private workspace.
Use the existing spoke app hosting reviews when integrating a local placement.
This revision covers spoke-local setup and readiness. The spoke app job mapping
will have its own matched review if it needs new transport or placement operations.

1. Choose or create an operator-defined **Server fabric**, then add one or more
   target hosts. Enter the hostname, platform, private listener address and
   workspace DNS suffix for each. Show the effective TLS preference, source of
   that preference, Marketplace release pins and owner setup requirements.
2. Review the exact targets, package and artifact digests, certificate
   settings and rollout waves. Show the subscriber agreement that applies to
   each automatic certificate choice. An interactive team owner approves and applies
   the saved plan. Show **Download host setup** and **Reveal setup ticket** for
   an eligible target. A single host is a one-target rollout.
3. Download the host setup bundle and run its generated local command. The
   bundle contains one signed profile and the verified launcher for the
   already released installer. The profile presets the issuer, team, target, private IP, DNS
   suffix, compatibility, TLS choice, credential slot names and exact package
   pin. The operator enters the one-use ticket at a hidden prompt or supplies
   it from a protected file or standard input using fleet automation.
4. The installer verifies the package publisher, profile signer, architecture,
   private address and recovery of any existing local state. It generates the
   runner identity on the host and proves possession over outbound HTTPS. The
   owner matches the terminal fingerprint and approves the exact registration.
   A fleet may supply a pre-established runner public-key fingerprint for the
   target in its interactive rollout review. Only a proven match can use that
   preapproval. A hostname alone cannot attest a host.
5. The runner checks storage, Compose, registry, DNS and TLS and reports typed
   results. The UI distinguishes installed, pending approval, approved and
   checking, and ready. The certificate and listener checks must pass before
   placement eligibility. Installation, certificate issuance and approval
   have separate receipts. [Current setup and inventory mockups](../design-index.md#hub-server-runners-draft)

### Preconfigured installer and credential custody

One verified native package per supported OS and architecture is enough. A
small authenticated per-target download supplies a signed configuration
profile and a generated command. A rebuilt platform image or per-host native
package would carry the same executable and introduce an additional release
identity. The signed profile binds the actual reviewed settings while keeping
the native package reproducible. The browser download is an owner-only read.
The file can contain private hostnames and addresses and belongs in the
operator's distribution channel. It carries no setup ticket, DNS credentials,
TLS key or ACME account key.

The stable launcher can be delivered with a host setup bundle or preinstalled
by a fleet manager from the same verified release. Its initial trust is the
operator-selected issuer and authorized package publisher. Validate both
before privileged actions. Verify the profile's issuer, audience, expiry,
target, digest and required bindings against the ticket transcript. An
expired, revoked or stale profile stops setup before writes. The issuer's
enrollment verifier accepts one per-target redemption for the exact signed
profile. Tickets are short-lived and separately disclosed. Retrying issuance
replaces only that target's unused ticket. The typed receipt identifies the
registration and fingerprints without disclosing the ticket again. Existing
hub setup-code enrollment and the certificate file and Cloudflare flags keep
their existing behavior.

Unattended setup can stage the signed profile through Ansible, a host image
provisioner, or an enterprise systems manager. The operator's secret delivery
mechanism supplies the per-host ticket and any local credential slot.
An owner can reveal tickets for the current wave together after one step-up.
Export the non-secret setup profiles separately. Feed each protected ticket
to its target only, with no ticket echoed in provisioning output.
`LoadCredential=` is one way to expose a protected file to a systemd unit.
Ansible can run a play in batches with `serial`. Neither tool needs a Platfolio
SSH key or an installer script containing reusable credentials. [systemd credentials](https://www.freedesktop.org/software/systemd/man/253/systemd.exec.html#Credentials) · [Ansible serial batches](https://docs.ansible.com/projects/ansible/latest/playbooks_strategies.html#setting-the-batch-size-with-serial)

## Choose and change TLS

Set the team default under **Server runners → TLS settings**. A runner or
pending rollout target can inherit it or use an explicit override. Treat
existing runners as operator-managed unless and until their owner approves
adoption. Display the desired choice with its origin and the last applied
choice with the installed certificate status. Editing a preference affects
new reviews. Running hosts adopt a change only through an approved rollout
against their current binding. Current issuance and renewal use the applied
pin. Removal of a provider grant stops its next DNS change and surfaces the
blocking choice while the current certificate remains available.

| Choice | Review | Host action |
| --- | --- | --- |
| Existing certificate | Select this mode and confirm the wildcard suffix | Resolve the operator's local certificate and key paths. Validate identity and expiry. An external PKI or ACME client can manage renewal. |
| Automatic DNS-01 | Select an eligible approved Marketplace DNS release, its authoritative zone and a host-local credential slot | Use the pinned adapter to create the exact ACME challenge TXT, verify authoritative propagation, and remove only the matching challenge value. The runner orders, validates and installs the certificate, and schedules renewal. |

The CLI's configured mode is provider-neutral. A DNS-01 profile names the
exact Marketplace release and verified authoritative zone. The installation
shows only admitted providers that declare the runner certificate challenge
capability and match the selected authority. Cloudflare's existing flags
continue through their compatibility path. Its current app DNS adapter
handles Railway routing and ownership, so Marketplace DNS-01 needs a
separate declared operation on the same provider package. The provider
receives a local reference and exact TXT intent. A scoped broker resolves
credentials and checks zone, challenge owner, value ownership, record type
and cleanup before calls. Preserve other TXT values at the same name and
retain the existing certificate if issuance, renewal or the HTTPS readback
fails. The four private workspace address records can stay in UniFi while
Cloudflare or another supported provider handles the public challenge. A
team may delegate `_acme-challenge` to a supported validation zone.
[DNS-01 delegation](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge)

Keep the runner identity, ACME account, provider credential and certificate
private key on the host. The issuer and MCP can see exact package and policy
pins, health, certificate fingerprint and expiry. The issuer cannot read the
credential through the setup download or health channel. Renewal can proceed
with a locally retained verified adapter and the applied grant while the
Marketplace is unavailable. A received revocation fences subsequent provider
writes. The installer performs outbound enrollment before managed certificate
setup so the spoke and its Vault can be absent. An approved runner may
perform configuration and certificate checks before it becomes eligible for
hosting.

## Package and extension boundaries

`integrations/server` owns the native runner, installer, service units, release
descriptor, and Server-specific transport and placement adapters. Publish the
independently deployable native artifacts as immutable attachments of the
reviewed Server integration release, using the repository release identity.
The Marketplace admission binds the npm bundle to the installer script, native
package digests, architecture, signature, runner protocol range and capability
requirements. Surface the verified descriptor and artifact digests in the
existing Marketplace release, submission and review views. Approval binds the
exact native descriptor digest along with the npm bundle digest. The product ships shared inventory and review screens, the
framework-independent wire contract and the kernel lifecycle. The Server
integration owns the product-specific runner assembly through that SDK. The
application delegates artifact resolution to the admitted release. The old
installer URL can forward to the compatible approved Server artifact during
migration. It carries no setup secret.

The runner composes its execution services through the kernel's Cordis
lifecycle. DNS provider adapters are separate reviewed bindings. The DNS
process receives a scoped broker, and the local execution engine owns Docker,
TLS installation and the private listener. Preserve out-of-process isolation
and brokered access for community or tenant code. The public hub admits
approved `@platfolio` packages. A spoke operator can adopt a compatible
enterprise fork after local review and an explicit native installer publisher
pin. Running a host-privileged native package is an independent operator
trust decision. Admission as a sandboxed npm integration confers no native
installation authority. Publish a maintained build and protocol conformance
check so an enterprise can build, sign and qualify its fork from the Server
integration directory. [Cordis and extension seams](10-cordis-kernel-and-extension-seams.md)

## Fabric rollout and test acceptance

A fabric groups hosts on an operator-defined reachable network with a single
owning installation and team. The VPN is the transport for the first fabric.
The owner records the private address ranges and friendly names. Show
individual observed CPU, memory and available storage, compatible architecture,
heartbeat freshness, active placements and TLS readiness. Keep declared
capacity distinct from what the host measured. A workspace placement binds to
one eligible host and its local volumes. The rollout or placement review
preserves that location, with explicit operator approval for any future
migration workflow.

For staging, the owner reported `cp1`, `cp2` and `cp3` at 10 Xeon cores, 64 GB of
RAM and 512 GB of SSD storage each. Treat these as a single VPN fabric with
three independent enrollment targets. Use `cp1` as the canary. Its observed
VPN address is `10.10.10.101` and its existing test DNS suffix is
`staging.cp1.treeseed.dev`. Record `cp2` and `cp3` addresses, suffixes, OS and
observed capacity when their operators enroll them. Give each host its own
ticket, key and certificate suffix for the rehearsal. Wait for verified
readiness on `cp1` before releasing the `cp2` and `cp3` wave. Display failed
or stalled targets and let the owner reissue only the affected unused setup
material. Rolling updates use a new reviewed artifact pin and verify the
canary before moving to the next batch. The local installer preserves jobs,
placements and volumes during an eligible upgrade. A failed health check
pauses the wave and keeps the previous working package available for recovery.

- Prove the `cp1` DNS-01 challenge with the approved Cloudflare package and the
  existing four private VPN records. Use a second reviewed non-Cloudflare
  DNS implementation in conformance and exercise the alternate provider or a
  delegated validation zone before claiming general Marketplace DNS support.
- Exercise an inherited default and a target with an existing-certificate
  override in the same rollout. Change the default, confirm currently
  applied settings remain visible, and use a new review to adopt the change.
  Verify expired and replayed tickets, stale plans, wrong package/zone,
  provider disable, revoked enrollment and a failed renewal.
- Review hub and spoke owner permissions and cross-team rejection through
  browser, HTTP and applicable MCP reads and previews. Verify no ticket,
  credential, issuer signature payload or machine proof appears in MCP.
- Approve a `cp1` canary and verify its signed profile, host proof, TLS and
  readiness before the next wave. Block the next wave with a failed canary.
  Use an approved D49 Platfolio workspace or app for live placement and keep
  the original volume placement through runner upgrade and recovery.
- Verify standalone Server package installation on Debian and RHEL and a
  spoke-local enterprise fork pin. The hub must reject that fork under its
  official-package policy. Keep the legacy hub installer and both TLS flags
  usable through migration.

## Matched review surfaces

| Surface | Proposed additions |
| --- | --- |
| Browser | One **Server runners** inventory per team, with TLS defaults, runner overrides, fabrics, a rollout review and per-target setup. Keep the same shell and review components as the existing runner workflow. Show the first missing grant or failed host check and the verified result before a host becomes selectable. |
| HTTP | Team and runner TLS policy, fabric reads and changes, immutable rollout preview and journal, host setup download and ticket delivery, and an issuer-scoped machine enrollment and heartbeat channel. Use the existing plan approval and apply operations with interactive owner checks. |
| MCP | Scoped reads for TLS settings, fabric and rollout status, and rollout previews. Human approval, profile delivery, setup tickets, decisions, machine setup and signed proofs remain on their respective browser and machine interfaces. |
