# Hosting input and internal manifest

An application supplies its normal Docker Compose source. Platfolio reads it at an
exact revision and pairs it with hosted deployment settings. Application authors
can continue using the same Compose file locally. The
[Compose hosting example](../mockups/README.md#compose-and-platfolio-hosting-settings)
shows where the two inputs meet in the redesigned interface.

## Separate deployment configuration

The backend accepts a separate YAML or JSON configuration:

| Field | What it controls |
| --- | --- |
| `platform` | Platform metadata, deployment environments and shared hosting policy |
| `omitServices` | Development-only services that will be left out of the hosted plan |
| `services.<name>.hosting` | Hosted exposure, domain, secret placement, health and other service settings |
| `services.<name>.compose` | Replacements for Compose fields in the hosted copy |
| `services.<name>.unset` | Development fields to remove from the hosted copy |
| `services.<name>.artifact` | The release candidate image key when a workload reuses a built image |
| `profiles` | Named selections of service mappings and omissions |

The [Compose adapter](../../packages/manifest/src/compose.ts) owns the accepted
fields, precedence, and validation errors. It reads the original source and
applies changes in memory. Existing repositories and acquired recipes can
still carry embedded `x-platfolio` metadata. Platfolio's own hub and spoke
read the same [hosting file](../../.platfolio/hosting.yaml) alongside standard
[Compose](../../compose.yaml). The first-party hosting file's
`developmentOnlyServices` also records which services the local overlay adds.
A spoke app can import that file as [maintainer defaults](../history.md#proposed-maintainer-hosting-defaults).
Put it alongside the Compose project or attach it to a file import. App defaults
can describe exposure, a public readiness path, managed database references,
Vault input names, public variable defaults, and local services and settings to
omit. The `production` and `staging` profiles can supply per-environment
settings. The workspace still chooses its provider connection, existing disk
IDs, approved runtime image pins, and secret values.
The [environment registry](../../environment.yaml) describes variable names,
sources, and placement. Secret values are supplied at the owning installation
or provider boundary.

Compose anchors and merge keys resolve before field validation. Inspection
includes inherited input names, preserves explicit overrides, and checks
inherited credentials the same way as inline declarations. The source file
and its digest are preserved for review. [Docker Compose fragments](https://docs.docker.com/reference/compose-file/fragments/)

In a private workspace, an owner can set an HTTP readiness path in an app
environment’s hosting settings. The override applies to the selected public
container and port. It appears in the deployment review and leaves the original
Compose file and release recipe intact.

When a source uses Compose `include`, inspection names that field as a blocker.
The hosted plan needs one reviewed definition with all required services present.
Docker Compose can continue loading the included files from the original project
for local development. [Docker Compose include](https://docs.docker.com/reference/compose-file/include/)

## Kind and mode defaults

The source topology describes whether a service exposes a port or runs in the
background. The catalog variant describes how a publisher delivers a platform
to a buyer. A worker can be a shared service or be built from a starter. A
hosted UI can come from an immutable OCI release or a repository created from
a starter. The existing manifest fields `kind` and `mode` preserve execution
semantics for previously recorded sources and plans.

## From inputs to an applied plan

1. Read Compose, the hosting settings, source identity, and any applicable
   release descriptor. Resolve the image pins by service.
2. Parse into the [internal Manifest schema](../../packages/manifest/src/schema.ts).
   Report unsupported Compose inputs and required hosting choices as plan
   findings. Unsupported settings must be resolved before applying.
3. [Build the provider plan](../../packages/manifest/src/build-plan.ts) with the
   exact environment, digest, resource bindings, and domain and secret references.
4. Verify the provider's actual state and associate it with the plan, operation,
   and exact release receipt. Keep the recorded plan and pin usable for recovery.

The provider applies the planned resources directly. Handover uses the app's
original Compose and the associated deployment settings.
See the [handover workflow](../workflows.md#export-or-move-an-app-to-another-operator-or-provider).

The authoritative field definitions are in the parser, schema, and
[manifest tests](../../packages/manifest/test/). The documented
[hosting workflow](../workflows.md#review-deploy-and-verify-the-first-environment) defines the desired user
experience. The original manifest proposal remains available in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/03-manifest-spec.md).
