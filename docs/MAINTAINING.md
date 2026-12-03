# Maintaining platfolio

This document governs development of the platfolio project: its design documents, contracts, tooling,
vendored code and — once it exists — its application code.

The workflow below is the one this repository already uses. It is carried over deliberately, so the
only substantive change from the starter's policy is scope: this is now an application project, and
`docs/MAINTAINING.md` no longer describes an instruction package.

## Onboarding a tenant now goes through the API (D48)

The two operations that replaced the shell step:

```
POST /api/v1/instances/{id}/plan/from-repository   # platfolio reads compose.yaml at the pinned commit
POST /api/v1/instances/{id}/dispatches/{dispatchId}/trigger   # GitHub runs the tenant's workflow
```

Both require `ctx.scm`, which requires three variables in the deployment's own provider project:
`PLATFOLIO_GITHUB_APP_ID`, `PLATFOLIO_GITHUB_INSTALLATION_ID`, `PLATFOLIO_GITHUB_PRIVATE_KEY`. The composition
declares them by name (D4), so `platform:apply` fails until they are set -- and an unset platfolio answers
**503 source-control-not-configured** rather than inventing an empty plan.

Failures worth knowing by their codes: `repository-not-installed` (403) means the App installation cannot see
the repository -- #130, and the fix is the installation selection, not the path; `source-unreadable` (400) means
the path or ref is wrong; `manifest-invalid` (400) quotes the renderer, usually #84's unpinned image;
`workflow-not-found` (502 via the trigger) means the install PR was never merged, because GitHub enumerates
workflows from the default branch only (#149).

`open-install-pr.ts` still renders and opens the PR itself -- that remaining logic is #213 -- but it no longer
reads a local directory: `--platform .` is gone, and the platform description is fetched from a repository at a
ref through the source-control seam (`--template=<name>` for a catalog template, otherwise the repository named
by `--repo`, at its base branch). The rendered pull request is unchanged; what changed is that the tool can no
longer describe platfolio's own platform while aimed at somebody else's repository (D48, D60). The driver follows
`PLATFOLIO_SCM_DRIVER`: `git` reads public repositories anonymously, `github-app` is what a private tenant
repository needs.

## Repository history: the snapshot orphan, and what was restored

`origin/staging` used to begin at a root commit `d4a2dc8` ("Merge of PR #214") **with no parents**: the
integration line had been recreated from a working-tree snapshot on 2026-11-13. That snapshot's tree is
byte-identical to PR #214's head commit `7a9aa029`, which is how the source of the snapshot was identified.

**It is now repaired** (`c529012`, `0e0f711`): both `7a9aa029` and `main`'s three integration merges are
ancestors of staging, merged with `git merge -s ours` -- a strategy that records the other side as history and
leaves the tree exactly as it was. Verified by comparing the tree object before and after each merge: identical,
and `git diff --stat` against the previous tip is empty. Staging now reaches **346 commits** back to
`50fe8c2 Initial commit` (2026-10-23), and `git merge-base --is-ancestor` answers YES for pre-snapshot work
such as PR #171's `02df442`.

One artifact remains, deliberately: `d4a2dc8` is still a second root, because a commit's parents cannot be
changed without rewriting it. Removing that wart means rebuilding the ~20 snapshot commits so the orphan gains
a parent and force-pushing `staging` -- which would give every commit from PR #215 onward a new SHA and break
the association GitHub holds between each PR page and the commit that was actually merged. That trade is not
mine to make silently, so the duplicate line stays and is documented here.

**Why `git log` was never the right record anyway:** the narrative lives in `CHANGELOG.md` and the decision
register. The orphan proved that -- a repository whose history could be replaced by a snapshot without anything
breaking is a repository that was relying on its files, not its VCS, for institutional memory.

**How to judge "is this branch merged", measured the hard way (four wrong answers in one session):**

| Tool | What it said | Why it mislead |
| --- | --- | --- |
| `merge-base --is-ancestor` | "not contained" | true of every pre-snapshot branch while the orphan line existed |
| `git cherry -q … \| grep -c '^+'` | `0 unapplied` | `-q` prints nothing; the grep counted an empty stream |
| `git cherry -v` | 122–312 unapplied | measures against the orphan line, so the number is history length, not work |
| `git apply --reverse --check` | "not provable" | correct but too strict: later edits to the same files defeat a byte-level reverse patch |

The signals that actually work: the merged-PR record (`gh pr list --state merged --head <branch>`) and the
tree. Branches were pruned only after each was shown contained by one of those, and all 145 refs / 340 commits
were bundled first to `.archive/platfolio-all-refs-20261113.bundle` (gitignored: a bundle is backup, not
source). Recover with `git bundle unbundle .archive/<file>.bundle`, or per-PR with
`gh pr view <N> --json headRefOid` -- GitHub retains `refs/pull/<N>/head` for every merged PR.

## Delivering our own credentials (`--deliver-secrets`)

The first-party stack declares three shared-variable secrets on its `api` service -- the GitHub App identity.
They arrive through the provider seam, the same implementation a tenant's delivery uses:

```sh
PLATFOLIO_GITHUB_APP_ID=... PLATFOLIO_GITHUB_INSTALLATION_ID=... PLATFOLIO_GITHUB_PRIVATE_KEY=... \
  npx -y tsx scripts/platform-deploy.ts --deliver-secrets
```

Read it as a list, not a guess:

- the names and their **location** come from the registered composition, so a credential the platform never
  declared is refused rather than parked somewhere plausible;
- values are read from the local environment, written once, and **never logged, stored or echoed** -- the output
  is names, environment, service, source and the provider's presence read-back (D4);
- anything not supplied locally is listed as left alone, because inventing a value would be worse than an
  incomplete install;
- `verified: false` in that output is real information: the write was accepted but the name was not readable
  back for that service -- which for `source: shared-variable` usually means the attachment is missing, and
  attachment is the second of the two calls.

`--bootstrap-vars` still exists for the two Keycloak bootstrap names, but it is the older shape of this
problem: it talks to the provider's GraphQL endpoint with a hand-written query, knew only two variable names,
and could only reach `production`. When staging was created those three App credentials did not exist in it, and
the plan check correctly reported `secret-unavailable` for both environments -- the honest failure that produced
`--deliver-secrets`. Retiring the raw-GraphQL blocks is #213.

## Staging mail relay

Sign in as the local installation administrator and open **Account → Administration**.
Enter the SMTP relay once for that installation. Port 465 uses implicit TLS. Other ports
require STARTTLS. Saving sends a test email before updating the installation's local Keycloak
realm. The API's mail adapter can send invitations and notifications through that realm and
resolve verified primary addresses. The relay password is never returned to the API.

New hub and spoke plans supply the installation's relay key. Older spokes with the private setup
grant derive a separate mail-only credential and reuse the existing owner ID during the upgrade.
For an older hub whose
realm predates the owner binding, set `PLATFOLIO_MAIL_ADMIN_SUBJECT` in staging CI to the
local Keycloak subject of its installation administrator. Initial relay environment settings
are ignored after an administrator has saved a working relay in Platfolio.

The hub has public registration. Spokes default to administrator-managed registration.
Verify an account email with a staging inbox, then opt a verified spoke account into
notifications and trigger a matching event on a staging app. Check that both actual messages
arrive. Open a secondary verification link in the browser signed in to the account that requested it.
Test that opening the link when signed out or signed in as someone else leaves the address unverified.
Use the promoted address for the next sign-in and check that reloading Account resumes the
signed-in session. Verify password recovery on a disposable operator account.
Existing unverified operators can keep signing in and request verification from Account.

To enable notification emails, create a confidential Keycloak service client in that
installation's operator realm. Add the built-in optional client scope `kc-admin-api`
and grant the realm-management `view-users` role. Disable full scope and user sign-in
flows. Give the service account no administrative write roles.
Set `PLATFOLIO_NOTIFICATION_DIRECTORY_CLIENT` and `PLATFOLIO_NOTIFICATION_DIRECTORY_SECRET`
on the API service alongside the relay configuration. The directory client is local to
that realm. It confirms the active account's primary address before each send.

## Two realms, one Keycloak (D56)

Use the [staging hub workflow](design/18-hub-and-private-installations.md#staging-rollout) for
the first-party `platfolio-hub` project. The following topology describes the role-less deployment
profile retained during migration.

platfolio's production and staging control planes share the hosted identity service -- one container, one
database, one certificate, `auth.platfolio.dev` -- and are separated by **realm**:

| Environment | Realm | UI origin | Seeded with |
| --- | --- | --- | --- |
| production | `platfolio` | `https://platfolio.dev` | `pnpm run identity:seed` (default) |
| staging | `platfolio-staging` | `https://preview.platfolio.dev` | `pnpm run identity:seed --realm=platfolio-staging` |
| development | `platfolio` (local container) | `http://localhost:5173` | `pnpm run identity:seed` against loopback |

The issuer and JWKS URIs that express this are **per-environment values** in `compose.yaml`
(`services.api.x-platfolio.environmentValues.staging` -- the key is a per-service `x-platfolio` extension; the
renderer reports the same location as `spec.services.api.environmentValues.staging` because `x-platfolio` is
where the hosting semantics enter the manifest), so the difference is declared in the platform description and
lands in the plan hash -- not patched in by a deploy script, and not silently identical. The UI origin is a
per-environment value in the same map, for the same reason.

One word, three meanings, and it is an open item rather than a resolved one: `preview.platfolio.dev` is the
**staging** UI host the maintainer chose, while `environments.preview` in the same file is **pull-request
previews** (declared, `enabled: false`), and staging's API host is derived with the `staging-` prefix as
`staging-api.platfolio.dev` -- which is the convention the UI hostname does not follow. Nothing here is wrong,
but three senses of one word is a conflation waiting for its reader, and renaming a hostname is the maintainer's
call, not a change an agent should make while correcting configuration. Until that decision is taken, read every
`preview` in this repository as whichever of the two the sentence is about, and prefer naming the environment
(`staging`) over the word when writing about either.

One name carries it, `PLATFOLIO_ALLOWED_ORIGINS`, because "where the UI is served from" is one fact with two
consumers: the control plane admits exactly that list as its CORS allow-list (unset means same-origin only, and a
malformed entry is a boot failure rather than a warning), and `identity:seed` writes exactly that list into the
public `platfolio-web` client as its `<origin>/callback` redirect URIs and `webOrigins`. There used to be a second
variable for the second consumer, `PLATFOLIO_UI_ORIGIN`; it is gone, and the seed now resolves a hosted realm's
origins out of `compose.yaml` by matching the realm against the issuer the description declares. So the procedure
is: change the hostname in the composition, re-run the seed, and `pnpm run environment:registry` plus
`packages/contracts/test/browser-auth.test.ts` tell you if anything else still believes the old one.

`api.platfolio.dev` and `auth.platfolio.dev` are the API and identity hosts and are a different fact -- the UI is
a **third** host, and as of this writing it is a host nothing here serves or has verified: no DNS record, no
Railway domain, no certificate, and no UI service in `compose.yaml`. The configuration above is correct, not
exercised. Whether the page becomes a fourth platform inside this plan (dogfooding it, the way `identity` is
hosted) or a static host outside it is an open decision for the maintainer, not something this file may imply.

Deliberately **not** duplicated: a second Keycloak for staging. The identity provider does not need a
development instance (`mode: hosted` says so, D51), so staging borrows the production deployment and gets its
own realm, its own clients, its own users and its own credentials. What a staging token asserts is scoped to
`platfolio-staging`, and production refuses it on audience *and* issuer -- the reverse holds too, which is the
isolation the shared host does not have to provide.

The local development stack keeps its own Keycloak container, and that is not a contradiction: it is the offline
test double (D49), not a deployed environment.

The hosted Keycloak's master realm holds exactly one admin — the bootstrap account, still flagged
`is_temporary_admin=true` — and the maintainer's answer of 2026-11-15 was to leave it in place for now. The
procedure for changing that, the stopped-nodes recovery if access is ever lost, and the credential rules that
apply while doing either are **not** restated here: they are the runbook in
[05 § Rotating the temporary Keycloak admin](design/05-identity.md#rotating-the-temporary-keycloak-admin-runbook).
One thing, one home (and the DNS/origin state both realms carry is recorded there too).

## Releases and credentials are operations, not console work

### Official hub and private spoke release

1. Open a feature PR against `staging`. The Image workflow builds and smoke-tests the API, site, and
   themed Keycloak containers. For browser testing of a reviewed branch, dispatch Image with
   `deploy_preview` selected. Preview uses its own hub project, DNS, and identity and skips spoke launch.
   When a staging merge produces no Image run, dispatch Image on the `staging` branch with only
   `deploy_staging` selected. It builds that commit and uses the same staging environment and
   deployment settings as an automatic run.
2. Merge the verified PR to `staging`. Image publishes the exact branch push candidate and passes it
   to the shared hub deploy job. Check its public origins and sign in through the staging UI. Verify a
   pinned spoke launch or update before deciding whether to release.
3. Prepare the release PR from `staging` to `main` for the maintainer. After the merge, wait for both
   **Production** and **Image** to pass on the exact `main` commit. The maintainer cuts the bare stable
   tag on that commit. An approved stable tag deploys the existing `main` candidate by digest through
   the same hub job. The tag run validates the prior successful checks for that commit and records
   provenance. Prerelease tags also record provenance. GitHub Release publication is separate.
4. Use the production hub UI to launch a private Platfolio into the authorized workspace. Select
   **Production**, finish first sign-in and SMTP setup, initialize OpenBao under that installation's
   custody, then verify enrollment and deployment of a pinned catalog release. Record the hub commit,
   package revision, spoke environment, app release pin, and browser evidence before closing acceptance.

| CI target | GitHub environment | Railway project and environment | Repository variable |
| --- | --- | --- | --- |
| Staging | `staging-hub` | `platfolio-hub` / `staging` | `PLATFOLIO_HUB_DEPLOY_ENABLED` |
| Preview | `preview-hub` | `platfolio-hub-preview` / `staging` | `PLATFOLIO_HUB_PREVIEW_DEPLOY_ENABLED` |
| Production | `production-hub` | `platfolio-hub-production` / `production` | `PLATFOLIO_HUB_PRODUCTION_DEPLOY_ENABLED` |

Set each repository variable to `true` after configuring its GitHub environment. Protect
`production-hub` for stable tags and require maintainer approval for `preview-hub` before it can run
reviewed feature branches. Give each target its own Railway project, data and Keycloak issuer. Create
these environment variables and secrets before enabling deployment.

- Variables `RAILWAY_WORKSPACE_ID`, `PLATFOLIO_HUB_SITE_HOST`, `PLATFOLIO_HUB_API_HOST`,
  `PLATFOLIO_HUB_AUTH_HOST`, and `PLATFOLIO_INSTALL_OWNER_EMAIL`.
- Secrets `RAILWAY_TOKEN`, `PLATFOLIO_INSTALL_OWNER_PASSWORD`, and `KC_BOOTSTRAP_ADMIN_PASSWORD`.
  Staging and production can use the repository's existing Railway workspace grant when both projects
  belong to that workspace. Use independently generated bootstrap passwords and keep them in the
  operator's credential store.
- Preview uses `PLATFOLIO_PREVIEW_RAILWAY_TOKEN` in its GitHub environment. Each deploy job reads its
  own environment secrets and passes them to the shared deployment action.
- Production launcher variables `PLATFOLIO_RAILWAY_INSTALL_TEMPLATE` and `PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT`.
  Register the client against the production API's `/api/v1/hosting/installation-authorization/callback`.
  CI renders the image-only installer and embeds its digest. The hub creates its first-sign-in bootstrap
  key on the first apply and preserves it on later releases. Leave both launcher variables unset in preview.

For a new hub, copy the records from **Hub DNS** in the deploy summary or the `hub-dns-<target>-<attempt>`
artifact. Add each record in the zone listed, including the ownership TXT records. Use the relative name
when the DNS console appends the zone, or the full name if requested. A root CNAME needs CNAME flattening
or a dynamic ALIAS at the DNS provider. Re-run the same deploy after DNS and HTTPS are ready. The deploy
verifies both public build commits, the API's readiness and release tag, and Keycloak's exact issuer.
Initialize and unseal the hub's OpenBao under operator custody before onboarding.
[Railway custom-domain instructions](https://docs.railway.com/networking/domains/working-with-domains)

### Candidate inspection

For a first-party release candidate, use the `release-candidate-<attempt>` artifact from a successful
**Image** workflow run. It records the full source commit, run and attempt, and the registry digest of each
image the run published. Hosted candidates now contain `api`, `site`, and the themed `identity` image. The commit tag accompanies the
digest because Railway requires `image:tag@digest`.
Check out that commit with a clean tracked tree, then run
`pnpm run platform:plan --candidate=/path/to/release-candidate.json`. The planner reads the recorded image
references directly and prints the resulting plan hash. Keep the candidate manifest and its images for as long
as that candidate needs to be replayed. The legacy API-only overlay cannot supply a full hosted plan.

For a tagged release, fetch the tag and pass `--release-tag=<semver>` to both the candidate apply and
the hosted smoke. The planner checks that the tag points to the candidate's exact source commit before it
adds the tag to the runtime configuration. The image digests stay the same. `GET /version` reports that
tag as `version`, or `null` for an untagged candidate. The `commit` field identifies either build.

The site builds from the public production configuration in `compose.yaml`. Caddy serves the static artifact
behind Railway's HTTPS proxy. On startup, the container renders the environment's public endpoint overlay
before serving any request. The staged site uses `preview.platfolio.dev`, the staging API, and the staging
Keycloak realm, all from the same composition. Registry pull access and DNS must be in place before running a
hosted smoke check.

Render only staging with `pnpm run platform:plan --candidate=/path/to/release-candidate.json --environment=staging`.
Add `--apply` to that command when the staging deployment is authorized. The resulting plan includes the
staging domains and excludes production.

With the candidate already deployed and a staging smoke account supplied through `KC_PKCE_USER` and
`KC_USER_PASSWORD`, run `pnpm run platform:plan --candidate=/path/to/release-candidate.json --verify-candidate=staging`.
Supply the Railway workspace and credential through `RAILWAY_WORKSPACE_ID` and `RAILWAY_TOKEN`. The check
reads the provider's image references and live status, confirms the commit on both hosts, and completes a
PKCE authorization-code exchange and authenticated API request. It exercises the sign-in protocol with HTTP
requests. The shell's browser hydration and accessibility checks are separate.

A platform's build reports its own artifact; nobody types a digest, and nobody types a credential:

```
POST /api/v1/instances/{id}/artifacts       { service, image, digest }   -> 201   (D54)
PUT  /api/v1/instances/{id}/secrets/{NAME}  { service, environment, value } -> 204 (D53)
GET  /api/v1/instances/{id}/secrets?environment=production&service=api    -> presence (D53)
```

Three things an operator should expect from these:

- **A build with no artifact is a pipeline that has not run.** `platform:plan` / `plan/from-repository` refuses
  with the service named and the operation to call. It is not a schema error and will not be reported as one.
  Third-party images (`image:` without `build:`) still require a digest in the document -- nobody's pipeline
  compiles them, so there is nothing to report.
- **A secret read cannot return a secret.** `GET …/secrets` answers `set | missing | unverifiable`. The provider
  redacts values on read (measured: `{ value: null }` even moments after a write), so presence is the strongest
  available claim; `unverifiable` is returned rather than `missing` when the instance has not been applied,
  because "absent" about a project we never touched is a guess.
- **Platfolio's own credentials go through the same door.** `PLATFOLIO_GITHUB_APP_ID`,
  `PLATFOLIO_GITHUB_INSTALLATION_ID` and `PLATFOLIO_GITHUB_PRIVATE_KEY` are declared *by name* in
  `compose.yaml` and delivered via `PUT …/secrets/{name}` into our own Railway project -- the composition
  refuses to apply while they are absent, which is the design working, not a blocker to route around.

`environment.yaml` is the authoritative list of variable names and their custody class (D52); `pnpm run
environment:registry` fails if code reads a variable the registry does not declare, or the registry declares
one nothing reads.

## The templates are repositories, and this repository reads them

There is no bundled copy of a template in this tree, and there is no publisher. `templates/` was deleted
(maintainer's ruling, 2026-11-14; D60) and the three published repositories are the source of truth:

| Template | Repository | Shape |
| --- | --- | --- |
| `starter-web` | `fractalsynapse/platfolio-starter-web` | `kind: web`, `mode: development` -- public UI + JSON API, managed Postgres |
| `starter-worker` | `fractalsynapse/platfolio-starter-worker` | `kind: worker`, `mode: development` -- no inbound host, retained volume |
| `shared-identity` | `fractalsynapse/platfolio-shared-identity` | `kind: web`, `mode: hosted` -- stock Keycloak, `provides: identity` |

Platfolio consumes them the way it consumes a tenant's platform: through the source-control seam (D22), at a
ref, one file at a time. `packages/manifest/src/template-catalog.ts` holds the name→repository mapping and the
file list per template; `packages/manifest/test/templates.test.ts` reads each repository with `GitScm` -- the
same `git` driver `POST …/instances/{id}/plan/from-repository` uses -- parses and validates it, builds a plan
from it, and checks its registry against it. That is the double win the ruling asked for: platfolio's own
parsing is exercised, and the scaffolds people actually fork are exercised, on every run.

**These repositories are public and open source, and reading them needs no credential -- that is a requirement,
not a convenience.** The three were found to be *private* while this change was being made (anonymous fetch →
`401` → `GitScm` reports `kind=forbidden`), which is why the ruling was carried out rather than documented:
visibility was set to public, then re-verified anonymously, with a full-history secret scan first. If the
acceptance test ever needs a token, that is a finding about the repositories, not a configuration option. And
because a public repository is a forkable one, the prose inside it -- `README.md`, `environment.yaml` -- is the
tenant-facing contract in the strongest sense: `APP_SESSION_KEY` and `KEYCLOAK_ADMIN_PASSWORD` were both shipped
into public artifacts while nothing read them.

### Commands that no longer exist, and why

`pnpm run templates:publish` and `pnpm run templates:check` are gone, together with
`scripts/publish-templates.ts`, `scripts/check-template-publication.ts` and
`scripts/template-manifest.ts`. **The parity gate is deleted because its subject is gone, not because drift was
accepted**: it existed only to compare a bundled copy against a published copy, and with one copy there is
nothing to keep in step. Nothing in this repository now claims those repositories match anything here, because
nothing here is the thing they are supposed to match. What replaced the check is stronger in the way that
matters -- the old gate compared bytes; the acceptance test asks whether platfolio can actually *parse,
validate and host* what a tenant forks, which is the question a fork cares about.

Two properties of the deleted arrangement are worth keeping as rules rather than as history:

- **A published template is never mirror-deleted or force-pushed by us.** A fork adds files (its own Dockerfile,
  CI, README) and a publisher that deleted "anything not in the source" would eat a tenant's work. Nothing here
  writes to those repositories any more, so the rule holds by construction -- and the retirement list that
  encoded it (`RETIRED_PATHS`) went with the publisher, because a declared retirement is only meaningful
  beside a publisher that could forget it.
- **A check that cannot run must not look like a check that passed.** The old `check-project.ts` carried an
  "offline half" of publication integrity precisely because `templates:check` needed credentials and network.
  The new gates keep that discipline in the opposite direction: the networked acceptance test **fails with the
  driver's reason when a repository cannot be read** -- it never skips -- and the offline gate now asserts what
  it can still see (our own registry exists and declares rows; no `.platfolio/` path returns; no code or
  configuration reaches for a bundled `templates/` path). Verified by falsification, not by hope: pointing the
  catalog at a ref that does not exist, at a repository that does not exist, and naming a source file the
  published repository does not have each turn the named tests red with a different reason, and removing the
  template's own source from the scan set turns the orphan-obligation rule red.

Changing a template means editing its repository (and, if it is a new template, adding one catalog entry).
`docs/design/03` describes what a template's `compose.yaml` must declare; the published repositories are the
reference implementations of it.

## The environment registry: one file per platform, at its root

`environment.yaml` is both the **central registry** (D52) and, for a platform, its **obligations** (D33): custody,
environments, defaults, and the wiring a deploy resolves. There used to be a second file —
`.platfolio/environment.yaml` — with its own schema describing the same variables. It is gone, because two
documents describing one fact drift, and because the registry used to *scan* the inventory for names: excluding
it and re-running lost nothing, which meant the "source" was a copy.

| Field | Meaning |
| --- | --- |
| `name` | the variable. **One row per name** — a second definition is a second custody claim, and parse order decides which wins |
| `kind` | `value` / `secret` are obligations an operator supplies or defaults; `reference` / `output` are wiring the platform resolves and **must never appear on a panel asking a tenant to type** (D33) |
| `secret` | the custody claim, not a guess: a name shaped like a credential is not proof, and `PLATFOLIO_DB_URL` carries a password in its userinfo (D4) |
| `environments` | `all` — the only legal spelling of the full set — or a subset of `development \| staging \| production` |
| `service` | which service reads it |
| `required` / `default` / `enum` / `rotate` | the obligation's shape. Wiring cannot be `required`, and a secret cannot carry a `default` |
| `database` / `output` / `from` | wiring targets: `database: app-db, output: DATABASE_URL`, or `from: identity#jwks` (D34) |
| `deployedTo` | where the value lives: `railway:shared-variable`, `railway:reference`, `ci:secret`, `local:compose-overlay`, `host:shell` … |
| `note` | provenance, or the judgement behind the row |

Each platform carries its own at its root: ours is this repository's `environment.yaml`, and each published
template carries one in its own repository (`fractalsynapse/platfolio-starter-web/environment.yaml` and its two
siblings, D60). A platform's registry is authoritative **for that platform** -- shared-identity's `KC_DB_URL` is
not a variable this control plane reads, and forcing it into our registry would recreate the duplication this
rule exists to prevent. That is not a motto but a scan-set boundary: `environment:registry` discovers names from
this repository's configuration only, so a template's variable cannot leak in the way `QUEUE_URL` once did
through a bundled overlay; and the templates' own registries are validated where they live, by
`packages/manifest/test/templates.test.ts` reading them through the seam.

`pnpm run environment:registry` (in `check`, so in `verify`) fails on:

- a variable referenced in configuration and **not declared**, and a declaration **nothing references**;
- a **duplicate name**, or the full environment set written any way but `all`;
- an obligation that contradicts itself: `kind: secret` with `secret: false`, a secret with a `default`, a
  `reference` with no `database`, wiring marked `required`, a `kind` outside the four;
- a platform registry that yields **no rows at all** — the vacuity guard. Three separate times this session a
  check passed because it was parsing nothing (`git cherry -q` printing nothing; a malformed appended inventory
  line producing zero entries; this function reading an old envelope name). A check that can pass by checking
  nothing is worse than none, because it advertises coverage;
- a secret with a **literal value** in a production-bearing file. A development overlay may hold a stand-in, and
  the test is structural — URL userinfo must be dev-shaped — because a whitelist of "obviously fake" strings is
  how a leak gets blessed.

Judgements live in the `HUMAN` table inside the script, not in the generated file: hand-edit the output and the
next `--emit` silently loses it. That is also where the 16 obligations moved with their notes, which is why they
survive regeneration.

Scope is deliberate. Prose, fixtures and spikes are excluded — an early pass applied a YAML-key regex to
TypeScript and filled the registry with the provider's deployment-status vocabulary (`PENDING`, `NEEDS_APPROVAL`).
And **no registry file is ever a discovery source**: a registry that feeds the derivation that produces it is a
loop, not a check.

## The environment registry (D52)

`environment.yaml` at the repository root is the authoritative list of every variable platfolio reads or
deploys:

```yaml
  - name: PLATFOLIO_GITHUB_PRIVATE_KEY
    secret: true                          # a custody claim, not a guess
    environments: [staging, production]   # development | staging | production, or all
    deployedTo: railway:shared-variable   # where the value actually lives
    note: "referenced by compose.yaml:69, apps/control-plane/src/index.ts:79"
```

`pnpm run environment:registry` (inside `pnpm run check`, so inside `verify`) fails on:

- a variable referenced in configuration and **not declared** -- including the ones that look harmless but carry
  credentials, which is why `DATABASE_URL` and `PLATFOLIO_DB_URL` are marked secret;
- a declaration **nothing references** any more, because a registry that accretes memorials stops being trusted;
- a variable **defined twice**, and the full environment set written any way except `environments: all` --
  `appliesTo` is retired, and so are `ci`, `test` and `local` as environment names. Those three were never
  environments: a laptop and a runner are both the development environment, and where a value lives is
  `deployedTo`'s claim (`ci:secret`, `local:compose-overlay`, `host:shell`). The old file spelled one meaning
  four ways, which is how a registry stops being searchable;
- a secret with a **literal value** in a production-bearing file (D4: commit the name, let the provider hold the
  value). A development overlay may hold a stand-in, and the rule is structural rather than a whitelist of
  friendly strings: any URL userinfo must be dev-shaped, because a whitelist is how a leak gets blessed;
- a secret whose `deployedTo` names no location that could hold it.

Regenerating the skeleton (`tsx scripts/check-environment-registry.ts --emit`) is safe only because the
judgement calls live in that script's `HUMAN` table, not in the file: hand-edit the output and the next
`--emit` silently loses it.

Scope is deliberate. Prose, fixtures and spikes are excluded -- an early pass scanned TypeScript for YAML keys
and filled the registry with the provider's deployment-status vocabulary (`PENDING`, `NEEDS_APPROVAL`). A
registry that invents variables nobody can set is worse than none, because people stop reading it.

## Setting the control-plane endpoint (D47)

Two places ask where the control plane lives, and neither has a default any more:

- **`.github/workflows/platfolio-managed.yml`** reads `vars.PLATFOLIO_URL`. Set it per repository under
  Settings → Secrets and variables → Actions → Variables, value like `https://api.example.com`. A guard step
  fails the run naming that variable when it is unset, because an empty URL failing inside the action is a worse
  first error than a missing-configuration message.
- **`scripts/open-install-pr.ts`** takes `--url=` or `PLATFOLIO_URL`. No default: a committed one points every
  install PR at whoever wrote it.

`pnpm run check` rejects a generated Railway hostname anywhere in tracked files (`checkCommittedEndpoints`), so
the endpoint cannot return as source. Synthetic sentinels and the provider's `.up.railway.app` suffix logic are
allowed on purpose: the rule is about naming a deployment, not about the platform's vocabulary.

## Stripe Checkout on a local hub

Install the [Stripe CLI](https://docs.stripe.com/cli/install) and select a sandbox. Export
`PLATFOLIO_STRIPE_MODE=sandbox`, `PLATFOLIO_INSTALLATION_ROLE=hub`, and the sandbox
`PLATFOLIO_STRIPE_ACCOUNT`. Load `PLATFOLIO_STRIPE_KEY` from your sandbox secret store in
the same shell. Keep the key out of shell history. Use a dedicated sandbox for Stripe work.

```sh
export PLATFOLIO_STRIPE_WEBHOOK_SECRET="$(pnpm --silent run stripe:listen --print-secret)"
docker compose -f compose.yaml -f compose.dev.yaml up -d api site
pnpm run stripe:listen
```

The listener forwards Stripe's signed requests to the local hub on port 8082. Pass
`--port <port>` if the host publishes the API on another port. Keep the listener running
while completing Checkout with a [Stripe test card](https://docs.stripe.com/testing#cards).
For a release pilot, create an explicitly gated release offer and call the team-owner
checkout operation with a fresh request ID. Retry with the same request ID after a lost
response. The order status page reads the saved order after Stripe returns.
[Checkout operations](../apps/control-plane/openapi.yaml)

On the staging hub, configure `PLATFOLIO_STRIPE_MODE=sandbox` and an isolated Stripe
sandbox in the `staging-hub` CI environment. Use the staging API's HTTPS
`/api/v1/marketplace/payment-webhook` as a Stripe event destination. Set
`PLATFOLIO_STRIPE_ACCOUNT` as a variable, and set the Stripe key and destination signing
secret as environment secrets using the names in the [registry](../environment.yaml).
Subscribe to Checkout completion, asynchronous success and failure, expiry, charge refunds,
and refund creation, updates, and failures as listed by the [listener adapter](../apps/control-plane/src/stripe-checkout.ts).
The destination's signing secret is different from the local CLI listener secret.

For the production release, repeat the configuration with the live account and its
own HTTPS destination in `production-hub`, then explicitly select `live`. Preview leaves
Checkout disabled. When rotating existing credentials, update the hub API's preserved
variables in Railway as well as the corresponding CI environment secrets.

Signed deliveries are acknowledged after their event IDs are saved. The hub retries failed
read-back and fulfillment from Postgres. A purchasing team owner can also click **Check
payment** on the authenticated order status page. If a lost response lasts beyond Stripe's
idempotency window and Checkout cannot be recovered, investigate the provider record before
restarting the purchase. See [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests).

### Development subscription sandbox

The recurring program is opt-in for the staging hub. Use Stripe sandbox monthly USD prices
with automatic card collection, no prorations, and no discounted or prorated initial charge.
Set `PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS` in `staging-hub` after 4C acceptance. Its
JSON contains the project's ID and a list of reviewed price versions. For example, the
following IDs and terms are illustrative.

```json
{
  "projectId": "platfolio",
  "prices": [
    {
      "stripePriceId": "price_Example",
      "plan": {
        "id": "credits-20-v1",
        "title": "20 priority credits",
        "currency": "USD",
        "amountMinor": 1000,
        "monthlyCredits": 20
      }
    }
  ]
}
```

Use a new plan ID and Stripe Price when the amount or capacity changes. Paid invoices retain
the accepted terms even if the plan is later removed from the selection list. Add
`invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, and
`customer.subscription.deleted` to the existing sandbox event destination. The sandbox key
also needs read access for Prices, Invoices, and Invoice Payments and write access for
Subscriptions. Exercise one calendar month in the sandbox, including replay and full refund,
before offering the program publicly.

To rehearse voting before the calendar turns, add `testClockTeamId` to the staging
program's JSON with the ID of one dedicated sandbox team. Grant the staging Stripe key
Test Clocks read access and start a simulation on that team's existing subscription.
The team owner's balance and ballot use the time
from that subscription's ready test clock and the corresponding paid invoice. The
public ranking and all other voters follow the hub's UTC calendar. Withdraw rehearsal
votes through the voting form before turning off the simulation or removing the setting.
[Stripe simulation guide](https://docs.stripe.com/billing/testing#simulate-subscriptions)

### Platfolio feedback pilot

Configure feedback on one environment pair at a time. Use the existing `fractalsynapse`
team on the hub and the maintainer spoke. In each API service, set `PLATFOLIO_SUPPORT_PROJECT`
to the same project configuration. Its `id` is `platfolio`, its `title` is `Platfolio`,
and its `team` is the local maintainer team slug. Set `hubOrigin`, `hubApiOrigin`, and
`intakeOrigin` to the exact hub site, hub API, and spoke site origins. Include the hub
and spoke site origins in `allowedOrigins`. Add a Starter Web origin only when it
will embed the iframe.

The operator stores one random 32-byte base64url publisher key in the spoke API's secret
configuration. Set `PLATFOLIO_SUPPORT_PUBLISHER` to that key on the spoke and to its
lowercase SHA-256 digest on the hub. The spoke site also needs `PLATFOLIO_SUPPORT_PROJECT`
so its runtime can generate the iframe's allowed ancestor policy. The site receives the
project configuration only. Migration 037 adds the feedback tables without changing
existing acquisitions or pin tables.

Open the hub team's Connections page to copy the iframe markup. Open the maintainer
team's Connections page on the spoke for the private support inbox. Verify a report,
clarification and reply, and approved proposal through the UI before adding more origins.
To turn off the pilot, remove both support settings from the API services and remove
the project setting from the spoke site. Keep the database migration applied so the
maintainer retains existing reports for a later restart.

#### Hosted support worker

Enable the worker only on the publisher spoke. Install a GitHub App with Issues read and
write on the selected repository. Apply migration 040 through the spoke API upgrade before
starting the worker. In Railway,
name the service `support-worker-<environment>` and use the `support-sha-<commit>` image
with its digest from the staging candidate's Image workflow summary. In-place updates preserve
this optional service when its pinned image comes from the spoke API image repository.
Attach a private volume at `/var/lib/platfolio/codex` for App Server credentials and connect
the worker to the spoke database. Give it a private address and a health check at `/healthz`.

Railway mounts the volume as root. Set `RAILWAY_RUN_UID=0` for the volume setup, then
drop privileges before starting the worker. Use this start command with the pinned image.
[Railway volume permissions](https://docs.railway.com/volumes#permissions)

```sh
sh -ec 'install -d -o node -g node -m 0700 /var/lib/platfolio/codex/workspace;
  chown node:node /var/lib/platfolio/codex; chmod 0700 /var/lib/platfolio/codex;
  exec setpriv --reuid=node --regid=node --clear-groups --no-new-privs node apps/control-plane/src/support-worker/index.ts'
```

Put `PLATFOLIO_SUPPORT_PROJECT`, `PLATFOLIO_SUPPORT_PUBLISHER`, and the worker's
database connection on the worker. Set `PLATFOLIO_SUPPORT_GITHUB` to JSON containing
the numeric `appId`, `installationId`, and `repositoryId`, plus the `repository`
name in `owner/name` form. Store its RSA PEM as `PLATFOLIO_SUPPORT_GITHUB_PRIVATE_KEY`
in the worker's infrastructure. Set the same scoped `PLATFOLIO_SUPPORT_WORKER_KEY`
on the worker and spoke API. Set `PLATFOLIO_SUPPORT_WORKER_URL` on the API to the
worker's private origin.

Setting `PLATFOLIO_SUPPORT_MODEL_CONTEXT=redacted-text` permits the worker to send
minimized feedback text and issue excerpts to the connected Codex account. It masks
common credential and address patterns. The original records, attachments, and identity
metadata remain on the spoke. Review the project data policy before enabling this setting.
Use `PLATFOLIO_SUPPORT_INSTRUCTIONS` for guidance in the initial Support definition and
`PLATFOLIO_SUPPORT_APPROVED_ANSWERS` for optional approved reply text by answer ID.

In the spoke team's Connections page, open **Support inbox** and select **Connect
Codex**. Complete the displayed device-code sign-in using your account. The worker
checks for work at startup and polls about once a minute. By default it retries an unchanged
input batch after ten minutes and admits up to three active runs. Run claims and outcomes are
stored in the spoke database. Each turn has a separate MCP catalog. The worker records issue
priorities and drafts changes to issue and PR templates for maintainer review.

Open **Support inbox → Agent configuration** to edit the YAML, see registered sources and
tools, or review recent outcomes. The owner-saved version takes precedence over the initial
`PLATFOLIO_AGENT_DEFINITIONS` YAML, which defaults to the built-in Support definition. Keep
credentials and private report contents out of definitions. List a narrower definition above a
general one if both should listen to the same source. An active input batch can belong to one
run at a time. A version conflict requires reloading the current settings before saving.

To add a bug triage agent, copy the existing Support definition in the editor and give the
copy a new ID. Use the `feedback` source with its `issue` filter and select the relevant read,
clarification, and draft tools from the catalog. Save the document and look for the new agent ID
in **Recent agent runs**. This uses the worker's existing build and Codex connection. Disabling a
definition prevents new runs. A running turn keeps its original definition and tool grant.

Verify two related reports produce one private draft before approval. Verify a question
appears in a third report, then reply and watch for a new draft. Approve the matching
draft's GitHub body and public proposal text and wait for worker reconciliation. The
hub shows the approved proposal and the spoke keeps the issue number and private history.
To check concurrency, queue four independent batches and inspect their run timestamps. Three
can overlap. The fourth starts once a slot is free and the worker checks for work again.
If publication has an uncertain outcome, the worker checks for the existing issue on
its next pass. Local Compose can run this service with the `support` profile.

#### Proposal voting and review

Apply migration 041 in both installations before using the voting and review screens.
On the hub, open **Feedback proposals**, sign in, allocate your personal monthly credit,
and select **Save votes**. Team owners can switch **Voting as** to a team with a paid
development budget and divide its available credits among proposals. Reallocation applies
as one change. The hub counts supporters by voting account or team. A refunded invoice
stops contributing to the ranking. The month rolls over at midnight UTC on its first day.

On the publisher spoke, open **Connections → Support inbox → Technical review queue**.
Open a proposal and record the decision, feasibility, cost, risk, and scope. The spoke checks
the current ranking against the reviewed snapshot before saving. Use the separate public
explanation field for any text you want to appear on the hub. The published update consists
of the decision, revision, and that explanation. Use **Retry publishing status** if the spoke
saved the review while the hub could not accept the update.

For staging acceptance, check that a personal vote moves the ranking, reallocate the vote,
and verify a paid team's contribution using a current sandbox budget. Confirm the same vote
totals and rank on the spoke. Save a review with identifiable private fixture notes and an
approved public explanation, then confirm the hub shows the decision and explanation.

Apply migration 042 on the hub and publisher spoke for feedback credits and delivery history.
Submit a report through the feedback iframe and open it under **Track my feedback**. Choose an
eligible account and reserve credits. The reservation shares the monthly budget with direct
votes. When the spoke links the report to a published proposal, the hub includes the credits
in the ranking and shows the feedback subtotal. Closing an unlinked report returns the credits.
Reservations expire at the end of the UTC month. A refunded invoice withdraws its credits from
the active ranking.

Accept the technical review and open **Implementation and release**. Record the related PR and
its staging candidate, including the commit, image digest, and CI evidence. Request changes to a
candidate or approve it. Each candidate and decision stays in the spoke’s history. When the
approved release workflow publishes a release, record its version, commit, digest, publication
evidence, and public notes. Keep the published digest alongside the staging digest so a production
build on `main` can be identified independently. The repository’s own workflow authorizes and
performs merges and releases.

For a staging rehearsal, configure `PLATFOLIO_SUPPORT_REHEARSAL=true` on the staging hub and
publisher spoke APIs. Record a **Staging rehearsal** using the approved staging commit and digest.
The flag defaults to disabled. Check that a staging candidate alone triggers no delivery notice.
The hub and feedback tracker label simulated publications as rehearsals. Delivery notices use
the recipient’s existing notification email preference and verified primary address. The spoke
keeps the feedback thread. A known linked hub account uses the hub’s notice for the same
milestone, even when it participated as both a submitter and a voter.

### Rehearse Stripe Connect seller settlement on staging

Follow the [4G pilot responsibilities](design/23-checkout-and-seller-settlement-phase-four.md#seller-and-marketplace-responsibilities).
Apply migration 043 to the staging hub. In its dedicated Stripe sandbox, prepare a US Accounts v2
Merchant with the full Dashboard, Stripe fee and loss responsibility, and USD card payments and
payouts. Set the staging environment variable `PLATFOLIO_STRIPE_CONNECT_PILOT` to the approved hub
team ID, connected account ID, and public HTTPS support URL in `teamId`, `account`, and `supportUrl`.
Use a restricted sandbox key with access to the connected account and onboarding links, Checkout,
payment and refund evidence, application fees and their refunds, balances, and payouts.

Register the connected-account event destination at `/api/v1/marketplace/connect-webhook` with its
own `PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET`. Subscribe to Checkout completion and expiry, the
refund lifecycle, and charge disputes. Keep the existing first-party webhook separate. For a local
hub, use `pnpm run stripe:listen --connect` and obtain its signing secret with `--print-secret`.
On the seller team's **Connections** page, open **Marketplace seller** and finish Stripe setup.
Publish a separate OCI maintenance offer with Stripe seller payments selected. Reconcile the buyer
order and the seller team's recent sales against the Stripe payout and fee records. Use a separate
order for refunds. Pausing new sales through the seller panel retains prior order and receipt history.
The [pilot acceptance](design/23-checkout-and-seller-settlement-phase-four.md#implementation-and-staging-evidence)
includes provider read-back and the original Starter Web `0.1.0` pin.

## Change workflow

- Track changes in an issue with **observable acceptance**. Read-only analysis or a documentation
  correction needs no branch.
- Work on an issue-linked branch fetched from `origin/staging`. Preserve existing edits. Never commit
  directly to `staging` or `main`.
- Record changed intent **before** changing behavior, in the canonical place for that kind of decision:
  accepted decisions go in [design/01 § Decision register](design/01-product-and-decisions.md);
  verified provider constraints go in
  [platfolio-feasibility.md](platfolio-feasibility.md); vendored-tree facts go in
  [vendor/CORDIS.md](../vendor/CORDIS.md). Link rather than duplicate.
- Commit coherent changes with a type, description and issue reference. Add a human-readable entry
  under `Unreleased` in [CHANGELOG.md](../CHANGELOG.md) for user- or developer-visible changes.
- Open a PR against `staging` stating problem, result, **evidence**, limitations, and a non-closing
  issue reference. Keep acceptance accurate and link the PR from the issue.
- Agents **may** integrate a change into `staging` when every applicable check passes and the review
  the change warrants has happened. `staging` is integration work, not a production boundary: merging a
  green, reviewed change there is part of doing the work, and does not need the maintainer's signature.
- Agents **may not** merge to `main`. `main` is the production boundary: a human performs that merge,
  unless the agent has been granted **express permission for that specific production release** — a
  standing instruction to keep working, a green pipeline, or a prior approval for a different release
  does not add up to that permission. Ask, and wait for an unambiguous yes.
- Agents do not publish: creating a GitHub Release, uploading installer or package artifacts, and any
  announcement are separate authorized actions reserved to the maintainer. The production workflow
  prepares and proves a release identity and deliberately stops short of publishing one.
- **Release tags are bare `<major>.<minor>.<patch>`** — `0.1.0`, `1.2.3-rc.1` (D19). The `v` prefix is
  retired: `production.yml` classifies every tag push and **fails** a `v1.2.3`-style attempt rather
  than quietly skipping it, so a mistyped release cannot look like a successful release.
- A tag may be cut **only** on a commit whose Production workflow run on `main` has already passed for
  that exact commit. `production.yml` enforces this on tag pushes, alongside a license check that now
  passes: the root `LICENSE` (Apache-2.0, decision D18) must be present in the tagged tree — note it
  reaches `main` only with the next production integration.
- After an authorized merge, delete only the task-owned branch after verifying its merge commit,
  unchanged branch head, absence of other open PRs or retained work, and worktree use. Preserve
  `staging`, `main` and unrelated branches. Record any retention reason instead of discarding work.

## Branching and gating

Every tier also runs `graphql:check`: each GraphQL document in the provider and the live-runner script
is validated against a committed introspection snapshot (`packages/contracts/railway-graphql-schema.json`, refreshable with
`scripts/refresh-railway-schema.ts`). This exists because Railway's API answers *unknown fields* with a
validation error at runtime and *unknown payloads* with `status: applied` — so both classes of mistake are
invisible until a tenant's apply fails or silently succeeds. The check is negative-tested against the four
bugs it was written for (invented root field, guessed input type name, missing sub-selection, wrong argument
name).

`staging` accumulates integrated work; `main` carries what has been released. Each kind of change is
gated by a workflow under `.github/workflows/`, and all three run the same shared checks from
`scripts/check-project.ts` rather than three private copies of the logic:

| Workflow | Triggers | Adds beyond the tier below it |
| --- | --- | --- |
| **Development** | pushes to feature branches; PRs targeting `staging` | documentation links/anchors and skill metadata; vendored-tree `verify`; type-check of repo tooling; upstream drift reported as a notice, never a failure |
| **Integration** | pushes to `staging`; PRs targeting `main` | the E9 kernel experiment with its locked dependencies, plus an assertion that CI ran without `--expose-internals` |
| **Production** | pushes to `main`; every tag push, classified — release jobs run only for bare semver tags (D19) | on tags: the prior-passing-production-run requirement and the license requirement, then release-notes and checksum provenance as an artifact — and no publication |

Hosted results are the evidence for integration and release decisions. A check that has never run on
the hosted runner is reported as unverified rather than assumed to work, and no tier's green status
substitutes for the review a change actually needs.

Authority to merge is defined by this file. The inherited
[release-workflow skill](../.agents/skills/release-workflow/SKILL.md) deliberately carries no branch,
approval or publication policy of its own — it reads the project's policy first — so these rules belong
here and that skill stays byte-identical to the starter it came from.

## Checks by kind of change

Use the narrowest set that actually covers the claim, and report each as passed, failed, skipped,
unavailable or not applicable. Do not infer acceptance from a check that does not cover it.

| Change touches | Required evidence |
| --- | --- |
| Design documents only | Prose and reference review; every local link and anchor resolves; claims distinguish verified / unverified / proposed |
| Anything under `vendor/` | `npx -y tsx scripts/vendor-cordis.ts verify` must pass, and `check` must be reported. Local edits exist only as `vendor/patches/*.patch` |
| Capability seams / `packages/contracts` (once created) | The seam's **conformance suite** against every implementation plus the test double; contracts-diff gate classifies the version bump; no framework import outside `packages/kernel` |
| Manifest schema or renderers | Schema validation, secret-name lint, domain-conflict check, `railway config plan` against a scratch project, compose bring-up smoke test ([platform-manifest skill](../.agents/skills/platform-manifest/SKILL.md)) |
| UI: components, layouts, page documents, signals, drafts, freshness | The six rules in [docs/ui-architecture.md](ui-architecture.md) via the [ui-architecture skill](../.agents/skills/ui-architecture/SKILL.md); `spec:check`, `api:check`, `api:types:check` and the page-schema suite green; then the gates in [11 §9](design/11-ui-components-and-page-model.md#9-the-conformance-checklist) that cover code actually in the tree. A gate whose package does not exist is reported *not run*, never passed |
| Control-plane, provisioning, identity, billing or execution-plane behavior | [tenant-safety-check skill](../.agents/skills/tenant-safety-check/SKILL.md) run and reported; cross-tenant authorization tests; zero-secret path audit including logs and error payloads |
| UI components, layouts, page documents, signals, drafts or freshness | The six rules in [ui-architecture.md](ui-architecture.md) via the [ui-architecture skill](../.agents/skills/ui-architecture/SKILL.md); `spec:check`, `api:check`, `api:types:check` and the page-schema suite green; then [11 §9's gates](design/11-ui-components-and-page-model.md#9-the-conformance-checklist) that cover code actually in the tree — a gate whose package does not exist is reported *not run*, never passed |
| Database schema | Forward-only migration test from the previous revision, plus the documented rollback story |
| Milestone 0 experiments | A record under `spikes/` with configuration, observed results, limits, and how to re-run it; a spike is not acceptance for a product capability |
| Vendored framework upgrade | `plan --to <ref>` report reviewed (especially boundary files), then `apply`, `verify`, and the conformance suites |
| `.github/workflows/**` or `scripts/check-project.ts` | Local run of every command the workflow invokes **and** the resulting hosted run on the PR and on `staging`; the workflow YAML parses; permissions blocks are the narrowest that work. Syntax alone is not evidence a workflow runs |

Environment notes for the current machine, not project requirements: Node is built without TypeScript
support so `.ts` tooling runs via `tsx`; `npm` needs `npm_config_cache` pointed inside the workspace.

The Node **version** is no longer one of those notes, and it is not spelled out in the workflows either:
`.nvmrc` holds `22.22.1` — the runtime this suite was measured green on — every `actions/setup-node` step reads
that file through `node-version-file`, and `scripts/check-project.ts` refuses a workflow that names a
`node-version` of its own or a `.nvmrc` that carries anything but an exact `X.Y.Z`. Why that version and not the
one Astro 7 asks for (`>=22.23.4`), and what accepting Astro 6.4.8 costs, is
[01 § D66](design/01-product-and-decisions.md): the runtime is an environment, not a repository, and a change
made in here cannot verify a Node it cannot run.

## Experimental work

An authorized experiment answers a bounded question in isolated state — `spikes/` for code,
`.research/` (gitignored) for retrieved evidence. Record configuration, versions and limits so the
result is reproducible or falsifiable. Retaining experimental work as product requires the applicable
acceptance and review above; a green spike does not establish delivery.

## If `pnpm run <script>` fails before running anything

A sandboxed or shared home can make pnpm's own version manager unwritable, and every wrapped command then
dies with the same message regardless of which script you asked for:

> `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK: lock the package-manager engine store … Read-only file system`

That is not a failing gate. Each check is a plain `tsx` script and runs directly, which is what `verify`
sequences:

```
npx -y tsx scripts/check-lockfile.ts          # lock:check
npx -y tsx scripts/check-project.ts           # check
npx -y tsx scripts/vendor-cordis.ts verify    # vendor:verify   (note: vendor-cordis, not check-vendor)
npx -y tsx scripts/check-graphql-schema.ts    # graphql:check
npx -y tsx scripts/check-api.ts               # api:check
npx -y tsx scripts/gen-api-spec.ts --check    # spec:check   (write with --write; see spec:gen)
npx -y tsx scripts/bundle-action.ts --check   # action:check
npx -y tsc --noEmit -p tsconfig.json          # typecheck
npx -y tsx --test --test-concurrency=1 packages/*/test/*.test.ts apps/*/test/*.test.ts
npx -y tsx scripts/check-contracts.ts         # contracts:check
```

`--test-concurrency=1` belongs to the `test` script and to the line above, and it is not a performance dial. Two
suites edit tracked source to prove the gates can bite, and a third suite that merely *imports* one of those files
can be evaluated while the mutation is in flight -- which no waiting inside a test can prevent, because the import
graph is built before the test body runs.
[packages/ui/test/mutation-sandbox.ts](../packages/ui/test/mutation-sandbox.ts) serialises the mutators and heals a
run that dies mid-mutation; [#263](https://github.com/fractalsynapse/platfolio/issues/263) is the change that would
let the flag go.

CI installs its own pnpm and is unaffected, so a locally unverifiable wrapper never excuses a merge: run the
scripts directly, or don't merge. Record which you did.

Two corrections to that, learned the hard way:

- **pnpm can work here** when all of its writable state is inside the workspace, which is what a lockfile update
  needs: `TMPDIR="$PWD/.tmp" npm_config_cache="$PWD/.cache/npm" npx -y pnpm@12.4.2 install --lockfile-only
  --store-dir "$PWD/.cache/pnpm-store"`. The failures were the read-only default store *and* my own wrong flag —
  `--lock-only` is not `--lockfile-only`, and pnpm's "did not run" is not a store problem.
- **Dead code cannot come back**: `noUnusedLocals` and `noUnusedParameters` are on in the root `tsconfig.json`,
  found after the sweep listed 29 dead declarations. An intentionally unused parameter is prefixed `_` — the
  convention the compiler honours, rather than a comment claiming the value is deliberate.

## Release policy

Integration into `staging` does not close an implementation issue. When a release is requested:

- Derive shipping changes from a pinned previous-release-to-candidate range; review each linked
  issue's **actual** acceptance — an empty checklist is not evidence — and flag partial
  implementations for maintainer decision rather than assuming they shipped.
- Prepare version and changelog updates on an issue branch with a `staging` PR. Only the maintainer
  approves and merges the release PR to `main`, and only they authorize publication. An agent may do
  that specific production merge only on express permission for that release.
  - **Review gates are waived for the agent's own PRs while the first implementation is being built**
    (D39). The agent merges to `staging` on green tests without waiting for a human and does not stop to
    ask. This is process easing for a platform with no tenants, not an architecture change: the install PR
    keeps its review shape because that is what a tenant will meet, and the two rules above still hold --
    a Production run gates a tag, and a release to `main` needs the maintainer's permission for that
    release. Revisit when the first real platform is hosted.
- **Cut no tag on a commit that has not passed the Production workflow on `main`.** `production.yml`
  enforces this and also requires a root license file (D18: present on `staging`, reaches `main` with
  the next production integration).
- **A release merge never deletes a branch.** On a `staging → main` PR the head branch *is* `staging`, so
  merging with branch deletion removes the long-lived integration branch — which happened while cutting
  `0.3.0` and had to be repaired by pushing the pre-merge head back. Delete task branches only, on PRs whose
  head is a task branch.
- Published tag identities are retained; corrections ship as a new version. Refresh candidate scope and
  checks when its sources change.
- Licences are already on `main` as of `0.2.0` (`LICENSE` Apache-2.0 and `vendor/cordis/LICENSE` MIT), so `production.yml`'s licence requirement is satisfied on both branches; nothing in a release is expected to touch either file.

A release that includes a new platform catalog entry must satisfy that platform's manifest CI gates;
  a release that changes a capability contract states the derived bump and why.
- `check-contracts.ts --update` **classifies** before writing: removals or renames are refused unless passed
  `--ack-breaking="<reason>"`, and the run prints the derived bump (`MAJOR` when anything was removed, `MINOR`
  when only added). Before this, `--update` wrote whatever the diff contained and exited 0, so a breaking
  removal and an additive line were indistinguishable in the log.
- platfolio code and documents are **licensed under Apache-2.0** (D18). `LICENSE` at the root is that
  grant: never edit, move, or replace it as a side effect of tooling work, and treat any change to it
  as a maintainer decision. `vendor/cordis/LICENSE` (MIT, © 2021–present Shigma) is a third party's
  notice and must travel unmodified with the vendored source.
- Because the grant is Apache-2.0 while the vendored tree is MIT, keep both files distinct and do not
  relicense `vendor/cordis` content — including in patches — and confirm the inherited scaffold skills
  need no attribution file: `fractalsynapse/scaffold` publishes no LICENSE of its own (verified 404 on
  2026-11-08), so no notice is owed for those files.

## Documentation currency

When a claim is superseded, mark it superseded with the date and reason instead of silently rewriting
history — that is how [platfolio-feasibility.md](platfolio-feasibility.md) records what E9 changed. If
a document starts describing the starter package again, it belongs in
[scaffold](https://github.com/fractalsynapse/scaffold), not here.
