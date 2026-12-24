# @platfolio/server changes

## Unreleased
- Pull reviewed private spoke images with a short-lived runner lease and preserve the exact image pins for rollback.

- Use the reviewed digest when converting Compose image references to Server fleet recipes, and reject conflicting pins.

### 0.13.17

- Adds private browser owner setup and reviewed fleet DNS readback for Server workspaces.
- Downloads assigned updates with the enrolled runner's identity and keeps verified private routes during an upgrade.

- Preserve the reviewed gateway quorum and remove the revoked runner from peer trust so two authorized runners can keep serving the floating address.

## 0.13.16

- Keep verified workspace and app routes during runner readiness checks after an upgrade. Withdraw routes when the placement is released or its runner binding is revoked.

## 0.13.15

- Use quiet image pulls to keep progress output from interrupting cold workspace deployments.
- Show workspace deployment phases and sanitized failures in the runner CLI by operation or placement ID.

## 0.13.13

- Preserve the reviewed gateway quorum while a member's proxy is checking readiness. Withdraw its workload routes until it recovers.

## 0.13.12

- Start Keepalived inside the runner's restricted filesystem and report standby readiness only after it confirms the backup role.
- Retain up to sixteen additional version-specific native publisher scopes.

## 0.13.11

- Let a fleet recover an unserved floating endpoint through a serial runner upgrade while both peers report healthy local proxies.
- Keep the first active gateway in service while the rest of that recovery rollout upgrades.

## 0.13.10

- Build the runner and CLI with Bun 1.5.0 so gateway peers can refresh TLS and receive the fleet wildcard certificate. Retain the x86-64 baseline target for older Xeons.
- Ship one copy of the runtime for both commands to keep native packages within the existing download limit.
- Allow the enrollment service to read the private LAN prefix used to review floating gateway addresses.

## 0.13.9

- Move one private floating IP between three reviewed gateways with Keepalived and a local quorum.
- Stage the fleet wildcard certificate on standby gateways through authenticated private peer links.
- Start the local updater timer after verified native publisher migration.
- Read the installed runner version when migrating an updater with no previous update journal.

## 0.13.8

- Recover a lost native publisher through a one-time local migration that retains enrollment, TLS, and verified rollback.

- Verify GitHub Actions workspace attestations offline before installing the exact reviewed images.
- Route fleet workspace services through one private wildcard DNS record and a reviewed gateway.

## 0.13.7

- Build the x86-64 runner and CLI for SSE4.2 hosts, including older Xeons without AVX2.

## 0.13.6

- Reuse one fleet installer for seven days, with a distinct key and owner approval for each host.
- Replace an enrollment grant without affecting existing hosts or pending reviews.
- Show verified runner certificate expirations, DNS blockers, and a spoke-wide renewal review backed by an installation-local grant.
- Ship the version-matched `platfolio` CLI and a read-only runner diagnostics channel in the signed native package.

## 0.13.5

- Share one fleet between the hub and its linked spokes. Fence workspace and app deploys, updates, and rollbacks on the same placement.
- Resolve approved app inputs in the owning spoke’s Vault and seal them directly to the leased runner.
- Ship runner-based app hosting and remove the SSH Compose agent from the package.

- Discover the native DEB or RPM package family, CPU and private listeners from a signed zero-argument installer.
- Support Ubuntu and other compatible DEB and RPM distributions without filtering on distribution names or versions.
- Register over outbound HTTPS and apply the team-approved profile after fingerprint review.

## 0.13.2

- Bundle the native runner source and Debian and RHEL packaging with the Server integration.
- Add signed configured enrollment, installer rendering, and host certificate and capacity reporting.
- Let managed hub runners execute reviewed workspace placements through the local engine. Preserve the original placement for updates and rollback.

- Add the initial Server adapter factory.
- Connect app deployment, readback, redeploy, and image rollback to a scoped Vault and SSH grant.
- Support password authentication for a dedicated SSH account while preserving pinned host verification.
