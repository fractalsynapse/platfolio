# platfolio — Platform Manifest specification (v0.1, proposed)

The contract between platfolio and a hosted platform. Everything else is a rendering of it:
Docker Compose, Railway IaC (`.railway/railway.ts`), the GitHub workflow inputs, the Stripe
catalog, the DNS panel, the provisioning plan, and the connect-form.
Status: **specification, not implemented.** Vocabulary follows Railway's verified IaC DSL and
GraphQL surface; sources are in [feasibility](../platfolio-feasibility.md).

## Why this document exists first

Without a versioned contract, "manage a portfolio of repositories" degrades into per-platform
copy-pasted environment lists that only work on the day they were written. The manifest is the
product's core IP; the admin UI is derivative. It must be reviewable, diffable and machine-validated
before any customer-facing feature depends on it.


## Separate deployment configuration

A project can keep the Docker Compose files it uses for local development. The hosted parser takes
the Compose document and a separate Platfolio configuration. CI/CD supplies the configuration for
the hub. The spoke configuration workflow will supply the same model for applications. Platform
metadata, exposure, domains, secret references and deployment environments belong in that model.
Deployment-specific image pins and explicit replacements for development-only settings apply to the
hosted copy in memory. A provider may reject Compose features it cannot represent and identify which
settings need attention.

The repository planning operation accepts the separate configuration as YAML or JSON in its
`configuration` field. The document supplies `platform` settings and an optional service map.
For each service, `hosting` holds Platfolio settings, `compose` replaces Compose service fields
for hosting, and `unset` removes development-only fields. Use `omitServices` for development-only
services. The operation reads the Compose file at the existing source pin and records a plan hash
over the combined result. The spoke configuration screen and the compiled marketplace recipe
export remain subsequent work.

The existing embedded `x-platfolio` source stays readable for legacy repositories and release
receipts. A new publication must bind the effective recipe and image pins to its release descriptor.
A publication or migration must preserve the previously acquired descriptor, recipe and pins.

## Format status (D29 — this document is becoming an input adapter)

**Docker Compose is the application authoring format** ([13](13-compose-first-and-execution.md)). The
schema sketched below stays authoritative as the **intermediate model** — Compose parses into it, the
renderers, validators and `buildPlan` keep consuming it, and nothing downstream changes. What is superseded is
the idea that a human authors this YAML directly: a platform's source of truth becomes `compose.yaml` plus an
`x-platfolio` block, and this document's job is to specify that model precisely because it is what an adapter
must land on. Where a field below has a Compose-native equivalent (`image`, `build`, `environment`,
`healthcheck`, volumes, `depends_on`, limits, replicas), Compose wins and the adapter maps it; where it does
not (environment placement, ownership, custody sources, identity clients, DNS policy, lifecycle, plan,
release pinning), it lives in the separate configuration or legacy `x-platfolio` block.

## Design rules

1. **Names, never values.** No field may hold a secret value. Secrets are declared by name with a
   `value_source` (§ Secrets). This is decision D4, enforced by the schema (`additionalProperties`
   plus a lint that rejects anything looking like a key).
2. **Declarative intent, no imperative steps.** The manifest says what should exist; the execution
   plane decides how. No shell, no ordering primitives, no scripts beyond named hooks.
3. **One vocabulary for two renderings.** Field names mirror Railway IaC (`source`, `build`, `start`,
   `healthcheck`, `preDeployCommand`, `replicas`, `env`, `domains`, `volumeMounts`, `postgres()`)
   so the renderer is a mapping, not a translation, and compose stays structurally equivalent.
4. **`kind` and `mode` carry defaults and rules** (D51), so a real manifest stays short and an entire class of
   platform can be validated by one fixture. There is no archetype field: the labels mixed an inbound-direction
   rule, a sharing declaration, and service counts copied from our own examples -- counts are not architecture.
5. **Versioned and self-describing** — the renderer refuses a manifest major it does not know.

## Schema (normative sketch)

```yaml
apiVersion: platfolio.dev/v1alpha1
kind: Platform
metadata:
  name: arcnexus
  version: 0.9.2                # semver of the PLATFORM RELEASE, not of the manifest
  title: ArcNexus
  summary: Multi-agent architecture studio
  kind: web                     # web | worker -- does anything accept connections? (D51)
  mode: development             # development | hosted -- is staging real here, or is this operated?
  repository: https://github.com/acme/arcnexus
  architectures: [amd64, arm64] # build targets; self-hosted runners honour this
  changelog: CHANGELOG.md#L0-9-2
  license: Apache-2.0           # what the CUSTOMER receives; must not be restrictive
spec:
  requires:
    platfolio: ">=0.4 <1"       # renderer compatibility window
    migration_window: 15m
  identity:
    mode: byo-oidc | hosted-realm | none
    client:                     # only when the tenant gets a platfolio-hosted realm
      protocol: openid-connect
      redirectUris: derived     # from domains[] at render time
      logoutUris: derived
      userAttributeNamespace: acme.example/
      roles: [studio-admin, studio-user]
    requiredClaims: [sub, email, preferred_username]
  environments:
    production: { enabled: true,  branch: main }
    staging:    { enabled: true,  branch: staging }
    preview:    { enabled: false }
  resources:
    database: { kind: postgres, name: arcnexus-db }       # Railway postgres() | compose service
    cache:    { kind: redis, name: arcnexus-cache }
    storage:  { kind: bucket,  name: arcnexus-media, region: iad }   # optional
    volumes:  [ { name: workspace-data, mountPath: /data, sizeGB: 10, service: worker } ]
  services:
    frontend:
      source: { image: ghcr.io/acme/arcnexus-web }        # digest-pinned by the release job
      build: { repository: acme/arcnexus, rootDirectory: apps/web }  # only when not image-based
      ports: [3000]
      healthcheck: /api/health
      start: node build/index.js
      preDeployCommand: null
      replicas: { production: 2, staging: 1 }
      limits:   { cpu: 1, memoryGB: 0.5 }
      domains:  [ { host: app.example.com, port: 3000 } ]
      dependsOn: [backend]
    backend:
      source: { image: ghcr.io/acme/arcnexus-api }
      ports: [8080]
      healthcheck: /healthz
      preDeployCommand: pnpm db:migrate          # Railway: "a failing command stops the deployment"
      limits: { cpu: 1, memoryGB: 1 }
      domains: [ { host: api.example.com, port: 8080 } ]
      env:
        LOG_LEVEL:          { valueFrom: config, default: info }
        DATABASE_URL:       { valueFrom: resource, resource: database }     # Railway injects
        REDIS_URL:          { valueFrom: resource, resource: cache }
        OIDC_ISSUER:        { valueFrom: identity }                          # resolved by mode
        OIDC_CLIENT_ID:     { valueFrom: identity }
        OIDC_CLIENT_SECRET: { valueFrom: secret, source: preserve }          # NAME ONLY
        STRIPE_WEBHOOK_SECRET: { valueFrom: secret, source: preserve }
        FEATURE_FLAGS:      { valueFrom: config, default: "" }
  secrets:                      # derived inventory; what the connect UI lists
    - { name: OIDC_CLIENT_SECRET, service: backend, rotation: manual, requiredFor: [production] }
  releases:
    strategy: immutable-digest   # digest pinned per release, never :latest
    gate: { production: required-reviewer }   # maps to a GitHub Actions environment protection rule
  lifecycle:
    onSuspend: scale-to-zero     # there is no archive primitive on Railway
    onEject:   [railway-iac, compose, data-export, realm-export, secret-inventory]
    onDelete:  { graceDays: 30, backupAgeOutDays: 90 }
  dns:
    ownershipVerification: txt          # Railway requires CNAME + TXT or requests 404
    apexPolicy: cname-flattening-only   # Railway publishes no static IP; A records unsupported
    wildcards: conflict-check           # subdomain and wildcard on one apex cannot overlap
  observability:
    statusEndpoint: /healthz
    logRetentionDays: 7
    uptimeChecks: [app.example.com/api/health, api.example.com/healthz]
  billing:
    sku: arcnexus-standard
    metered: none                # D1: no infra pass-through. seat/instance counts only.
    resourceCostHint: { minGB: 2.5, maxGB: 12 }   # internal margin visibility, not a price
```

### Kind and mode defaults

| Declared | Defaults injected | Rules that follow |
| --- | --- | --- |
| `kind: web` | ingress, TLS termination, a health path on the reachable service | at least one service must name `domains` -- a web platform nobody can reach is a worker with a lie in its metadata |
| `kind: worker` | no ingress, scale by concurrency | any service publishing a host is refused: inbound was never decided |
| `mode: development` | staging environment on, `compose.dev.yaml` as the local layer | staging must be enabled -- a platform someone changes needs somewhere to put a change |
| `mode: hosted` | production only, no dev overlay | staging or preview is refused -- an operated copy costs money and returns no signal |

Being a **team service is not a kind.** That is `spec.provides` (D34): the shared identity provider is
`kind: web` in `mode: hosted` publishing an `identity` capability others bind to. Keeping it as an archetype is
what let two unrelated facts -- shape and sharing -- hide in one field, and the defaults module plus rules that
the old labels carried are now stated above, per declaration.

### Kind, mode and volume retention

A declared value only earns a rule if the rule is about architecture. The retired archetypes failed that test:
`api-service` capped the service count at two and `full-stack-web` required at least two -- numbers that
described TreeDX and ArcNexus, our own examples, and would have refused a tenant's legitimate third worker
while accepting a badly-shaped two-service mess. What remains refuses a worker that publishes a host, an
unreachable web platform, a developed platform with no staging, and an operated platform with staging on.

`resources.volumes` entries accept `retention: instance | survive` — `survive` keeps the disk when the
instance is torn down, so a later service can mount the same state. The **mount** is the identity used
throughout, because Railway names volumes itself and ignores the declared label.

### Environment inventory (D33, implemented)

Obligations live in the platform's own registry -- `environment.yaml` at the platform root (D58). The separate
`.platfolio/environment.yaml` this section used to name was folded into it, because two documents declaring the
same variables drift, and the derived registry had been reading the hand-authored one.
`reference` / `secret` / `value` / `output` entries with defaults, applicability and descriptions.
`applyInventory` folds them into the service model, so the plan builder and provider stay untouched, and it
is idempotent because install can be re-run after a tenant edits the file. The refusal rules are the point:
a secret entry carrying a value is refused with the reason rather than an "unrecognized key", and a
credential-shaped `value` default is refused outright. A capability output placed by a private
binding may declare `secret: true`. Its registry row supplies only the `capability#output` reference.
The private worker supplies the value. The parser refuses inline values or defaults for outputs. See
[13 § environment inventory](13-compose-first-and-execution.md).

### Service wiring: `references` (issue #84, implemented)

A service may declare `references: [{ variable, database, output? }]` to wire a declared database into one of
its environment variables. It is deliberately **not** a `secrets[]` entry: a reference is resolved by the
provider, its name is public configuration, and the secrets panel exists to tell a tenant what only they can
supply. Mixing them would list wiring as something to type in.

Validation reuses the plan rule rather than a second one: a reference to a database the manifest does not
declare is rejected by the contract (`unknown-database`), and the provider refuses to build a plan whose
wiring it could not resolve. `packages/manifest/test/fixtures/web-app-manifest.yaml` declares one (`DATABASE_URL` from `app-db`) so the
catalog exercises it.

### Domains: literal hosts are provisional (OD12)

The sketch above shows `domains: [ { host: app.example.com, port: 3000 } ]`, which is **fixture data standing in
for configuration**. One manifest serves many tenants, so it cannot name a domain any more than it can name a
secret value. The target shape, measured reasoning and the migration are in
[12 § Where a domain is defined](12-domains-and-dns.md): the manifest declares which services are publicly
reachable and the host *pattern* (`app`, `api`, wildcard and apex policy); the instance supplies the root domain
per environment; the plan resolves the two into the concrete hosts the provider already consumes. Until OD12
lands, treat literal hosts in manifests and templates as examples — never copy one into a platform definition
intended for more than one tenant.

### Per-environment hosts: `environmentDomains` (D68)

A service may name the host it serves in a **non-production** environment, the same way it may name a
**per-environment value** (D56's `environmentValues`): same service, same file, environment as a key. The field
is `environmentDomains`, a map from an environment name to the full host list that environment serves:

```yaml
    site:
      x-platfolio:
        public: true
        domains: [platfolio.dev]                     # the production host list -- one home (D50)
        environments: [production, staging]
        environmentDomains:
          staging: [preview.platfolio.dev]           # staging's host, said once (D68)
```

`buildPlan` resolves every host through `effectiveDomains()` in `packages/manifest/src/environments.ts`: **a
declared list wins over derivation; absent a declaration the host is derived exactly as before** -- production
uses `domains` verbatim, every other environment passes each host through `stagingHost()` (D57). Because the plan
builder and `validateManifest` share that one function, the two can never disagree about what a service's staging
host is.

Why a sibling field and not a second shape of `domains`. The alternative was to let `domains` be either the flat
list it is today *or* a map keyed by environment. That is the same fact in two spellings, and it is unsafe here
for a mechanical reason: `compose.ts` maps the field with `Array.isArray(svcX.domains) ? svcX.domains : []`, so a
map written under `domains` would be read as "no domains" -- a service planning with zero hosts, silently, the
exact shape that swallowed `public: true` once before. `validateManifest` therefore refuses a map-shaped `domains`
by name; `environmentDomains` is the only spelling of a per-environment host.

Precedence and refusal, stated rather than guessed. Declared hosts win over derivation. A declaration that merely
restates what derivation would produce is **refused** as redundant -- it is a second copy of the rule it overrides
and drifts the moment the prefix or the base host moves. `production` is refused as a key (its hosts already live
in `domains`). An empty list, a value that is not a hostname, an environment the platform does not enable or the
service is not deployed to, and a host a declaration binds that is already bound in another environment of the
same service or by another service are all refused, each naming the service, the environment, both values and the
fix. There is no "unknown" fallback: where the model cannot state a host safely, it refuses.

**Limits reported, not papered over.** This is a model change only: platfolio's own `site` service still cannot
deploy, blocked separately by D54 (a `build:` service with no reported artifact). And `dns.apexPolicy` is
declarative -- neither `buildPlan` nor `validateManifest` inspects whether a bound host is an apex that cannot be
a plain CNAME -- so a per-environment host is exactly as unchecked against the apex rules as a `domains` host
already was; `12 § Apex and wildcards` remains the authority, and making apex a *validated* fact is a separate
change to `packages/manifest`. See [D68](01-product-and-decisions.md) and
[12 § Where a domain is defined](12-domains-and-dns.md).

## Secrets

`value_source` is a closed enum, and it is the mechanism that keeps decision D4 true:

Secrets are **the hosted platform's own** requirements, declared per platform and never confused with
platfolio's infrastructure credentials (which are governed by [04 § The tenant's experience](04-execution-plane-github-workflows.md)).
Each declaration may carry a `delivery` hint; the default is `relay-sealed`, and platform authors pick
per secret, not the tenant:

Two per-service fields decide *where* a service runs, which then decides what gets rendered,
dispatched and checked (D23):

| Field | Default | Meaning |
| --- | --- | --- |
| `ownership` | `maintained` | `maintained` = software the tenant develops (needs staging); `external` = an upstream image platfolio hosts but does not develop (Keycloak-class), production-only unless stated |
| `environments` | derived from `ownership` and the platform's enabled environments | explicit list wins; a service may not name a disabled environment |

Consequences the renderers and validator must honour: Railway IaC expresses this with `ctx.isEnvironment(...)`
(documented in the SDK for per-environment logic), so an external service is *declared but attached only*
where it exists; Compose ignores the scope because local development wants the whole stack, including
Keycloak; the host-overlap rule is evaluated **per environment**, since a production-only host and a
staging host are not in conflict; and the secrets checklist is filtered by environment, so a
production-only external service never demands its secrets be filled in a staging environment that has
no place for them. Whether `railway config plan` honours per-environment resource membership is E21 —
the shape type-checks here, which is a weaker claim than "it deploys correctly".

Each environment is **provisioned from its own declaration** — nothing is created as a copy of another
environment, and the manifest has no field that would ask for one. The measured reason is in the decision
register (D57): `environmentCreate(sourceEnvironmentId: …)` gives the new environment the source's *service
ids*, so staging inherited production's database configuration and its api timed out on a DSN it did not own.
A cloned database is not an isolated database.

Because Railway service names are unique per project (`serviceCreate` refuses a name the project holds) and no
mutation places an existing service into a further environment (`serviceInstanceUpdate` on an unplaced instance
returns `true` and changes nothing — E25, and the captured schema has no `serviceInstanceCreate`), the provider
names each service **deterministically**:

> **`{name}-{environment}`**, where `{name}` is the compose definition's service key — the same key that is the
> resource name — and `{environment}` is that key's environment, lowercased. Every environment, always, with no
> exceptions. `physicalServiceName(logical, environment)` in `packages/contracts/src/railway-provider.ts` is the
> one implementation, and the dry run renders from it, so a preview and an apply cannot disagree.

The rule consults nothing: not the project's current service list, not which environment a service already runs
in, not the provider's project description. The compose service key **is** the base name — the specification adds
no field for it and does not derive it from a description. `production` is therefore `api-production`,
`identity-production` and `main-production`, exactly as staging is `api-staging` and `main-staging`, and both
environments come from one plan in any order.

Services found in a project under a name that does not fit the rule — platfolio's own `api`, `identity` and
`main`, created before per-environment provisioning — are **moved into it, not replaced**. `serviceUpdate(id,
input: {name})` renames the service in place (`ServiceUpdateInput` carries `name`; the name lives on the service,
not on the instance), and the volume, its data, the environment instances, the attached domains and the private
network all follow the service id. Deleting a Railway service destroys its environments and its database volume,
so a naming question is never answered by a delete. Three limits, all reported rather than assumed:

| Shape found in the project | What the provider does |
| --- | --- |
| row named exactly a logical name this plan declares, running in this environment and nowhere else | rename it into `{name}-{environment}`; note `legacy-service-renamed` / `legacy-database-renamed`, naming the old id and the new name |
| row named exactly a logical name this plan declares, running in **another** environment | leave it, provision this environment's own row; note `legacy-row-belongs-to-another-environment` |
| row named exactly a logical name this plan declares, running in **no** environment | leave it and say so (`legacy-row-left-unplaced`). Renaming would install the name with no instance behind it and block the only placer; deleting is destructive and belongs to the operator's destroy path (D36/D43), never to a successful apply |
| row whose name this plan does not declare | **never touched.** A rename candidate exists only when the row's current name is a logical name of this plan, which is what makes a foreign or hand-made service untouchable without any ownership marker to parse |

Ownership is inferred from the one-project-per-instance layout plus the plan's declared names, not proven by a
per-row marker, so a hand-made service inside a tenant's own platfolio project that happens to share a logical
name is the one case this provider could mistake for its own legacy row — and the worst outcome of that mistake
is a rename an operator can undo. See [the record](../research/railway-token-and-sealing-2026-11-08.md).

A reference expression is expanded by Railway **at write time**, so a rename is followed by a rewrite of every
expression that spells the old name, in the same apply, after the rename. The running containers still hold the
value expanded from the old name until they are deployed again, and the apply says which ones (`legacy-reference-redeploy-required`).

A plan that declares the same logical name twice is refused before a provider sees it (`duplicate-service`,
`duplicate-database` in `planIssues`): under a deterministic rule, two *different* names can never resolve to one
service, so a duplicate declaration is the only remaining way to ask for the same service twice — and `InfraPlan`
carries services as an array, which is what the API and `plan/from-repository` hand over.

The default is **`tenant-side`**, not `relay-sealed` — that ordering was reversed by E18, and the panel
renders accordingly.

| `delivery` | Behaviour | Use when |
| --- | --- | --- |
| `relay-sealed` | tenant types the value into platfolio once; platfolio writes it **and seals it**, so it cannot be read back afterwards. **Measured unavailable on Railway (E18, 2026-11-08):** no seal setter exists in the API and sealing cannot be verified, so `sealedVariables` is `false` for this provider and the mode must not be offered | providers that genuinely support sealing (unmeasured) |
| `relay-plain` | written, not sealed: still never persisted or logged by platfolio, but readable by the granted credential in mode B | debug instances; never the default |
| `tenant-side` | platfolio shows the name and a deep link; the tenant enters it in their provider project | mode A, or a tenant who will not type into us |
| `runner-side` | the tenant stores it as a CI secret and the runner writes it | mode A with CI-side custody |

Sealing has hard consequences the renderer and controller must honour, all from the provider's own
documented behaviour: a sealed value **cannot be un-sealed**, is **not copied** when an environment or
service is duplicated, is not provided by the CLI, and is not shown in environment-sync diffs. So a newly
provisioned environment arrives **expecting to have no values at all** — since D57 nothing is copied in from
another environment, which turns the same checklist red for the same reason and now for every variable the
tenant has not delivered (D53) — which is correct behaviour, not a bug. Rotation becomes
"set a new value, verify, then revoke the old credential" with no read-back, and the UI must say so.

`team-service` is **proposed, not valid** — it is the subject of
[OD11](01-product-and-decisions.md). Until that decision lands, the enum below is closed and a manifest
that references another instance is rejected at parse.

| `source` | Meaning | Who holds the value |
| --- | --- | --- |
| `preserve` | Railway IaC `preserve()`: "keep the value that is already set in Railway" (**V**) | Railway, in the customer's project |
| `shared-variable` | Railway shared variable on the environment; IaC `ctx.shared.NAME` "points at an existing shared variable … it does not define or manage" it (**V**) | Railway/customer |
| `resource` | injected by Railway for a database/cache (e.g. `db.env.DATABASE_URL`) (**V**) | Railway |
| `platform-internal` | generated by the platform itself on first boot (API keys it issues) | the platform |
| `customer-held` | the customer's own secret manager, referenced by name only | customer |
| ~~`platfolio-held`~~ | **not a valid source** | — |

Consequences that must hold in the implementation:

- platfolio stores and displays **names + status**, never values, and logs a redaction marker if one
  is ever submitted (`POST /instances/:id/secrets` does not exist).
- Verification is **behavioral**: after the customer sets the value in their Railway project, the
  next deploy either passes its health check or it does not. platfolio records
  `required_secret.verified_at` from a *healthy deployment*, not from reading anything.
- Rotation is a documented runbook step plus a `rotation: manual` hint; platfolio may prompt for it
  and may trigger a redeploy, but cannot perform it.
- The renderer emits `preserve()` for every `source: preserve` key, so `railway config apply` from a
  fresh clone cannot wipe customer secrets — and conversely a plan that would *delete* a preserved
  key is a hard validation error.

## Rendering status (implementation note, 2026-11-08)

`packages/manifest` implements a subset of this specification, and where reality differed from the
sketch it was corrected here rather than in code comments. Verified facts from
`railway@3.16.0` (the package the generated file is type-checked against in CI):

- **Resource ceilings are not expressible in Railway IaC — but they ARE settable through the API.**
  `IntentServiceConfig` has no CPU/memory field, so the renderer records manifest limits as comments in
  the generated file and notes them in `Rendered.notes`. That is a limit of the *exported artifact*, not
  of platfolio: the provider applies ceilings with `serviceInstanceLimitsUpdate` (introspected and now
  implemented in `RailwayInfraProvider`), and reports `ceilings-not-applied` if the call fails. The
  earlier note told tenants to apply them out of band, which was an inference from the IaC type
  surfacing generalized into a provider limit; corrected 2026-11-08.
- **Resource references go through `.env`.** The SDK exposes `ReferencableDatabaseNode.env`, so the
  generated code emits `db.env.DATABASE_URL`; `db.DATABASE_URL` does not type-check.
- **Bucket regions are an allowlist, not a cast.** `BucketRegion = "sjc" | "iad" | "ams" | "sin"`, and
  validation rejects anything else with `unknown-region` rather than generating `as never`.
- **Compose needs different values than IaC for the same reference.** Pre-substituting Railway syntax
  into Compose produced `$$`-escape and invalid-interpolation errors from `docker compose config`;
  the intermediate therefore carries structured refs (`resource-ref` entries) resolved per target.
- **Secrets render as `preserve()` in IaC and `"$${NAME:-}"` in Compose** — names in both, values never.
- Comments are language-appropriate per target: sharing a `#` header with the Compose output made the
  generated TypeScript fail to parse.
- **`image` must carry a tag alongside the digest.** Measured in E26: Railway accepts
  `repo@sha256:…` and then never deploys it — the deployment sat in `DEPLOYING` for over 20 minutes,
  while `repo:tag@sha256:…` reached `SUCCESS` in about 20 seconds, and the reference is stored verbatim.
  Digest pinning is the invariant; the tag is how the provider is told *which* manifest to resolve.
  Validation rejects it with `image-tag-missing` in the manifest and again in `RailwayInfraProvider`.

The fixture suite in `packages/manifest/test/` is the executable form of § Validation gates: two real
platform manifests render and validate clean, and five negative fixtures each produce a specific code
(`secret-value-inline`, `wildcard-conflict`, `mutable-tag`, `unknown-dependency`,
`renderer-version-window`).

## Rendering targets

| Target | Generated from | Notes |
| --- | --- | --- |
| `.railway/railway.ts` | `resources`, `services`, `environments`, `domains` | `defineRailway((ctx) => …)` with per-env overrides from `ctx.environment`; `railway config plan` output is the acceptance check (**V**) |
| `docker-compose.yml` | same, minus Railway-only resources | local dev parity; `postgres()` → image service, buckets → MinIO optional |
| Railway template `serializedConfig` | same | for template deploys and the 15–25% kickback path; `required_inputs[]` shape reused for the connect form (name/secret/strategy) |
| GitHub workflow + action inputs | `releases.gate`, `architectures`, `environments.branch` | see [04](04-execution-plane-github-workflows.md) |
| Stripe catalog | `billing.sku` → `entitlements.feature.lookup_key`, product, price | flat SKUs only (D1) |
| DNS panel | `dns`, `services[].domains` | CNAME + TXT pairs, apex policy warnings, wildcard conflict message |
| Identity config | `identity` | realm/client JSON for hosted mode, or a redirect-URI checklist for BYO mode |
| Docs/onboarding | whole manifest | generated "what this platform needs from you" page |

One source, many artifacts, **verified by CI**: every catalog PR runs schema validation → `railway
config plan` against a throwaway project → compose bring-up smoke test → secret-name lint → domain
conflict check. A manifest that cannot be rendered is not mergeable.

## Versioning and release policy

- `metadata.version` is the platform release; `apiVersion` is the manifest schema. Both matter: a
  tenant pinned to `arcnexus@0.8` must not be force-rendered with `1.x` semantics.
- The provider **plan** carries the infra contract version in its `contract` field, and that version is
  derived, never declared (D59). `scripts/check-contracts.ts --update` computes it from the public-surface
  diff of `packages/contracts/api.json` (removal or widening -> major, new declaration -> minor, pure
  reordering -> nothing), records it in the baseline's `Version:` header, and regenerates
  `packages/contracts/src/generated/contract-version.ts`, which is the only place the string exists and is
  reproduced byte-for-byte from the baseline by the gate. `buildPlan` stamps that value; the plan renderers
  and `platform-deploy --dry-run` print it. A stored plan keeps the version it was made with as history:
  `InfraPlanSchema.contract` is an unconstrained string on purpose, so old plans remain parseable audit
  records, and applying a plan whose version disagrees with a provider's is refused by the provider, not
  by the schema.
- `requires.platfolio` is enforced by the control plane before dispatch, with an actionable message
  ("this platform needs platfolio renderer ≥ 0.4; your instance is running 0.3.2").
- Migrations run via `preDeployCommand`, forward-only, with `migration_window` advisory; the release
  record stores the git SHA, image digest and migration version so a rollback is honest about the DB.
- Breaking changes to the *manifest schema* require a new `apiVersion` plus a renderer that supports
  N-1 for a documented window; breaking changes to a *platform* get migration notes in `CHANGELOG`.
- Self-hosted support policy (see [08](08-distribution-and-licensing.md)): latest minor +1,
  security cherry-picks to the previous minor for ~6 months.

## Adding a platform (D9, D60)

Adding TreeDX or any future platform is a **data change in that platform's own repository**, not a directory in
platfolio: `compose.yaml` with its `x-platfolio` block, its own `environment.yaml` registry at the same root
(the authoritative list of the variable NAMES it needs, not a `.env.example` -- D52, D58), and the source that
reads them. It enters platfolio as tenant data through the install flow, and the instance carries `templateRef`
`{repo, commitSha}` so the plan is built from a pinned commit (D29, D45).

The three published templates (`fractalsynapse/platfolio-starter-web`, `-starter-worker`,
`-shared-identity`) are the reference implementations of this specification, and platfolio reads them the way it
reads any tenant repository -- through the source-control seam. `packages/manifest/test/templates.test.ts`
therefore validates the specification against real artifacts on every run rather than against a bundled copy
that could disagree with them. A new *template* (as opposed to a hosted platform) additionally needs one entry
in `packages/manifest/src/template-catalog.ts`, which is where the name→repository mapping lives; anything that
wants to reach for a local copy instead fails `pnpm run check`.

A schema change is not a data change: it gets its own `apiVersion` review.

## Worked examples to write next

1. `packages/manifest/test/fixtures/web-app-manifest.yaml` — `api-service`, one service, Postgres, object storage of
   repository clones, API-key auth, no identity host. Verify: can it be deployed with zero secrets
   known to platfolio? Its AI-context generation workload needs a resource ceiling and a queue,
   otherwise one tenant saturates its own project (and its own bill — correct under D1).
2. `packages/manifest/test/fixtures/full-stack-manifest.yaml` — `full-stack-web`, Keycloak dependency already in the
   platform, so both `hosted-realm` and `byo-oidc` modes must be exercised. Verify: realm import
   round-trip and that ejecting leaves a working, self-contained ArcNexus with its own IdP.
3. `ops/platfolio/manifest.yaml` — platfolio hosting itself, which is how the renderer stays honest.
