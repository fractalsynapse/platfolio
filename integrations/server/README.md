# @platfolio/server

Deploy private workspaces from the hub and deploy apps from a spoke to
operator-owned Compose hosts.

The release build bundles this workspace and sets its npm version from the
stable Platfolio repository tag.

## Launch a private workspace from the hub

Enable an approved release for the hub team. In **Connections → Server
runners**, issue a setup code and install the signed systemd runner on the
destination host. Approve the fingerprint shown by the runner. A fresh
verified heartbeat makes the server selectable under **Launch private
workspace → Server**. The runner connects outbound using its host-local
registration key. [Installer setup](https://github.com/fractalsynapse/platfolio/blob/main/docs/MAINTAINING.md#private-server-runner)

## Deploy an app environment from a spoke

Install the matching package on the Linux host to provide
`platfolio-compose-agent`. Restrict the dedicated SSH identity to
that command, with no forwarding or interactive session. The user needs access
to Docker Compose and to its provisioned project directories. The spoke
verifies the host key fingerprint against the operator's grant before use.
Use a dedicated key when possible. Password authentication is available for a
dedicated account whose SSH configuration forces the same agent command.

## Authorize an app environment

In the spoke's OpenBao KV v2 mount, use these entries.

| Path | Fields |
| --- | --- |
| `customer-launch/integrations/server/connection` | `teamId`, `label`, `targetId`, `connection` with `host`, `port`, `user`, `hostKeyFingerprint`, and `credentialRef`, and exactly one of `privateKey` or `password` |
| `customer-launch/integrations/server/placements/<app-id>/<environment>` | `teamId`, `appId`, `environment`, `targetId`, `project`, and optional `ingress` with the public `service`, `hostname`, and host loopback `port` |

The project is `pf-` plus the first 32 hex digits of the SHA-256 of
`JSON.stringify([teamId, appId, environment])`. Provision this directory under
`PLATFOLIO_SERVER_PROJECTS_DIRECTORY`, which defaults to
`/var/lib/platfolio/compose`. Configure image pull access to the exact image
registries used by the app. For a public app, provision TLS and a reverse proxy
to the selected loopback port. The worker checks the reviewed URL on HTTPS.

Enable Server in the workspace or for the app. Select the authorized Server
connection in the environment's Hosting settings, save, and review deployment.
The agent accepts digest-pinned images, customer-held inputs, one replica per
service, and project-local named volumes. Managed databases, externally selected
volumes, pre-deploy commands, and shared identity require other hosting
capabilities. The agent serializes changes, records the active and previous
pins, and reads the running containers back. The app can redeploy its full
environment or review a rollback to its previous compatible image pin.

The agent retains generated Compose files under
`<project>/releases/<sha256-hex>/compose.yaml`. They contain input references.
The spoke passes the authorized values over SSH at execution time.
