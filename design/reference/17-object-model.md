# Product and backend object model

Use the [workflows](../workflows.md), draft [OpenAPI](../openapi.yaml), and
[backend architecture](02-architecture.md) to map these records into the new
interfaces. The backend commonly calls a deployed app an `instance`.

| Record | Ownership and purpose |
| --- | --- |
| Person and identity | A person can have multiple verified identity proofs. Membership attaches to the person within the installation. |
| Team | The ownership and authorization boundary. Hub teams acquire and publish releases and manage their workspace launch records. Spoke teams operate apps and connections. |
| Private workspace | One installation of private Platfolio in a connected hosting account, with its own local identity, data and secret storage. |
| Platform and release | A listing describes a starter template, shared service, or hosted application. A release fixes the source revision or OCI images and deployment recipe. |
| App and environment | An app is a deployed platform. An environment records its own host target, applied pin, configuration, bindings and observations. |
| Acquisition receipt and retention | A receipt records the exact release the buyer acquired. A verified copy in the spoke registry can support recovery when the upstream is unavailable. |
| Plan and operation | A plan identifies what will change in the authorized scope. An operation records the approved work and verified provider result. |

## Shared services

A service offer describes what a running service provides and where it is
available. A share grants a team access to that offer. A binding records what
the consumer environment uses and makes removal dependencies visible. Shared
identity and credential delivery add app-scoped access without revealing secret
values to the marketplace. [Shared service workflows](../workflows.md#5-connect-apps-into-a-larger-system)
