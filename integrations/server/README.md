# @platfolio/server

Server fleet hosting for private Platfolio workspaces and spoke app environments.
The release build uses the stable Platfolio repository tag as its npm version.

Enable the reviewed Server release on the fleet owner’s installation. Open
**Connections → Server runners**, select **Add server**, and download the
configured installer. Run the zero-argument command from a local sudo session
on the server. The installer selects the signed DEB or RPM for the host’s
package manager and CPU. Compare the locally displayed fingerprint with the
pending runner before approving it.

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
