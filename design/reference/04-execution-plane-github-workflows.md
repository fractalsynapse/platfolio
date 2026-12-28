# GitHub Actions execution

A team can run builds and deployments in its own GitHub repository. The
spoke's source-control capability reads the pinned source and handles approved
workflow operations through the connected GitHub App. Repository ownership,
the team that authorized the installation, and the selected app environment
determine the scope. The hub's publishing path consumes the released recipe and
artifacts. Source control for private issues, pull requests, and support stays
with the publisher's spoke.

## Maintained workflow

1. The repository owner configures a workflow in the repository and reviews its
   action pin, environments and required credentials.
2. The [managed action](../../.github/actions/platfolio-managed/action.yml) runs the
   pinned action implementation. It uses the selected repository, environment,
   and dispatch context. Repository credentials stay in their configured
   environment.
3. The backend records the dispatch and verifies its attestation from
   GitHub Actions. Pins, nonce, repository and environment identify the work.
   Provider read-back is required to verify an applicable change.

The [managed action source](../../apps/managed-action/src/), the
[backend operations](../../apps/control-plane/backend-operation-schemas.yaml),
and their tests define the current integration. The redesigned
[source-to-app workflow](../workflows.md#start-a-new-source-project-from-a-starter-template)
and [connection workflow](../workflows.md#discover-an-integration-and-reuse-its-connection)
define what users should see before and after GitHub authorization. The hosted
workspace installer and private OCI worker have separate entry points.
[Execution paths](13-compose-first-and-execution.md#where-execution-happens)

## Security boundaries

Scope repository access to the task and the installation. For provider
operations, resolve references with the responsible installation or runner.
Record secret names, presence, and placement evidence. Apply a secret through
its write path and keep its value out of response DTOs, audit records, and
operation logs. DNS instructions come from provider read-back and remain
separate from infrastructure health.

The [provider evidence index](../../docs/platfolio-feasibility.md) links to the measured
GitHub and Railway behavior. Earlier execution proposals remain in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/04-execution-plane-github-workflows.md).

## Installations in this repository

Development, Integration, Production and Release are the four event entry
points. Integration and Release call the same deployment action inside the
selected GitHub environment. A repository uses an explicit environment profile
for hub deployment. An enabled deployment defaults to a spoke and builds from
the repository’s own revision. [Workflow and role audit](28-installation-ci-role-audit.md) · [Installation CI settings](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)
