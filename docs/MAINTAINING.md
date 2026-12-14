# Maintaining Platfolio

Use the [product design](design.md), [workflow guide](workflows.md), and
[route-based mockups](design/mockups/README.md) for the interface rebuild.
The [backend architecture](design/02-architecture.md) describes the retained services.

## Local Docker Compose

Install the pinned workspace dependencies and start the development overlay.

```sh
corepack enable
pnpm install --frozen-lockfile
docker compose -f compose.yaml -f compose.dev.yaml up --build --wait
```

| Service | Local address | First check |
| --- | --- | --- |
| API and MCP | `http://localhost:8082` | `/readyz` confirms identity and database readiness. `/api/v2/system` describes the installation. `/mcp` requires an audience-bound bearer credential. |
| Site | `http://localhost:5173` | Astro serves `/status` and `/version.json`. Page coverage is tracked in the [implementation checklist](checklist.md). |
| Keycloak | `http://localhost:8081` | Seed the local realm with `pnpm run identity:seed`. Configure the local login theme and account mail before running the browser tests. |
| Postgres | `127.0.0.1:5432` | Use the development database from the Compose overlay for local tests. |
| Mailpit | `http://localhost:8025` | The inbox shows local email. SMTP listens on port 1025. |

Use `docker compose -f compose.yaml -f compose.dev.yaml logs -f api` while
developing and `docker compose -f compose.yaml -f compose.dev.yaml down` to stop.
Restart `api` after backend source changes. The local Postgres volume persists
through shutdown.

Run `pnpm exec tsx scripts/check-local-gateways.ts http://localhost:8082 hub`
to check the product gateway and retained ingress together. For a private
Compose instance, use its API origin and pass `spoke` as the expected role.

To check the catalog through the same Compose instance, seed the local
Keycloak realm and insert the pinned public Starter Web fixture. Use the
project name shown by `docker compose ls`. The final argument is the
application schema and defaults to `platfolio`.

```sh
pnpm run identity:seed
pnpm run identity:theme --enable-self-service --enable-account-profile --local-mailpit
pnpm exec tsx scripts/seed-local-catalog.ts platfolio
pnpm exec tsx apps/mcp/test/local-catalog.acceptance.ts
pnpm exec playwright install chromium
pnpm run test:browser
```

The MCP acceptance registers a temporary client and scope on the local
issuer and removes them afterward. Playwright runs the public flows in
both themes at wide and compact browser widths. The hub registration test
opens the Mailpit verification message in a separate browser context.
Keycloak verifies the address before prompting for the first password.

### Rehearse a stateful app handover

Run from the Platfolio repository with a local Docker engine that supports host
networking, Playwright Chromium, and a Starter Web checkout containing the
approved recovery-probe source.

```sh
pnpm exec tsx packages/deployments/test/fixtures/stateful-handover.ts /path/to/platfolio-starter-web
```

The rehearsal pins the Starter Web image and saves a known record in PostgreSQL.
It writes and validates the reviewed Compose inputs on the destination. The destination
pulls the pinned image from the local registry.
It restores the database backup separately into a fresh Compose project with
new credentials. Both apps must report the same saved record and the
destination must run the reviewed image. Playwright signs in through separate
Keycloak realms and checks that the source session and callback cannot be
reused at the destination. Identity and database credentials are supplied
separately from the reviewed deployment inputs.
The fixture removes its two projects, volumes, local identity service, and
both loopback registries. It uses PostgreSQL's custom archive format for the local
transfer. [PostgreSQL backup and restore](https://www.postgresql.org/docs/17/app-pgdump.html) · [Keycloak realm import](https://www.keycloak.org/server/importExport)

### Rehearse private workspace launch

Run the local hub with seeded Keycloak and stop only its `site` service to
free port 5173. Use a separate `platfolio_p3_` database schema for this
rehearsal. The adapter presents a local consent page and interrupts the
first deployment after recording the project. It never calls Railway.

In the first shell, run the fixture gateway and consent page.

```sh
platfolio_fixture_dir=$(mktemp -d)
openssl rand -hex 32 > "$platfolio_fixture_dir/web-session-key"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
  -addext subjectAltName=IP:127.0.0.1 \
  -keyout "$platfolio_fixture_dir/key.pem" -out "$platfolio_fixture_dir/cert.pem"
PLATFOLIO_DB_URL=postgresql://postgres:platfolio-dev-only@127.0.0.1:5432/platfolio \
PLATFOLIO_DB_SCHEMA=platfolio_p3_browser_fixture PLATFOLIO_DB_MIGRATE=true \
PLATFOLIO_WEB_SESSION_KEY=$(cat "$platfolio_fixture_dir/web-session-key") \
  pnpm exec tsx apps/api/test/fixtures/workspace-launch.ts \
    "$platfolio_fixture_dir/cert.pem" "$platfolio_fixture_dir/key.pem"
```

In the second shell, set `platfolio_fixture_dir` to the directory from the
first shell and run the web gateway against the fixture API.

```sh
PLATFOLIO_INSTALLATION_ROLE=hub PLATFOLIO_SITE_ORIGIN=http://localhost:5173 \
PLATFOLIO_URL=http://127.0.0.1:37882 PLATFOLIO_IDENTITY_ISSUER=http://localhost:8081/realms/platfolio \
PLATFOLIO_WEB_SESSION_KEY=$(cat "$platfolio_fixture_dir/web-session-key") \
PLATFOLIO_WEB_CACHE_DIR=$(mktemp -d) \
  pnpm --filter @platfolio/web exec astro dev --host 127.0.0.1 --port 5173
```

Run the four Playwright theme and viewport cases. Afterward stop the two
fixture processes and restart the Compose `site` service.

```sh
PLAYWRIGHT_WORKSPACE_FIXTURE=1 pnpm exec playwright test \
  --config apps/web/test/playwright.config.ts --grep 'returns from Railway and resumes'
```

To rehearse an update, keep the first run's fixture database. Restart its
gateway with `next` after the TLS key argument, and keep the web gateway
running with the same schema. Run the update test across the same four
viewport and theme combinations.

```sh
PLAYWRIGHT_WORKSPACE_FIXTURE=update pnpm exec playwright test \
  --config apps/web/test/playwright.config.ts --grep 'update reviews both pins'
```

For workspace removal, start the fixture gateway with `removal` after the TLS
key argument and use a fresh disposable schema. The browser launches a fixture
workspace, reviews the exact project, and reconnects after an interrupted
removal reply. The existing operation confirms project absence on retry.

```sh
PLAYWRIGHT_WORKSPACE_FIXTURE=removal pnpm exec playwright test \
  --config apps/web/test/playwright.config.ts --grep 'a reviewed workspace removal returns'
```

For domain setup, keep the saved workspaces and restart the fixture gateway
to clear the temporary Railway grant. This checks the return to Domains,
review, attachment, provider DNS records, verification, removal, and the
unchanged workspace address and pin. The fixture reports DNS verification
and a TLS failure separately.

```sh
PLAYWRIGHT_WORKSPACE_FIXTURE=domains pnpm exec playwright test \
  --config apps/web/test/playwright.config.ts --grep 'workspace domains use the reviewed hostname'
```

For the successful sign-in path, restart the same fixture gateway with
`domain-sign-in` after the certificate and key arguments. Set
`PLAYWRIGHT_WORKSPACE_FIXTURE=domain-sign-in` in the same Playwright command.
The scoped provider double reports issued HTTPS and a matching workspace
endpoint, then distinguishes configured sign-in from a reported callback.
The separate private owner setup rehearsal exercises the actual Keycloak
callback and revocation after restarting the existing realm.

To check the first-owner handoff on those same fixture workspaces, run the
case below once per fresh fixture schema. It verifies the reveal in the
original browser and refusal in a second browser. The fixture reports the
temporary password as active and routes no requests to the private site.

```sh
PLAYWRIGHT_WORKSPACE_FIXTURE=bootstrap pnpm exec playwright test \
  --config apps/web/test/playwright.config.ts --grep 'first sign-in shows the temporary password'
```

### Rehearse private owner setup

Run the isolated spoke with Docker Compose, OpenSSL, and Playwright Chromium
installed. The fixture starts local PostgreSQL, Keycloak, Mailpit with
STARTTLS, a private OCI registry, and OpenBao with a freshly generated static seal key. It uses
loopback ports and sends email to Mailpit. It cleans up its own services
and volumes and prints the private local directory containing evidence.

`Product acceptance (Compose)` reports the failed fixture phase in GitHub
Actions. Browser failures also include the source location when Playwright
provides it, the result status, and the elapsed time. The annotation excludes
assertion contents and browser attachments. [GitHub Actions annotations](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#setting-an-error-message)

```sh
pnpm exec tsx apps/api/test/fixtures/private-setup.ts
```

Pass `--shared-identity` to stop after browser verification of provider setup,
retirement, and successor preparation. Provider setup uses the real Keycloak
service and the spoke's OpenBao. The fixture routes the approved test issuer to
the Keycloak container over loopback. The browser checks that a rejected update
preserves the working credential. The fixture supplies retirement and successor
verdicts. The local identity successor smoke checks those verdicts with Keycloak
and Starter Web.

For the current provider worker and its real credential storage, run
`pnpm exec tsx scripts/smoke-shared-identity.ts /path/to/platfolio-starter-web`
against a clean checkout of the Starter Web app-access candidate. The rehearsal interrupts the Vault write,
retries the same client placement, and restarts the Vault and worker with the hub
unreachable. It then cold-pulls the same image, signs in through Keycloak, and
verifies client revocation. The local app receives the sealed credential through
the fixture. [Product gateway acceptance](../apps/api/test/shared-service-bridge.test.ts)
exercises the separate request, approval, and delivery path over HTTP and MCP.
The same command uses a second Keycloak client to verify invitation and
revocation through the worker's app-access
authority. The fixture maps the approved HTTPS address to the local app and
checks the running image through Docker. The worker reads the credential from
OpenBao and the app persists grants in PostgreSQL.

Pass `--hub-federation` to run the Sign-in administration and linked account
checks with two local Keycloak instances. The owner enables sign-in through the
spoke HTTP API, and the installation grant reaches the hub registration
endpoint. The hub Keycloak uses a test-only TLS certificate. The spoke verifies
the same client on retry, and the hub refuses an unverified environment or a
different origin. Chromium sends the managed client's exact callback to a
loopback HTTPS listener. The same spoke API exchanges the code with Keycloak
and verifies denial before linking, access after linking, MCP denial, and
revocation after unlinking. The browser stops the hub issuer and verifies local
password sign-in on the spoke.

Pass `--with-hub-federation` to continue through the full private spoke journey
in the same Compose project. It exercises shared-service discovery, approval and
retirement, app deployment, offline restore, and a registry cold pull after
the marketplace hub and registry stop. **Product acceptance (Compose)** runs
this mode before the catalog tests. The host-side Astro process writes its
generated files before the catalog container mounts the same checkout.
The separate PostgreSQL gateway test checks automatic registration and retry
through the managed spoke registration seam. [Gateway acceptance](../apps/api/test/hub-federation.test.ts)

If the trace or registry copy fails with `ENOSPC`, check both `df -h /tmp`
and `df -i /tmp`. Set `TMPDIR` to a writable directory on a filesystem with
free space and inodes before rerunning the fixture.

The browser verifies the password change, failed and successful mail
configuration, account email delivery, and resuming vault recovery after
reload. It skips marketplace enrollment, resumes it from the workspace and
retries after an interrupted hub request. From the private team's Connections,
the browser rejects a token for the wrong Railway workspace and encrypts the
approved token to the worker. The rehearsal reviews disconnection, simulates
revocation in Railway, confirms the removal receipt, and reconnects the same
workspace. The vault retains one Railway grant version, and the rehearsal
checks that the previous version cannot be read. The PostgreSQL gateway and
worker tests separately exercise the existing OAuth flow.
It also registers a private GitHub App, returns to the same team, selects a
repository, and reviews disconnection. The worker verifies removal from GitHub
and retires the App key. The rehearsal checks that OpenBao cannot return the
original key version. Local fixtures supply the Railway and GitHub responses.
The rehearsal checks the local registry endpoint, reviews marketplace disconnection,
and verifies revocation on a separate local hub. A fresh hub authorization reconnects
the same spoke and the browser verifies it from private setup. The rehearsal then
disconnects that link for the offline check. With the hub shut down, it
sends a notification email and restarts OpenBao. The worker reads the original
secret using local credentials and still reports the revocation. The fixture
then stops registry storage and verifies that the worker reports degraded health.

The daily operations browser check also opens a recorded private worker deployment.
It exercises missing, overdue, and current processing reports, the owner’s check,
and the return to the same environment and pin. This UI case uses fixture reports.

Run the owner setup rehearsal with `PLAYWRIGHT_REGISTRY_MODE=existing` to
exercise a preconfigured OCI backend behind an authenticated TLS proxy. The
fixture uses curl to verify the backend rejects an anonymous client. In the
browser, the owner connects the existing registry for an exact image digest.
The worker verifies the manifest and blobs, and the registry page reopens the
saved scope from Vault. A failed credential change leaves the verified scope
available. The HTTPS routing fixture applies only to the local rehearsal.
A clean Docker client also pulls the pinned retained image through the spoke
gateway using a separate scoped key. [Distribution registry configuration](https://distribution.github.io/distribution/about/configuration/#htpasswd)

For an existing Docker Hub registry, enter `https://registry-1.docker.io`
as the registry origin and supply a credential scoped to pull the selected
repository. The spoke uses Docker Hub's token service and checks the exact
manifest and blobs before retaining the credential in its Vault.
[Docker Registry authentication](https://docs.docker.com/reference/api/registry/auth/)

Use `pnpm exec tsx apps/api/test/fixtures/private-setup.ts --app-removal` to rehearse
removing only Starter Web staging. The browser checks the approved target and
reviews the workloads and volumes before it approves. The isolated Railway
fixture schedules disk deletion, reports it pending, then reports the disk and
workloads gone. The browser checks the production release pin afterward. Run
the default owner setup rehearsal separately for promotion, rollback, and restore.
On Railway, queued volume deletion can take up to 48 hours. Check the saved
operation to confirm completion. [Railway volume deletion](https://docs.railway.com/volumes/reference#deletion-and-restoration)

### Rehearse whole-spoke recovery

Run the private owner fixture with `--whole-spoke` to exercise the offline Compose adapter. It
stops the original spoke after the hub is already unavailable, captures its five local storage
components, and restores into a separate Compose project. A new browser session verifies the
restored owner and application pin at the rehearsal address. The fixture checks the original
Vault value and cold-pulls the exact retained image from the restored registry.

```sh
pnpm exec tsx apps/api/test/fixtures/private-setup.ts --whole-spoke
```

For an operator-managed Compose spoke, supply the exact Compose definition and project. Stop the
spoke and its writers cleanly, then use `pnpm run spoke:recovery capture` with `--config`,
`--project`, `--workspace`, `--directory`, and `--key`. The directory is owner-only storage outside
the source workspace. The key file contains 32 random bytes and has owner-only permissions.
The command returns the point directory. Keep the separate key and the original runtime
configuration, including the Vault seal material, available to the owner.

The local recovery profile uses project-owned named volumes mounted by `main` at
`/var/lib/postgresql/data`, `identity` at `/opt/keycloak/data`, `openbao` at `/openbao/file`,
`registry` at `/var/lib/registry`, and `worker` at `/launch-state`.

Use `spoke:recovery verify` with the point directory, workspace ID, and key to check a saved copy
without connecting to its original Docker project. For `restore`, add the destination's Compose
definition and project name. Prepare a fresh project with `docker compose create` and the same runtime
images. Use `--worker-state` for a separately managed local worker directory. Stop that worker
before capture and supply an empty directory on restore. The adapter restores local Compose
volumes and reports additional writable mounts as gaps. App data on other projects and external
storage need their own recovery points. Start the recovered project with the original credential
settings and verify sign-in, Vault, and a cold pull before changing DNS. The source project stays
available for separately reviewed rollback. [Recovery package specification](../packages/workspaces/specs/recovery.yaml)

### Open the independent browser recovery runner

Start the runner on the owner’s machine when the hub or the original spoke is unavailable.
Prepare the separate Compose project with `docker compose create` using the saved runtime
images and settings. Leave all destination services stopped.

```sh
pnpm run spoke:recovery serve --workspace "$installation_id" --directory "$backup_root" \
  --key "$archive_key_file" --config "$target_config" --project "$target_project" \
  --recovered-origin "$rehearsal_origin"
```

For a separately managed worker, add `--worker-state` with an empty local directory. Open
the loopback address shown in the terminal and enter its one-time code. Review a point and
check the selected project, image IDs, and data coverage before approving the restore. If
the copy or destination changes, review it again. The progress page refreshes until it can
show the restore result. After successful storage recovery, start
the new workspace and verify owner sign-in, Vault access, and a retained image pull at the
rehearsal address before changing DNS. Close the runner from the terminal when finished.
The owner key remains on the machine running the command. [Recovery package specification](../packages/workspaces/specs/recovery.yaml)

To review a destination from the running spoke, add `--point`, `--signing-key`,
and `--output` to the same `serve` command. Use the verified restore point ID
and the same inventory output and key used for workspace backups. The runner
checks the encrypted copy and the empty Compose destination, then publishes a
signed preflight. In the spoke, open the restore point and select **Review
workspace restore**. Use the owner browser on the machine running the command.
The review opens that runner, where you enter the terminal code and approve
the exact copy and destination. Restart the runner and reopen the restore point
if its preflight expires or the destination changes.

### Show recovery copies in Administration

Create a separate Ed25519 signing key on the owner’s recovery runner. Keep it there with the
archive decryption key. Publish a signed inventory after capture or whenever you check the backup store.
The command opens and authenticates the archives for the selected installation. The inventory
contains point IDs, capture times, and counts of gaps or unverified copies.

```sh
umask 077
openssl genpkey -algorithm Ed25519 -out recovery-inventory.pem
openssl pkey -in recovery-inventory.pem -pubout -outform DER | openssl base64 -A
pnpm run spoke:recovery inventory --workspace "$installation_id" --directory "$backup_root" \
  --key "$archive_key_file" --signing-key recovery-inventory.pem --output "$inventory_path"
```

Set `PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY` on the spoke API to the base64 public key. Mount
the inventory directory read-only into that API and set `PLATFOLIO_RECOVERY_INVENTORY_PATH` to
the inventory file inside the mount. The API service account needs read access to the document.
Mount the directory so that an atomic replacement is visible to a running API. Open
**Administration → Backup and recovery** as the original local owner to read the results.
The page shows the last inventory verification and warns after 24 hours.

To schedule copies, give the API a dedicated writable policy directory through
`PLATFOLIO_RECOVERY_POLICY_DIR`. Give the external runner read access to that same directory.
Publish an inventory before enabling the policy. An empty signed inventory verifies the initial
storage connection before the runner creates its first copy. The owner can set cadence and
retention in **Backup and recovery → Edit backup policy**. The application reports backup
coverage when the runner supplies verified captures. An enabled policy also reports an overdue
capture when the latest copy falls outside the chosen cadence.

Run `spoke:recovery due` with the installation ID, `--policy-directory`, `--signing-key`, and
`--output` from the existing owner maintenance timer. It returns `due` or `not_due` without
touching Compose. On a due result, use the approved maintenance process to stop the Compose
project and any separately running worker. Call `spoke:recovery tick` with those same options
plus the capture arguments above. The runner checks cadence again, verifies the new copy, and
publishes a fresh inventory. Only expired authenticated copies for that workspace are removed,
after successful verification. Restart the source and its writers at the end of the maintenance
job even if capture fails. Run the timer outside the spoke so its stop step leaves the runner
alive. [Recovery package specification](../packages/workspaces/specs/recovery.yaml)

### Dispatch a source build from a spoke

Choose **Build from GitHub** on the app environment’s Configuration page.
The form starts with the saved Compose commit. To build newer code, enter
the full commit from the same repository. The spoke reads Compose at that
commit and requires its bytes to match the saved file. A changed Compose
definition needs a separate review before it can be used. The selected
commit must be the default branch head when the spoke dispatches the build.
The GitHub App needs Actions write on the selected repository. Approve the
updated permission in GitHub if the installation predates build dispatch.

Use this trigger and run name in the selected workflow, alongside its jobs.
Each job that builds or publishes must check that `github.sha` equals
`inputs.source_commit` before doing that work. The spoke independently checks
the run’s commit, workflow and attempt before showing the result.

```yaml
run-name: Platfolio build ${{ inputs.build_id }}
on:
  workflow_dispatch:
    inputs:
      build_id:
        required: true
        type: string
      source_commit:
        required: true
        type: string
```

Open the recorded GitHub run to inspect a failure. Retry checks for the same
run when GitHub did not confirm the request. A confirmed failure permits a new
run for the same commit. A successful run waits for verified image evidence.
[GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows?apiVersion=2026-03-10#create-a-workflow-dispatch-event)

The build can submit one image report to `POST /api/v2/worker/release-artifacts`
using a GitHub OIDC token. Grant `id-token: write` to the reporting job and
request the audience formed by the full spoke endpoint followed by `#` and
the value of `inputs.build_id`. The report uses `connectionId` set to `included`
and lists one digest per built Compose service. Use the path issued by the
included registry for that team’s `projects/<app-slug>/<service>` repository.
Replay the same request body and idempotency key if the response is lost.
Platfolio verifies the GitHub repository, workflow, commit and run before
recording the report. The worker then checks each manifest and blob by digest
through the included registry. Use **Verify images again** after resolving a
registry failure. The build evidence page lists the verified digests.
From Configuration, review the deployment to select these images for the
selected source commit. The worker verifies the approved images again before
provisioning and supplies a pull credential limited to their repositories and
digests. GitHub and the hub are outside this pull path.
[GitHub Actions OIDC claims](https://docs.github.com/en/actions/reference/security/oidc)

### Cold redeploy a verified environment

Open the deployment evidence and select **Review cold redeploy**. Confirm the
applied pin and services. A missing digest or changed provider deployment
blocks review. The worker checks the same placement again before redeploying
and keeps the existing environment configuration and volume attachments.
When Railway's response is uncertain, **Check redeploy** reads deployment
IDs and image digests for the same operation. It can verify the result
without submitting another deploy.
[Railway deployment actions](https://docs.railway.com/deployments/deployment-actions)

### Stage a newer acquired release

Acquire the candidate from the marketplace. Open the current staging deployment
evidence and choose it under **Stage an acquired release**. If the review asks
for a registry copy, open the acquisition, sync it to the spoke registry, and
open a fresh review. A matching image-only recipe keeps the existing staging
configuration and data. A changed hosting or data declaration needs its own
review. After approval, check deployment evidence for the exact staging digests
and new deployment IDs. **Check staging update** reads back an uncertain result
using the same operation. Open the production evidence to compare its pin.

For a source app that already runs in staging, build and verify the next
commit, then choose **Save and review staging update**. The review compares
the latest verified build and the observed staging pin. Apply keeps the
existing hosting recipe and attached data. When the worker cannot confirm a
submitted update, retry the saved operation to check the running deployment.

### Promote a verified deployment to production

Open the verified staging deployment and select **Review production promotion**.
Compare its image digests with the current production pin and resolve any
readiness blockers. Approval targets production separately. The worker checks
the same app and Railway project again and keeps the production configuration
and data attached. **Cancel promotion** is available while the operation is
queued. If the response is uncertain, **Check production promotion** inspects
the running deployment and health without issuing another deploy. The review
links back to the staging evidence and the earlier production deployment.

For a GitHub build, open its applied staging deployment after the spoke
verifies the build images in its registry. The review uses that build's
saved Compose commit and digests. It validates the existing production hosting
settings before allowing an image-only change. The production deployment keeps
the staging build as its source for a later cold redeploy.

### Browser session storage

The site calls the installation API over the private network for product data,
browser sessions, and domain sign-in verification. The API owns the PostgreSQL
connection and encrypts session records in the existing migration schema.
Railway generates the session key for each new hub and spoke. Keep the existing
key across image upgrades so active sessions remain readable. The hosted
upgrade removes the old site database reference after the new site is running.

Published development ports bind to loopback. The Compose files and
[environment registry](../environment.yaml) own runtime configuration. The
optional `support`, `vault`, and `artifacts` profiles live in `compose.dev.yaml`.
For local registry checks, select the `artifacts` profile and supply
`PLATFOLIO_ARTIFACT_KEY`, `PLATFOLIO_ARTIFACT_ORIGIN=http://127.0.0.1:19090`,
and `PLATFOLIO_ARTIFACT_BACKEND=http://artifact-backend:5000`. Set the local
installation role to `hub` when exercising marketplace behavior.

## Hosted verification costs

Run routine verification with local Compose and the CI test services. Use the named
staging hub and an existing approved spoke or app for checks that need Railway.
Provision a temporary hosted project only for an explicitly approved check. Remove
that project when the check ends and verify its removal and any retained storage.

## Operator identity memory

The hub and spoke identity image starts Keycloak with a 128 MiB initial Java heap
and a 1 GiB maximum. The setting applies even when the provider exposes a much
larger memory budget to the JVM. The Compose service has a 2 GiB limit so there is
room for native memory. Change `JAVA_OPTS_KC_HEAP` only when sizing a specific
installation for its measured load. After a restart, check discovery and sign in
with an existing local account. [Keycloak container memory](https://www.keycloak.org/server/containers#_specifying_different_memory_settings)

## Staging mail relay

Each installation uses one SMTP relay for Keycloak account mail and Platfolio
notifications. Port 465 uses implicit TLS. Other ports require STARTTLS.
Keep relay credentials in the installation and verify actual delivery before
accepting the mail workflow. [Mail setup design](workflows.md#complete-first-sign-in-mail-and-vault-readiness)

Hub CI creates the source secret before writing its Railway service reference.
It refreshes the reference on a new deployment without rotating the source key.
Railway can report a reference as configured while resolving it to an empty
value if it was first written before the source existed.
[Railway service references](https://docs.railway.com/variables#referencing-another-services-variable)

In a hosted hub or spoke, the installation mail bridge uses the same Keycloak relay
for both kinds of mail. The API and its own Keycloak realm use an installation-local
bridge key. Keycloak checks the recipient's verified address before Platfolio sends
a notification. The owner configures SMTP once in **Administration → Mail**.
Operators choose events and recipients in **Account → Notification preferences**.
For acceptance, confirm that the expected notification arrives at the selected
address. Relay status only confirms that the bridge accepts the key and the realm
has an SMTP host configured. [Notification rules](workflows.md#follow-health-notifications-and-activity)

## Official hub and private spoke release

CI builds immutable candidate images and tests the control plane, site container,
Keycloak, and workers. For the exact commit and image digests, use the
`release-candidate-<attempt>` artifact from the **Image** workflow. The hub uses
the same deploy job for its staging and production targets. Use the [implementation
checklist](checklist.md) for the browser and gateway checks each staging candidate owes.

Staging uses the `platfolio_product` schema and each hub environment provisions
its own PostgreSQL service. A clean bootstrap starts with the current migration
baseline. Review any configured Keycloak subject, publisher team, or recovery
spoke IDs against the new installation before deployment. For infrastructure
rollback, restore the previous candidate's service images and schema settings
together. Record those deployment IDs before switching an existing hub.

For an approved isolated preview, dispatch **Image** with `deploy_preview`.
If a staging push produces no Image run or needs an authorized retry, dispatch
**Image** for the exact `staging` candidate with `deploy_staging` selected.
Stable releases require a passing **Production** and **Image** run on the exact
`main` commit plus the maintainer’s release approval.
The production deploy validates that the stable Git tag resolves to that exact
commit. Staging accepts untagged candidates. Both hubs use the Git tag from the
deployment checkout when one resolves to the installed package's exact source
commit, and otherwise show the short commit. The installer pin stays immutable.

| CI target | GitHub environment | Railway project and environment | Repository variable |
| --- | --- | --- | --- |
| Staging | `staging-hub` | `platfolio-hub` / `staging` | `PLATFOLIO_HUB_DEPLOY_ENABLED` |
| Preview | `preview-hub` | `platfolio-hub-preview` / `staging` | `PLATFOLIO_HUB_PREVIEW_DEPLOY_ENABLED` |
| Production | `production-hub` | `platfolio-hub` / `production` | `PLATFOLIO_HUB_PRODUCTION_DEPLOY_ENABLED` |

Protect `production-hub` for stable tags and require maintainer approval for `preview-hub` before
it can run reviewed feature branches. Staging and production have separate PostgreSQL data,
Keycloak issuers, Vaults, domains, and credentials within the same Railway project.

For a clean setup, review the changes in CI before dispatching **Image** on `staging` with only
`bootstrap_hub` selected. The bootstrap job creates or resumes the CI-owned `platfolio-hub` project and its two
empty environments. It reports their IDs and deploys no services. It rejects a project owned by
another installation. Set the repository variable `PLATFOLIO_HUB_PROJECT_ID` to the reported
project ID. Set `PLATFOLIO_HUB_ENVIRONMENT_ID` in each of the `staging-hub` and `production-hub`
GitHub environments to its corresponding ID. Set each deploy flag to `true` after configuring
its target. Staging and production jobs require the same project ID and write to their own bound
environment. The jobs serialize access to the shared project and record separate plan hashes.

- Variables `RAILWAY_WORKSPACE_ID`, `PLATFOLIO_HUB_SITE_HOST`, `PLATFOLIO_HUB_API_HOST`,
  `PLATFOLIO_HUB_AUTH_HOST`, and `PLATFOLIO_INSTALL_OWNER_EMAIL`.
- Secrets `RAILWAY_TOKEN`, `PLATFOLIO_INSTALL_OWNER_PASSWORD`, and `KC_BOOTSTRAP_ADMIN_PASSWORD`.
  Staging and production can use the repository's existing Railway workspace grant for the shared
  project. Use independently generated bootstrap passwords and keep them in the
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
Keep the hub and spoke vaults under their respective operator custody.
[Railway custom-domain instructions](https://docs.railway.com/networking/domains/working-with-domains)

To bootstrap mail on staging, configure `PLATFOLIO_SMTP_HOST`, `PLATFOLIO_SMTP_PORT`,
`PLATFOLIO_SMTP_USER`, and `PLATFOLIO_EMAIL_FROM` in the GitHub `staging-hub`
environment and store `PLATFOLIO_SMTP_PASSWORD` as an environment secret.
Staging CI delivers the settings to Keycloak only. Keycloak sends a test to the
initial owner before saving the relay, and retains a relay already saved in
the realm. CI checks that registration is available over HTTPS. The hub owner
can reach the saved relay from **Menu → Administration → Mail**.

## Stripe Checkout on a local hub

Use a dedicated Stripe sandbox. Set `PLATFOLIO_STRIPE_MODE=sandbox`,
`PLATFOLIO_INSTALLATION_ROLE=hub`, and the sandbox account variables from
the [registry](../environment.yaml). With its sandbox key configured in
the shell, `pnpm --silent run stripe:listen --print-secret` returns the local
Stripe CLI destination secret. Pass that value to the local hub as
`PLATFOLIO_STRIPE_WEBHOOK_SECRET` and run `pnpm run stripe:listen`.
The listener forwards signed events to the local control plane on port 8082.

For staging, use the destination secret from the staging sandbox. The
signed webhook operations remain in machine ingress. Test retries against
the saved event ID and verify payment and fulfillment separately.
[Commerce rollout](design/24-production-commerce-rollout.md)

## Change workflow

- Track changes in an issue with **observable acceptance**. Read-only analysis or a documentation
  correction needs no branch.
- Work on an issue-linked branch fetched from `origin/staging`. Preserve existing edits. Never commit
  directly to `staging` or `main`.
- Record changed intent **before** changing behavior, in the canonical place for that kind of decision:
  accepted decisions go in [design/01 § Decision register](design/01-product-and-decisions.md);
  verified provider constraints go in
  [platfolio-feasibility.md](platfolio-feasibility.md). Link rather than duplicate.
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
  passes: the root `LICENSE` (Apache-2.0, decision D18) must be present in the tagged tree.
- After an authorized merge, delete only the task-owned branch after verifying its merge commit,
  unchanged branch head, absence of other open PRs or retained work, and worktree use. Preserve
  `staging`, `main` and unrelated branches. Record any retention reason instead of discarding work.

## Branching and gating

Use `pnpm run verify` against the exact review candidate. The **Development**
workflow runs on feature branches and PRs to staging. **Integration** exercises
Postgres, mail delivery and the shared kernel tests on staging and PRs to main. **Production** checks
main and the exact release candidate. Use the **Image** report for build and
runtime evidence. Its private-spoke check runs the candidate API and installation
worker with fresh PostgreSQL, Keycloak, and OpenBao on an isolated Compose
network. It verifies the packaged database migration, worker report boundary,
and MCP authentication with no hub or hosting provider connected.

For design work, review linked routes, anchors, mockup assets and claims.
For backend work, verify normal runtime construction and preserve scope,
credential custody, database readiness and provider read-back. Exercise fresh
startup and restart against the [rebuild database baseline](../db/migrations/README.md). Use the
conformance suite for each changed seam. Follow the [tenant safety skill](../.agents/skills/tenant-safety-check/SKILL.md)
for control-plane and execution changes.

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

A release that includes a new platform catalog entry must satisfy that platform's manifest CI gates;
  a release that changes a capability contract states the derived bump and why.
- `check-contracts.ts --update` **classifies** before writing: removals or renames are refused unless passed
  `--ack-breaking="<reason>"`, and the run prints the derived bump (`MAJOR` when anything was removed, `MINOR`
  when only added). Before this, `--update` wrote whatever the diff contained and exited 0, so a breaking
  removal and an additive line were indistinguishable in the log.
- Platfolio's root `LICENSE` grants Apache-2.0. Cordis is a pinned npm dependency
  with its own MIT notice in the published package.

## Deploy Platfolio from customer CI

Use the reusable [installation workflow](../.github/workflows/deploy-installation.yml)
on GitHub.com. Pin its reference to a reviewed Platfolio commit. The default
profile deploys a private spoke with one Railway `production` environment.
The first-party Image and Production workflows select the hub profile explicitly.
For stable releases, the Production run puts `release-candidate.json` in its
provenance artifact. When publishing an approved GitHub Release, attach that
exact candidate from the corresponding successful Production run. The spoke
workflow checks the stable tag, the source checkout and the pinned image inventory.

Commit a `.platfolio/spoke.yaml` with `version: 1`, `workspaceId`, `team` and
`name`. Use the Railway workspace UUID and short slugs for the team and
project. To offer optional marketplace connection during setup, add a
`marketplace` map with the exact HTTPS `api`, `site`, and `registry` origins
of the chosen hub. The owner connects after local setup using an existing hub
account and team. Keep the map absent for an isolated deployment. The
installation and its local apps remain under customer control in both modes.

Create the `platfolio-spoke` GitHub environment for the selected repository.
Use a protected branch and restrict environment deployment to that branch.
Store the scoped Railway workspace `RAILWAY_TOKEN` and initial
`PLATFOLIO_INSTALL_OWNER_PASSWORD` and `KC_BOOTSTRAP_ADMIN_PASSWORD` as
secrets. Set `PLATFOLIO_RAILWAY_INSTALL_TEMPLATE` to the Railway installation
template code and `PLATFOLIO_INSTALL_OWNER_EMAIL` to the intended owner's
address. Use two independent temporary passwords of at least 16 characters.
The first bootstrap credentials are delivered as verifiers through the same
installer as portal launches. Set up the spoke's own Vault and hosting
connections from its browser.

Add a workflow dispatch with inputs `action`, `release-tag` and `review-id`.
Call the reusable workflow from a job like this, replacing the reference with
the reviewed workflow SHA. GitHub validates the caller's permission ceiling
against both profiles. Each selected job narrows its own token permissions.

```yaml
permissions:
  contents: read
  actions: read
  deployments: write
uses: fractalsynapse/platfolio/.github/workflows/deploy-installation.yml@WORKFLOW_SHA
with:
  action: ${{ inputs.action }}
  release-tag: ${{ inputs.release-tag }}
  review-id: ${{ inputs.review-id }}
```

1. Dispatch `plan` with a published stable version. Review the target, service
   images, persistent mounts and operation in the Actions summary.
2. Dispatch `apply` with the exact review ID, same release, same protected
   branch commit and same reusable workflow revision.
3. Use `resume` with that review ID after an interrupted apply. The journal
   reconciles prior creation and placement before processing the verified
   layout. An unconfirmed creation stays blocked until Railway returns the
   original project. Keep the repository's GitHub Deployments journal.
4. For an upgrade, repeat plan and apply with the next release. Use the same
   repository and target. The workflow verifies existing service, volume and
   domain identities around an in-place update.

[GitHub reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows) · [GitHub Deployments API](https://docs.github.com/en/rest/deployments/deployments) · [Railway token types](https://docs.railway.com/integrations/api#choosing-a-token-type)
