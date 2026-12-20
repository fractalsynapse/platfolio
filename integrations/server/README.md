# @platfolio/server

Server fleet hosting for private Platfolio workspaces and spoke app environments.
The release build uses the stable Platfolio repository tag as its npm version.

Enable the reviewed Server release on the fleet owner’s installation. Open
**Connections → Server runners** and download the configured fleet installer.
Run the same file from a local sudo session on each server joining the fleet
during the seven-day enrollment window. The installer selects the signed DEB
or RPM for the host’s package manager and CPU. Compare each locally displayed
fingerprint with its pending runner before approving it. Pending approvals stay
open after the installer expires. Replacing the installer stops old copies
from registering new hosts.

Use a systemd host on x86_64 or arm64 with Docker Engine and Docker Compose.
The launcher installs its dependencies through the host’s package manager.
The runner checks for work over outbound HTTPS and runs its ingress proxy as a
separate Compose service. The fleet owner controls runner enrollment and the
desired release.

A hub can launch a private workspace on the fleet and share placement with a
linked spoke through **Fleet access**. Both installations approve the delegation.
On the spoke, select **Server fleet** in the app environment’s hosting settings
and review the deployment. The first eligible runner to claim the reviewed
resources deploys the digest-pinned images. Updates and rollbacks keep the
existing placement and named volumes. An app’s approved Vault inputs are
sealed by its own spoke directly to the runner holding the current lease.

In **Fleet access**, review an unused private floating IP for three approved
runners on the same LAN. Point the workspace wildcard at that IP and authorize
the gateway certificate. Once the standbys are ready, Keepalived and the local
fleet quorum move the address after a gateway failure. Existing workspace
names keep resolving to the same address.

On a spoke, open **Server runners → Certificates** to see verified expirations
and authorize a batch of due renewals. Marketplace DNS can renew automatically
using the spoke’s saved grant. The hub uses temporary DNS consent.

The signed runner package also installs `platfolio`. Use
`platfolio runner doctor --json` for host, proxy, and certificate diagnostics,
`platfolio runner jobs list --json` for local workload records, and
`platfolio runner updates status --json` for the signed release state.
