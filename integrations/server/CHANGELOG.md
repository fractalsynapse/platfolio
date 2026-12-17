# @platfolio/server changes

## Unreleased

## 0.13.2

- Bundle the native runner source and Debian and RHEL packaging with the Server integration.
- Add signed configured enrollment, installer rendering, and host certificate and capacity reporting.
- Let managed hub runners execute reviewed workspace placements through the local engine. Preserve the original placement for updates and rollback.

- Add the initial Server adapter factory.
- Connect app deployment, readback, redeploy, and image rollback to a scoped Vault and SSH grant.
- Support password authentication for a dedicated SSH account while preserving pinned host verification.
