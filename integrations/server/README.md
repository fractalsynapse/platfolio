# @platfolio/server

Private workspace hosting on approved outbound runners and scoped Compose
deployment for spoke app environments.

The release build bundles this workspace and sets its npm version from the
stable Platfolio repository tag.

## Enroll a Server runner

Enable the reviewed Server release in the team or workspace scope. Open
**Connections → Server runners → Server fabrics** on the hub or spoke. Download
one installer for each server and run `sudo sh ./platfolio-runner-1.sh` from
that server’s local session. The download selects a signed DEB or RPM for the
host’s package manager and CPU. It includes a signed profile and one-use
enrollment credential.
Use a systemd host on x86_64 or arm64 with Docker Engine and Docker Compose.
The installer can install Docker from the host’s package repositories when they
supply compatible packages. Compare the fingerprint reported by the local
runner before approving it in Server fabrics. Once its TLS and health checks
pass, the runner can pull jobs for that installation over outbound HTTPS.

## Authorize an app environment

Install the matching npm package on the approved Linux host to provide
`platfolio-compose-agent`. Restrict the dedicated SSH identity to
that command, with no forwarding or interactive session. The user needs access
to Docker Compose and to its provisioned project directories. The spoke
verifies the host key fingerprint against the operator's grant before use.
Use a dedicated key when possible. Password authentication is available for a
dedicated account whose SSH configuration forces the same agent command.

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
