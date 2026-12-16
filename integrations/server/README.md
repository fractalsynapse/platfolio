# @platfolio/server

Scoped Compose deployment adapter for an operator-owned server runner.

The release build bundles this workspace and sets its npm version from the stable Platfolio repository tag.

The release includes the `platfolio-compose-agent` executable for the
operator-managed host. Give its SSH user access to that executable and Docker.
Use a dedicated SSH identity and a host key fingerprint obtained from the host
operator. The spoke resolves the key from the authorized Vault reference.

Provision the project directory beneath
`PLATFOLIO_SERVER_PROJECTS_DIRECTORY`. Keep each reviewed Compose file at
`<project>/releases/<sha256-hex>/compose.yaml`. The agent checks the file digest
and image set, serializes operations per Compose project, and reads the running
containers back before recording the active pin. Rollback selects a previously
recorded release. Keep the previous Compose file available for recovery.
