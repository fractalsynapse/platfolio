# Maintaining Platfolio

Use the [product design](../design/README.md), [workflow guide](../design/workflows.md), and
[route-based mockups](../design/mockups/README.md) for the interface rebuild.
The [backend architecture](../design/reference/02-architecture.md) describes the retained services.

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
PLATFOLIO_DEPLOY_PROFILE=hub PLATFOLIO_SITE_ORIGIN=http://localhost:5173 \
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

To check both temporary accounts against local Keycloak, build the identity
image and run the browser fixture. It creates isolated Server and Railway
realms, uses Server's local credential handoff, and signs in with each new
password after Keycloak retires the temporary one.

```sh
docker build --file apps/identity/Dockerfile --tag platfolio-workspace-identity:local .
pnpm exec tsx apps/api/test/fixtures/workspace-bootstrap-browser.ts platfolio-workspace-identity:local
```

For an approved temporary spoke on the staging hub, run the [hosted owner setup check](../apps/web/test/browser/hosted-spoke-setup.ts). It uses the normal Hub password handoff and the spoke's own Keycloak, mail verification, and Vault recovery operations. Routine hosted checks can use a dedicated staging account that owns the rehearsal and a staging SMTP relay. Use the local Compose browser rehearsal below when checking the onboarding screens themselves.

Pass an owner-only JSON file containing the verified staging spoke `record` URL, its exact `name`, `site` and `identity` origins, `hubOwner` with `username` and `password`, and `mail` with `host`, `port` (465 or 587), `username`, `password`, and `from`. Use a private state directory outside the checkout. The command generates a disposable private password and recovery files for that spoke. Marketplace enrollment is deferred so the next test can make that choice explicitly.

```sh
pnpm exec tsx apps/web/test/browser/hosted-spoke-setup.ts /path/to/staging-rehearsal.json /path/to/private-rehearsal-state
```

Pass `--resume` after the state directory to reopen the same rehearsal, using its saved credential and recovery material. If initialization was interrupted, inspect its saved Vault operation before retrying. After acceptance, remove the temporary project through the staging Hub, verify its volumes are gone in Railway, and remove the local credential and recovery files.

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

Pass `--railway-token` to verify workspace discovery, confirmation, replacement,
disconnection and the pinned Vault grant without running the later app journeys.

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
and `PLATFOLIO_ARTIFACT_BACKEND=http://artifact-backend:5000`. Local Compose
selects `PLATFOLIO_DEPLOY_PROFILE=hub` by default for marketplace development.
Set it to `spoke` when exercising spoke capabilities or the optional support worker.

For hosted staging acceptance, use the `support-sha-<commit>` image and digest
from the Integration job's published image summary. Add the worker only to the
approved publisher spoke as `support-worker-<environment>`, with a private
address and a `/healthz` health check. Supply the spoke database and support
project settings, a repository-scoped GitHub App, and the matching private
worker connection key on the API. Use the Support Agent page to authorize
the maintainer account after explicitly enabling redacted-text processing.
The staging pilot's Stripe clock selects the team's funding period. Report
timestamps, the approval deadline, and response evidence use UTC wall time.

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
accepting the mail workflow. [Mail setup design](../design/workflows.md#complete-first-sign-in-mail-and-vault-readiness)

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
has an SMTP host configured. [Notification rules](../design/workflows.md#follow-health-notifications-and-activity)

## Official hub and private spoke release

The repository ships four entry points. The table lists the deploy triggers and
the checks on each path. All images deployed by CI carry the originating commit
and are selected by digest.

| Workflow | Event | Checks and outcome |
| --- | --- | --- |
| [Development](../.github/workflows/development.yml) | Pushes outside `staging` and `main`; PRs to `staging` | Repository verification and developer test suite |
| [Integration](../.github/workflows/integration.yml) | Pushes to `staging` and reserved rehearsal tags | Contract and installation tests, image smoke, staging deploy, provider and public readiness checks |
| [Production](../.github/workflows/production.yml) | Pushes and PRs to `main` | Full repository, Playwright, PostgreSQL, SMTP, HTTP and MCP acceptance. A successful main push publishes the tested image candidate |
| [Release](../.github/workflows/release.yml) | Tag pushes | Full acceptance and tag policy. A stable tag deploys the candidate from its exact successful main commit and runs production verification |

To update only the existing staging hub, dispatch Integration on `staging`
with the full reviewed commit SHA.

```sh
gh workflow run integration.yml --ref staging -f staging-commit=FULL_COMMIT_SHA
```

This uses the protected staging hub environment and the normal deployment
verification. The dispatch keeps the current Server installer inventory and
skips Server workspace publication and Server candidate delivery.

The official hub deploy records the applied plan before the public HTTPS checks.
If a check times out, retry the same deployment job with the original image
candidate and configuration. The retry reads Railway and finishes verification
without resubmitting service deployments. A fresh dispatch can build a different
candidate. Keep the approved sandbox seller in `PLATFOLIO_STRIPE_CONNECT_PILOT`
in the protected staging hub environment so the deploy and the payout listener
use the same account while checkout is paused.

For a staging spoke update that uses the already approved Server fleet, add
`-f publish-workspace=true` to the same dispatch. The workflow signs and
publishes the matching Server workspace installer. Open the rehearsal spoke in
the hub and review the workspace update using that exact build.

Release verifies the production service and image identities, Keycloak discovery
and signing keys, the browser sign-in redirect, the API session boundary,
the MCP authorization challenge, both OCI registry workloads, registry readiness, and the anonymous OCI authentication challenge. It records checksums,
release notes and the immutable image inventory for separate publication approval.
Pre-release tags get the suite and provenance. A stable bare SemVer tag is required
for a production deploy.

For an isolated Railway spoke rehearsal, add the `Staging-Delivery: railway-rehearsal`
trailer to the reviewed PR head and merge it with a merge commit whose subject
includes `[skip ci]`. Verify that the staging merge tree exactly matches the
reviewed head. Push a reserved rehearsal tag on the reviewed head, which is now
an ancestor of staging. The tag run checks, builds, and
[signs the rehearsal package](../design/reference/29-locked-plugin-profiles.md#sign-a-staging-rehearsal-package).
Admit it to the rehearsal team and update the named spoke through the hub.
The rehearsal tag leaves hub deployment and Server candidate delivery to their
existing staging push workflow.

A staging hub with an existing Railway CI workspace token can keep one reviewed
spoke eligible for updates after the hub restarts. Set
`PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE` on the protected `staging-hub` environment
to JSON with `teamId`, `workspaceId`, `projectId`, and `spokeId`. Use the recorded
hub team and placement IDs. The staging deployment validates and reuses its
existing `RAILWAY_TOKEN` as a secret on the hub API. Clear the scope and redeploy
to disable this path. Launch and removal continue through their own reviews.

On the Platfolio repository, the GitHub environment names can remain
`staging-hub` and `production-hub` so their existing settings and secrets stay in place.

| Scope | Variable | Value |
| --- | --- | --- |
| Repository | `PLATFOLIO_STAGING_GITHUB_ENVIRONMENT` | `staging-hub` |
| Repository | `PLATFOLIO_PRODUCTION_GITHUB_ENVIRONMENT` | `production-hub` |
| Both selected environments | `PLATFOLIO_DEPLOY_PROFILE` | `hub` |
| Each selected environment | `PLATFOLIO_DEPLOY_ENABLED` | `true` when that hub target is ready to deploy |

Set the profile within the selected environment under **Settings → Environments**.
The optional repository variables choose the GitHub environment before the
job can see its secrets. They have no effect on the Railway environment name.
Staging and production use the same `PLATFOLIO_HUB_PROJECT_ID` with their own
`PLATFOLIO_HUB_ENVIRONMENT_ID`. The deployment serializes writes and verifies
that it updated the intended resources. Disable the legacy hub deploy flags
after the new workflow is active.

For a clean first-party hub, set the authorized `RAILWAY_TOKEN` and
`RAILWAY_WORKSPACE_ID` in the operator shell. Run
`pnpm exec tsx scripts/hub-railway-project.ts --apply` to reserve the shared project
and its two empty environments. Enter the reported IDs in GitHub settings.
Routine hub deployments require explicit project and environment IDs.
[Project bootstrap](../scripts/hub-railway-project.ts)

| Settings | GitHub Actions values |
| --- | --- |
| Target and public addresses | `RAILWAY_WORKSPACE_ID`, `PLATFOLIO_HUB_PROJECT_ID`, `PLATFOLIO_HUB_ENVIRONMENT_ID`, `PLATFOLIO_HUB_SITE_HOST`, `PLATFOLIO_HUB_API_HOST`, `PLATFOLIO_HUB_AUTH_HOST` |
| Initial owner and Keycloak | Variable `PLATFOLIO_INSTALL_OWNER_EMAIL`. Secrets `RAILWAY_TOKEN`, `PLATFOLIO_INSTALL_OWNER_PASSWORD`, `KC_BOOTSTRAP_ADMIN_PASSWORD` |
| Workspace launch | `PLATFOLIO_RAILWAY_INSTALL_TEMPLATE` and `PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT`. Register the client against the hub API's `/api/v1/hosting/installation-authorization/callback` |
| Hub registry | Required on hosted hubs. Set `PLATFOLIO_HUB_ARTIFACT_HOST`, `PLATFOLIO_ARTIFACT_R2_ORIGIN`, `PLATFOLIO_ARTIFACT_R2_BUCKET`, and the two `PLATFOLIO_ARTIFACT_R2_*` access secrets. Use a separate private bucket and a bucket-scoped object credential for each environment |
| First-party marketplace publication | Set `PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM` only for the exact team approved for first-party template publication and Platfolio offers |
| Commerce | Keep `PLATFOLIO_STRIPE_MODE=off` and `PLATFOLIO_STRIPE_CHECKOUT=paused` for the hosting pilot |
| Optional capabilities | Mail, recovery and shared-service settings are listed in the [environment registry](../environment.yaml) |

Hub CI rejects missing registry configuration before applying to Railway. It verifies
Distribution can write a manifest and read back its blob using signed URLs in an
isolated bucket prefix. For a new registry, acceptance also requires pulling an
exact reviewed image digest through the public gateway with a scoped credential.

For a new hub, copy the records from **Hub DNS** in the deploy summary or the `hub-dns-<target>-<attempt>`
artifact. Add each record in the zone listed, including the ownership TXT records. Use the relative name
when the DNS console appends the zone, or the full name if requested. A root CNAME needs CNAME flattening
or a dynamic ALIAS at the DNS provider. Re-run the failed jobs in the same Actions run after DNS and HTTPS are ready. The deploy
verifies both public build commits, the API's readiness and release tag, and Keycloak's exact issuer.
Keep the hub and spoke vaults under their respective operator custody.
[Railway custom-domain instructions](https://docs.railway.com/networking/domains/working-with-domains)

To bootstrap mail on staging or production, configure `PLATFOLIO_SMTP_HOST`,
`PLATFOLIO_SMTP_PORT`, `PLATFOLIO_SMTP_USER`, and `PLATFOLIO_EMAIL_FROM` in the
GitHub environment for that hub and store `PLATFOLIO_SMTP_PASSWORD` as an
environment secret. Use the settings approved for that installation. CI passes
the relay settings only to Keycloak. Keycloak sends a test to the initial owner
before saving the relay and retains a relay already saved in the realm. CI checks
that registration is available over HTTPS.

On an installed hub, the initial owner can configure the relay in
**Administration → Mail** before verifying their email. Once the relay is
verified, request email verification under **Account → Emails**.

### Rehearse a private Platform release on preview

The staging hub accepts an exact OCI bundle from the protected `staging-hub`
environment variable `PLATFOLIO_STAGING_PLATFORM_CANDIDATE`. Set `apiOrigin` to
the staging API origin and `spokeId` to the enrolled rehearsal workspace.
Supply the reviewed `release` with the publisher team, original source commit,
Compose, environment inventory and service image pins. Use a `platform-staging-`
listing ID for a new private listing. For an in-place update, use the existing
listing's exact ID and metadata and enroll the rehearsal spoke under its publisher
team. The candidate is scoped at the release level and the existing listing and
its previous releases retain their current visibility. The bundle must be free and use the portable `retained-compose@1`
installer. Review the setting and dispatch the staging hub workflow with
`publish-workspace=false` to reserve the private draft. For an image that needs
uploading, generate a random 32-byte base64url credential and add the hex SHA-256
of its text to the candidate as `intakeKeyDigest`. Keep the credential with
the release operator. Send it as a Bearer credential in a `POST` to
`/api/v2/staging/platforms/intake` for the standard registry upload grant, then
upload the exact image to `releases/<listing>/<version>/<service>`.
Send `PUT` to the same endpoint to verify the retained image and activate the
private draft. A retry returns the same release pin. Remove the intake digest
on the next staging deployment to close the upload endpoint.

A signed-in member sees the candidate in Platforms. Use the normal release
selection, acquisition and deployment review on the designated updated
spoke. An unpaired spoke, an anonymous request and the public MCP catalog
cannot see or acquire the candidate. The release stays a staging draft in
the database. Clearing the setting and redeploying ends candidate discovery
and new acquisitions. An existing receipt can still resolve the exact
artifacts through the same current spoke connection.

For a one-time paid staging rehearsal, use a separate listing and exact
maintenance bundle. Keep it in the private staging slot. The sandbox release
pilot supplies the buyer and seller teams, exact offer ID, revision 1 and USD
amount. The designated rehearsal spoke must be connected to the buyer team.
The same scoped intake verifies the image before making the offer available.
Open **Orders** on the buyer team using the approved offer ID and review the
exact price and release before continuing to Stripe. Pause checkout after the
purchase and leave provider intake enabled for settlement.

For the Platfolio priority-credit pilot, configure a sandbox monthly unit
price of $0.50 and an explicit team and UTC cutover month in the development
billing configuration. The staging hub enrolls the chosen team. Other teams
keep read-back and cancellation for existing subscriptions. New checkout in the
limited pilot is restricted to the configured app offer and the designated
team's unit-priced development subscription. Test-clock access remains
independently scoped to its configured team.

## Stripe Checkout on a local hub

Use a dedicated Stripe sandbox. Set `PLATFOLIO_STRIPE_MODE=sandbox`,
`PLATFOLIO_DEPLOY_PROFILE=hub`, and the sandbox account variables from
the [registry](../environment.yaml). With its sandbox key configured in
the shell, `pnpm --silent run stripe:listen --print-secret` returns the local
Stripe CLI destination secret. Pass that value to the local hub as
`PLATFOLIO_STRIPE_WEBHOOK_SECRET` and run `pnpm run stripe:listen`.
The listener forwards signed events to the local control plane on port 8082.

For staging, use the destination secret from the staging sandbox. The
signed webhook operations remain in machine ingress. Test retries against
the saved event ID and verify payment and fulfillment separately.
[Commerce rollout](../design/reference/24-production-commerce-rollout.md)

## Change workflow

- Track changes in an issue with **observable acceptance**. Read-only analysis or a documentation
  correction needs no branch.
- Work on an issue-linked branch fetched from `origin/staging`. Preserve existing edits. Never commit
  directly to `staging` or `main`.
- Record changed intent **before** changing behavior, in the canonical place for that kind of decision:
  accepted decisions go in [design/01 § Decision register](../design/reference/01-product-and-decisions.md);
  verified provider constraints go in
  [platfolio-feasibility.md](platfolio-feasibility.md). Link rather than duplicate.
- Commit coherent changes with a type, description and issue reference. Add a human-readable entry
  under `Unreleased` in [CHANGELOG.md](../CHANGELOG.md) for user- or developer-visible changes.
- Open a PR against `staging` stating problem, result, **evidence**, limitations, and a non-closing
  issue reference. Keep acceptance accurate and link the PR from the issue.
- Notify the maintainer when a staging PR is ready for review, including changes to the matched sitemap,
  OpenAPI, and MCP contracts. The notice requires no response. Keep affected contracts, generated
  artifacts, implementation, and verification in the same PR. Merge authorized work into `staging`
  when required checks and repository protections pass. Link the PR and report the staging result.
- Agents **may not** merge to `main`. `main` is the production boundary: a human performs that merge,
  unless the agent has been granted **express permission for that specific production release** — a
  standing instruction to keep working, a green pipeline, or a prior approval for a different release
  does not add up to that permission. Ask, and wait for an unambiguous yes.
- Agents do not publish: creating a GitHub Release, uploading installer or package artifacts, and any
  announcement are separate authorized actions reserved to the maintainer. The Release workflow
  prepares and proves a release identity. The first-party npm publish job additionally requires the
  maintainer-controlled opt-in and protected environment described below.
- **Release tags are bare `<major>.<minor>.<patch>`** — `0.1.0`, `1.2.3-rc.1` (D19). The `v` prefix is
  retired: `release.yml` classifies every tag push and **fails** a `v1.2.3`-style attempt rather
  than quietly skipping it, so a mistyped release cannot look like a successful release.
- A production release tag may be cut **only** on a commit whose Production workflow run on `main` has already passed for
  that exact commit. `release.yml` enforces this on tag pushes, alongside a license check that now
  passes: the root `LICENSE` (Apache-2.0, decision D18) must be present in the tagged tree.
- After an authorized merge, delete only the task-owned branch after verifying its merge commit,
  unchanged branch head, absence of other open PRs or retained work, and worktree use. Preserve
  `staging`, `main` and unrelated branches. Record any retention reason instead of discarding work.

### Local runner rehearsal

Run these from a development checkout after installing the workspace
dependencies. Use them for runner changes before starting a release.

```sh
pnpm run runner:check
pnpm run runner:rehearse
pnpm run runner:rehearse:native /path/to/ubuntu-cloud.qcow2 /path/to/installed-runner.deb
```

- **Runner checks** cover enrollment, package selection, TLS, fleet placement,
  release convergence, gateway failover logic and CLI diagnostics.
- **Routing rehearsal** uses OpenSSL and the local Docker socket. It starts
  two instances of the shipping Caddy image with generated certificates and
  loopback-only test endpoints. It sends HTTPS to a workspace fixture
  through the shared gateway and directly to the backend. A simulated
  fleet rollout exercises update assignment, readiness, signed route
  projection and proxy reload.
  A revoked binding must lose its routes. The command prints status codes
  and exits with an error if the shared route disappears during the
  readiness check. This covers route continuity independently of live DNS
  and VIP election.
- **Native upgrade rehearsal** uses an x86-64 Linux host with KVM, QEMU,
  xorriso and the Debian packaging tools. Supply a clean systemd cloud image
  in qcow2 format with cloud-init and Python 3, plus the amd64 runner DEB
  you want to upgrade from. With Bun 1.5.0 available, it builds an unsigned
  local candidate from the working tree. A third argument can supply a
  prebuilt candidate DEB. `BUN_BIN` can select a Bun executable and
  `WORKSPACE_VERIFIER_ARCHIVE` can point to the cached verifier archive used
  by the existing package builder.
  The disposable Ivy Bridge guest verifies SSE4.2 with no AVX2, installs
  both packages in order, and checks the installed runner, CLI output and
  systemd unit registration. The VM has restricted networking and uses an
  overlay on the supplied image. Fleet enrollment and signed assignment
  remain separate acceptance checks.

### Private Server runner

On a hub or spoke, enable the signed, reviewed Server release at the installation’s
team or workspace scope, then open **Connections → Server runners → Server fabrics**.
Select an existing named fleet only when needed. Download one private file per
server and run the command shown with the active fleet installer from that
server’s local sudo session. Reuse the same file for each server joining the
fleet during its seven-day enrollment window.
The launcher installs curl and OpenSSL from the host’s configured package
repositories if needed, then verifies the signed runner package before
installing it. The launcher selects the host’s native DEB or RPM package
for x86_64 or arm64. A numeric distribution version is reported when available
and does not gate registration. The runner needs systemd, Docker Engine and
Docker Compose. It detects the private listener and sends its signed
registration over outbound HTTPS.

The discovery acceptance matrix on x86-64 covers Ubuntu 26.04 LTS, Debian 13,
Rocky Linux 10.3, AlmaLinux 10.3, Fedora 45, Amazon Linux 2023, and openSUSE
Leap 16.0. It checks the signed download, fingerprint approval, TLS and
health readback, and a fresh heartbeat from the same runner after reboot.
For the local Marketplace DNS-01 check, start with curl and OpenSSL absent.
Select the test DNS connection on the spoke and use a local ACME test CA.
Verify that the runner serves the issued wildcard and removes the TXT record.
Reboot and check the certificate and runner identity again.
Minimal Rocky Linux images may install kernel modules for a newer kernel
when Docker is installed. Reboot into the updated kernel and run the same
download again if Docker fails to start before registration.
Compare the terminal fingerprint with the pending record. Approval can happen
after the download expires. Choose the DNS connection in **Runner TLS settings**.
Hub DNS-01 requests consent on the approved target. A spoke uses its local Vault.
The signed applied profile and successful host and TLS readback gate placement.
[Discovery-first workflow](../design/reference/31-server-runner-fabric.md#discovery-first-setup)

The issuing API needs its own `PLATFOLIO_SERVER_RUNNER_SIGNING_KEY`. Both its API
and web process need the matching public job key and native publisher configuration
in `PLATFOLIO_SERVER_RUNNER_BOOTSTRAP`. Spokes provision their own issuer key.
To keep prior installers verifiable during publisher rotation, add public
`{ releaseOrigin, releaseKey }` entries to `additionalPublishers`. Scope each
entry to its versioned artifact base. The hub can keep up to sixteen additional
version-scoped publishers alongside its primary publisher.

Previously approved runners keep their bindings and local TLS configuration.
Use the signed discovery download for new servers.

If the previous native publisher is unavailable, prepare the exact signed
replacement release and retain the old public publisher in hub admission.
For an enrolled x86-64 DEB runner, prepare a local migration download with
`pnpm exec tsx scripts/prepare-server-publisher-migration.ts SIGNED_ASSETS VERSION ISSUER_API OLD_PUBLIC_KEY_FILE OUTPUT`.
Supply the script and its verified SHA-256 to the host owner. Bundle the
reviewed DEB and detached signature alongside the script for offline
preparation. Run it locally with sudo before the fleet assigns the new release. It checks the package signature and exact digest, adds the new
public key beside the existing trust, and prepares the updater to verify both
the candidate and the retained rollback package. The signed fleet assignment
still gates installation. The regular updater resumes after verified success.
If an old runner already reported an update blocked, retry that server's
rollout after local preparation.
Rehearse the migration on a freshly installed runner with no updater journal
as well as a runner that has previously applied a fleet update. Verify that the
first report identifies the installed package and the final report identifies
the new release.


- Build packages with `sh integrations/server/runner/packaging/build.sh VERSION OUTPUT x86_64 deb` or `rpm`. Use `arm64` for ARM. Build with Bun 1.5.0 and the native packaging tools. For an RPM build on RHEL, `RUNNER_BINARY` can point to the previously compiled runner for the selected architecture. The `platfolio` launcher uses the same runtime as the runner. Sign the exact `.deb` and `.rpm` bytes with the release key and place their raw detached `.sig` files alongside them. The installer verifies the selected package before installation. Publication remains a separate release action. Supply the bound metadata in
  `PLATFOLIO_SERVER_RUNNER_NATIVE_DESCRIPTOR` when preparing the corresponding npm candidate.
  Pin the exact launcher and native artifact URLs and digests for each target. The admission review
  verifies detached signatures for those files against the configured native publisher.
- Compile both x86-64 executables for the Bun baseline target. Before signing,
  run the packaged executables on an SSE4.2 host or CPU model without AVX2.
  Exercise the upgrade from the active supported version on that CPU and
  verify the runner service, CLI, and retained proxy.
- Prepare a reviewed installer JSON with `format: 1`, `release`, `profileDigest`, `pin`, and digest-pinned `images` for `api`, `site`, `identity`, `database`, `openbao` and `registry`. Use the `pin` from the team's admitted workspace package. `pnpm exec tsx scripts/sign-server-spoke-bundle.ts INPUT SIGNING_KEY OUTPUT HTTPS_ARTIFACT_URL` emits the signed artifact and its exact API inventory entry. The runner verifies the publisher signature, artifact digest, and reviewed image pins before applying Compose. Set `PLATFOLIO_SERVER_RUNNER_INSTALLERS` on the hub API to the resulting inventory entries. Configure private image access in the engine's root-owned Docker configuration when required.
The staging deployment attests the Server workspace manifest from the same
candidate and Railway recipe using the staging GitHub Actions identity. It
publishes the manifest and Sigstore bundle on `server-workspace-artifacts-staging`,
verifies the commit-addressed HTTPS bytes and registers the exact installer pin.
The read-back requests cache revalidation at the same URL and retries temporary
GitHub errors with bounded backoff. A permanent HTTP failure reports the status
and GitHub request ID when available. Different bytes stop publication.
Compatible Server runners verify the attestation offline before applying Compose.
Supply existing signed inventory entries as JSON in
`PLATFOLIO_SERVER_RUNNER_INSTALLERS`. The staging publisher automatically
writes an oversized inventory to `PLATFOLIO_SERVER_RUNNER_INSTALLERS_GZIP`. The
manifest validator decodes this field and checks the inventory limits. All
other literal variables still pass through the unresolved placeholder check.
Current hubs read the compressed value first and verify the same release IDs,
artifact addresses and digests. The last plain JSON inventory stays available
when rolling back to an older hub. Native packages retain their signed release
path and publisher checks.

In Server runners → Fleet access, review the private workspace DNS suffix. Add
the single wildcard A or AAAA record shown on the review to your private resolver.
Complete gateway TLS authorization from the review. Launch a workspace once the
fleet reports the address as ready.

For automatic gateway failover, review one reserved floating IP on the LAN
shared by three approved runners and use that IP as the wildcard record's
value. The runners manage Keepalived and a three-member etcd quorum locally.
Allow VRRP IP protocol 112 and TCP ports 9444 and 42380 between the gateway
peers. The authenticated quorum client on port 42379 serves its own host.
The runner stages the host tools through the native
package manager. Check **Fleet access** for the active gateway, standby
readiness, and the first ingress blocker. A temporary hub DNS authorization
still applies to wildcard issuance and renewal. The standby gateway receives
the certificate through the approved runner link.

For a runner that reported publisher migration success and still has an
inactive updater timer, run `sudo systemctl start platfolio-server-updater.timer`
from its local sudo session. Read `platfolio-server-updater.service` in the local
journal and verify the enrolled runner returns to Ready on the approved version.

Reviewed Server fleet app deployments use the existing environment review and
approval flow. A linked spoke reads the fleet’s eligible capacity through its
Marketplace connection. The fleet owner validates both delegation approvals and
the spoke’s signed receipt for the exact app plan. The runner retrieves the
recipe from the fleet issuer. For an app with inputs, it presents the live lease
to the spoke and receives values sealed by that spoke’s Vault worker. The
spoke must have a verified API origin reachable from the runner.

On a runner, use `platfolio runner doctor --json` for health and the first
blocker, `platfolio runner certificates list --json` for leaf evidence, and
`platfolio runner updates status --json` for the signed release state. Local
administrators can grant read-only diagnostics to an operator account using
the `platfolio-runner-observer` group. Fleet access changes continue through
the owning and receiving installations’ approval pages.

For a workspace deployment, run `platfolio runner jobs list --json` or
`platfolio runner jobs show <operation-id> --json` on the assigned runner.
Use the operation or placement ID from the hub. The output includes the latest
local phase and a failure code. `platfolio runner logs --service runner --json`
includes retained workspace failure events.

SSH app deployments are retired. Keep existing Compose projects and recovery
records in place until the owner reviews their migration to the fleet.

The managed Server download takes no arguments. It bundles the signed host profile
and a one-use enrollment credential in a private artifact. The installer starts a
systemd enrollment service. Owner approval is recorded separately from download
expiry. In legacy setups, leave the existing local certificate files and service
units in place until their runner has a reviewed migration.

For managed DNS-01 on an existing spoke, configure the issuing installation’s
`PLATFOLIO_SERVER_RUNNER_DNS_VAULT` with its OpenBao HTTPS origin and scoped
read token. The API reads `customer-launch/data/server-runner-dns/<role>/<installationId>/<teamId>`.
Provision that document through the installation’s Vault administration. Its
`grants` entries pin a connection ID, approved adapter release and digest, zone ID
and name, provider base, record collection path and provider credential. Vault
metadata supplies the connection revision. The TLS settings page shows choices
available to the selected team. Renewals require the current applied grant and
the issuing installation. For the Cloudflare adapter, the provider base is
`https://api.cloudflare.com/client/v4` and the collection is
`/zones/<zoneId>/dns_records`. Use a DNS credential limited to the reviewed
zone. The runner keeps its account and certificate keys on the host.

For staging hub enrollment, register a Cloudflare authorization-code client
with token authentication set to **None**, S256 PKCE, and the exact redirect
`https://preview.platfolio.dev/callback`. Configure `zone.read` and `dns.write`
and verify Cloudflare's API accepts the resulting grant for the approved
account and zone. Use an independently available validation zone and review
target-specific CNAME delegations when provider-side scope requires it.
[Cloudflare OAuth client setup](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/)

Set the staging environment variable `PLATFOLIO_SERVER_RUNNER_DNS_OAUTH` to a JSON
array of allowed connections. Each entry has `teamId`, `id`, `revision`,
`releaseId`, `bundleDigest`, the public `clientId`, `accountId` and
`zone: { id, name }`. An optional `delegatedOwners` object maps the target
challenge name to its verified CNAME destination. Enable the exact admitted
Cloudflare release for the team. Increment the revision when changing the
client, account, zone or delegation. After staging deploys that configuration,
select the DNS connection in **TLS settings**, apply an enrollment rollout and
download the configured installer. After the operator installs it and the owner
approves its fingerprint, use **Authorize DNS for this server** on the target.
The staging API keeps temporary access in memory. Restarting the API requires
fresh consent. Use the target's cleanup action for recorded residual TXT
records and fresh consent for renewal. Existing-certificate policies continue
to work independently. [Server fabric design](../design/reference/31-server-runner-fabric.md)

Run `pnpm exec tsx scripts/sign-server-runner-distribution.ts NATIVE_DIRECTORY PRIVATE_PEM NEW_OUTPUT_DIRECTORY HTTPS_BASE/`
to sign the four native packages and their launcher. It verifies the signatures
locally and writes `server-native-distribution.json` for the exact Server npm
pack candidate. The artifact base must serve the exact files and detached `.sig`
files over HTTPS. For GitHub Releases use the Platfolio repository's versioned
download URLs. The hub follows one redirect to GitHub's release asset host and
still verifies the digest and detached signature. Commit the verified native
descriptor in the Server package manifest before tagging the release so the
protected workflow packs those exact pins. Protect the private publisher key separately from the staging
hub’s installation signing key.

- For first sign-in, the operator runs `sudo platfolio-server-runner first-login PLACEMENT_ID` at a private terminal and opens the verified spoke over the LAN or VPN. The engine keeps the temporary credential and data on that server. Complete spoke-local Vault and mail setup, then pair the marketplace. Use `runuser -u platfolio-runner -- platfolio-server-runner doctor` for preflight status. For update and rollback, review the exact release and compatible retained recovery point. A runner that loses the hub pauses new writes until the same placement has been reconciled.

An in-place Server workspace update that keeps the pinned OpenBao image captures the
database, registry and worker volumes while Vault stays running. A rollback to a
checkpoint made this way restores those three volumes and retains the current Vault.
The runner verifies that Vault kept the same running container through delivery.
An older full checkpoint still restores all four volumes. An update that replaces the
OpenBao image uses a full checkpoint and may require the owner to unseal Vault.
Use the workspace backup and recovery procedure when Vault itself must be restored.

### First-party integration packages

[Release](../.github/workflows/release.yml) records the selection and comparison base for
all five packages. It installs and tests each selected tarball in an empty directory before
creating its stable-tag attestation. A prerelease builds the five test tarballs. A staging
maintainer can rehearse locally with
`pnpm exec tsx scripts/integration-release.ts rehearse 0.0.0-staging-rehearsal.integration /tmp/platfolio-integration-packages`.

Before enabling automated npm publication, protect the GitHub environment
`npm-integration-publish` with required reviewers and disable bypass. Configure each public
package's npm Trusted Publisher for this repository, `release.yml`, and that environment.
Then set the repository variable `PLATFOLIO_NPM_INTEGRATION_PUBLISH=enabled`. A maintainer
authorizes each publish job through the protected environment. For a new npm name, use the
attested stable tarball for the initial publication, then configure Trusted Publishing.
The publish job records unpublished names that need this first publication. Each retry
checks any existing version against the attested bytes before treating it as published.
Hub marketplace admission has a separate review.

Catalog providers declare their catalog kind, label, and required settings in
their integration manifest. The hub lists enabled providers through
`GET /api/v2/marketplace/catalogs` and routes requests to each provider under
`/api/v2/marketplace/catalogs/{namespace}/`. The integration owns the catalog
backend and its storage. The hub owns review, trusted activation, and team
membership checks.

In the staging hub environment, configure the approved signer map in
`PLATFOLIO_CATALOG_INTEGRATION_SIGNERS`. Each key is an official package name
with a `repository`, `workflow`, and `tagPrefix`. Store provider settings in
the `PLATFOLIO_CATALOG_INTEGRATION_SETTINGS` secret as an object keyed by
package namespace. Normal integration review verifies the signer and exact
tarball. Use the workspace integration plan to activate the reviewed version.

For a release limited to npm integrations, create the stable repository tag as an
annotated tag with the trailer `Platfolio-Release-Scope: integrations-only`. The
tag opts into the same protected npm publish job and skips the production hosting
deployment. The tag still needs an exact passing Production run on main.

## Branching and gating

Use `pnpm run verify` against the exact review candidate. Review the
[workflow checks](#official-hub-and-private-spoke-release) for the target.
The Production candidate exercises the packaged API and both worker apps with
fresh PostgreSQL, Keycloak and OpenBao on an isolated Compose network. The smoke test
checks that each worker rejects the other’s credential and shuts down cleanly.

For design work, review linked routes, anchors, mockup assets and claims. Install Chromium
with `pnpm exec playwright install --with-deps chromium` before running the repository gate.
Full UI parity also requires Docker, Bash, a JDK supporting Java 21, zip and
the pinned identity image. Prepare the image once and after a pin change.

```sh
docker pull "$(awk '/^FROM keycloak\// {print $2}' apps/identity/Dockerfile)"
```

`pnpm run mockups:verify` checks the historical image hashes, standalone preview links and
migration review records. CI retains `test-results/design/archive.json` alongside the replay reports. [Mockup viewer audit](../design/mockups/assets/mockup-viewer/audit.md)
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
  - Give the maintainer a link when a PR is available to review for `staging`. Routine staging
    PRs can merge and deploy after their required checks pass. Reviewing those PRs is optional.
    A Production run gates a tag, and a release to `main` needs the maintainer's permission for
    that exact release. Include changes to public interfaces in the same staging review.
- **Cut no tag on a commit that has not passed the Production workflow on `main`.** `release.yml`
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

## Deploy your spoke from GitHub Actions

Import or fork a revision containing the four workflows into your own repository
and enable Actions. Push development changes on feature branches and integrate them
to `staging`. Merge the reviewed commit to `main`, wait for Production to pass, and
push a stable tag on that exact commit to deploy production. Both deploys use the
same Railway project when the workspace and project name match. Each environment
has separate services, databases, volumes and initial credentials. A spoke
launched through Platfolio Hub has only production.

Create GitHub environments named `staging` and `production`. Restrict staging
to the staging branch and production to release tags. Require a reviewer for
production where your GitHub plan supports it. Configure each environment under
**Settings → Environments**.

| Type | Name | Value |
| --- | --- | --- |
| Variable | `PLATFOLIO_DEPLOY_ENABLED` | `true` to deploy this environment |
| Variable | `PLATFOLIO_DEPLOY_PROFILE` | Leave empty for the default, `spoke` |
| Variable | `RAILWAY_WORKSPACE_ID` | Railway workspace UUID. Use the same value in both environments |
| Variable | `PLATFOLIO_SPOKE_NAME` | Short Railway project slug. Use the same value in both environments |
| Variable | `PLATFOLIO_SPOKE_TEAM` | Short team slug used in generated Railway addresses. Use the same value in both environments |
| Variable | `PLATFOLIO_RAILWAY_INSTALL_TEMPLATE` | Railway installer template code |
| Variable | `PLATFOLIO_INSTALL_OWNER_EMAIL` | Local installation owner's email |
| Secret | `RAILWAY_TOKEN` | Scoped Railway workspace token |
| Secret | `PLATFOLIO_INSTALL_OWNER_PASSWORD` | Initial workspace sign-in password, at least 16 characters |
| Secret | `KC_BOOTSTRAP_ADMIN_PASSWORD` | Separate temporary identity administrator password, at least 16 characters |

`PLATFOLIO_DEPLOY_PROFILE` selects both the infrastructure and the running
gateway profile. The installer passes the same `hub` or `spoke` value to the API,
Site, and Identity. `hub` loads the central marketplace and workspace launch.
`spoke` loads local app management and setup. Staging and production run the
same selected profile and have separate resources.
[Gateway profiles](../design/reference/28-installation-ci-role-audit.md#runtime-role-audit)

Leave marketplace origins empty for isolated hosting. To offer marketplace
pairing, set `PLATFOLIO_SPOKE_HUB_SITE`, `PLATFOLIO_SPOKE_HUB_API`, and
`PLATFOLIO_SPOKE_HUB_REGISTRY` to the chosen hub's exact HTTPS origins.
The owner then pairs during spoke setup with an existing hub account and team.
The spoke's repository keeps deployment authority after pairing.

The candidate build publishes API, site and identity images to its own GHCR
namespace using the Actions token. Railway needs to pull those digests on
deployment and later restarts. On a new repository, make the three GHCR
**candidate image packages** public once, then rerun the failed deploy.
Repository edits and a caller workflow are unnecessary. Keep private source out
of this public image path. [GitHub Packages visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

The deploy records the pinned images, provider target and persistent mounts in
the Actions summary. If an apply is interrupted, **Re-run failed jobs** on the
same run. The shared reconciler uses a durable GitHub Deployments checkpoint to
read back the original project before submitting more work. Keep those records
and retry the original candidate before migrating to a new one. The deployment
summary links the verified workspace. Sign in and finish its Vault setup there.

[GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) · [GitHub Deployments API](https://docs.github.com/en/rest/deployments/deployments) · [Railway token types](https://docs.railway.com/integrations/api#choosing-a-token-type)

## Runtime integration runner

The spoke operator runs the integration runner on a dedicated Linux host. Install
[gVisor](https://gvisor.dev/docs/user_guide/quick_start/docker/) and register the
`runsc` runtime with Docker. Build the reviewed
[guest image](../apps/integration-runner/Dockerfile) on the operator's build system
and give the runner the locally installed image's repository digest as
`PLATFOLIO_SANDBOX_GUEST_IMAGE`. Run
`pnpm exec tsx scripts/integration-sandbox.ts` from this repository with the
installation's `PLATFOLIO_SANDBOX_RUNNER_TOKEN`. Place its loopback listener
behind the operator's TLS gateway. On the spoke set
`PLATFOLIO_INTEGRATION_RUNNER_ORIGIN` to that HTTPS origin and use the same
runner token. A runner keeps one bounded container per prepared binding and
grants no guest network, host mounts, or credential store access.

Enable `PLATFOLIO_INTEGRATION_MARKETPLACE=on` for both API and site after verifying
the configured runner and provider bindings. A hub reviewer is configured by the
local issuer's `PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT`. The hub API uses
`gh attestation` to verify the exact tarball, signer, and stable tag. Official releases
use the public Platfolio repository's attestations when no GitHub read grant is configured.
Set `PLATFOLIO_INTEGRATION_ATTESTATION_TOKEN` to verify GitHub provenance for community
submissions. Community package control can also be verified
through the one-time npm dist-tag issued on the submission.

Before enabling this feature on an installation with existing provider connections,
review the Railway, GitHub, and Codex releases it will use. A hub team needs its own
Railway pin for new workspace authorization. A spoke can pin Railway and GitHub
for the workspace and override them per platform. Installation-level connection
actions and private support issue access use the workspace pin. Spokes without a
support worker can still enable GitHub for source and build tasks. Existing spoke
Vault grants can be reused. Hub
Railway grants acquired through an earlier bundle require renewed consent after
changing its exact release. Existing operations keep their pinned credentials and
resources. A separate connection revocation can use the last enabled exact
workspace release to retire a grant after disable. Manage installation bootstrap and registry storage
through the locked installation configuration.

The managed Cloudflare workflow uses a distinct worker-owned Vault grant for
each app and environment under
`customer-launch/integrations/cloudflare/<app-id>/<environment>`. The record
contains `zoneId`, `zoneName`, and the zone-limited API token. The Vault operator
maintains the grant. If the worker policy predates integrations, apply the
reviewed launcher policy through the existing operator policy recovery procedure
before accepting the worker. The Cloudflare plan binds the authorized zone and
observed routing record to the active integration revision. Domains continues to display
DNS propagation, HTTPS issuance, and application endpoint checks independently.

For a private npm scope, the Vault operator can grant read access to an exact
package through `customer-launch/integrations/npm/<sha256-of-package-name>`.
The record contains `name` and a registry read token. The worker uses the grant
for npm intake and returns the artifact bytes to the owning spoke API.

On an approved runner, use
`pnpm exec tsx scripts/integration-sandbox-smoke.ts` with the installation's
runner origin and token. The probe exercises a disposable guest and checks
network isolation, credential withholding, and the provider broker.

### Review a private staging catalog

Set `PLATFOLIO_STAGING_CATALOG_POLICY` in the protected staging hub environment.
Use its exact `installationId` and `apiOrigin`, the rehearsal `teamId`, and
map each permitted catalog namespace in `signers` to its GitHub `repository`,
numeric `repositoryId` as a string, and `buildWorkflow` path. The signer must
test, package, and attest the exact manually dispatched staging build. Its
Actions artifact carries the signed manifest and the archive named by the
manifest's digest.

In **Administration → Integration reviews**, upload both files under
**Import signed catalog candidate**. Review the exact evidence, approve for
staging, and use **Marketplace → Installed** in the configured team to review
and activate the Cordis pin. Supply the catalog's private settings through
`PLATFOLIO_STAGING_CATALOG_SETTINGS` before activation. Set a declared
database credential reference to `platfolio:database` to use the installation's
PostgreSQL database. The runtime creates a schema for the approved catalog and
scope when it mounts the plugin. The plugin owns its migrations and table layout.
The staging team and the installation-wide catalog use distinct schemas.

Send tests to `/api/v2/staging/marketplace/catalogs/{catalogId}` with team
operator authorization or the optional `X-Platfolio-Staging-Catalog-Key`
header. The key reaches the private catalog transport. Each provider still
checks publisher and team owner authority, and the public directory and MCP
keep their ordinary release visibility. Signed-in team owners who can review the
admitted candidate can also use **Rehearse catalog operation** on its review
page. Enter a team-relative catalog operation and the JSON body for a POST.
The catalog receives the operator session and applies its normal authorization.
Successful JSON responses download directly to the operator. Treat responses
with publisher credentials as secrets. Withdraw the admission or disable the
pin to end access.

### Rehearse Server through the staging candidate lane

The candidate build uses the protected Integration workflow after the exact
staging checks succeed. A push changing only `integrations/server/` can use
the running staging hub and skip the hub image build and deployment. Mixed
changes deploy the matching hub build before generating a candidate. Opt in with the
`PLATFOLIO_STAGING_CANDIDATE_TEAM` repository variable for the intended team and
the staging environment's policy, dedicated storage write grant and native
signer listed in [environment.yaml](../environment.yaml). The build verifies
its own source policy, signs the native artifacts and attests the build
receipt. Intake also verifies the successful conclusion of that exact workflow
attempt. The private R2 bucket requires conditional creation. Set the policy's
`artifactBase` to the exact S3 endpoint followed by the bucket and object prefix,
with a trailing slash. The builder reads objects back with its scoped upload
grant. The staging API verifies candidate manifests and native distributions
with separate bucket-scoped read-only credentials in the protected staging
deployment environment. Stable artifact downloads continue to use their
publisher origin.

Configure `PLATFOLIO_STAGING_INTEGRATION_POLICY` with the exact installation
and API origins, allowed teams, repository identity and ref, validation and
build workflow paths, artifact base, and the public native publisher ID.
The staging hub bootstrap policy must include a dedicated additional
publisher for that base. Keep the candidate and rollback bytes available throughout
the rehearsal. The interactive lane uses staging reviewer and team-owner decisions.
To enable automatic delivery, add a `delivery` object to the staging environment's
`PLATFOLIO_STAGING_INTEGRATION_POLICY`. Set `teamId` and `fleetId` to an existing
permitted team and native-trusted fleet. Set `spokeId` and `workspaceSite` to the
verified Server rehearsal workspace and its HTTPS origin. This policy reconciles
the exact successful `staging` workflow run, and its status is available in
**Marketplace → Installed** and **Integration reviews**. SHA, runner and workspace
readbacks are required before it reports success. [Staging rehearsal workflow](../design/workflows.md#rehearse-a-staging-integration-candidate)

Runners fetch the assigned native package and detached signature from the owning
installation using the enrolled runner key. Keep storage credentials in the
installation's protected environment. The updater retains the verified bytes
and continues to use its enrolled identity after a native rollback. Move an
older fleet to this transport through an approved bridge release signed by
its existing native publisher. Retire the old direct storage grant after
the enrolled updater successfully verifies a relay download.

Planned runner restarts keep the separate gateway ownership service and its
running proxy available. An uninterrupted rolling update requires both pins
to support the separate service. A first upgrade from an in-process gateway,
or rollback to one, changes the process that owns the VIP and needs its own
availability check.

Use `pnpm run runner:rehearse:three /path/to/local-profile.json` for the full
scenario. Add `--revocation-only` to install the signed baseline on a fresh
fleet and check that the same TLS endpoint serves a sustained 404 after
revoking a member. Use `--resume-revocation` for a provisioned fixture
whose evidence shows that revocation has yet to begin.
Use `--rollout-only` to require every probe to pass across an upgrade,
rollback with the candidate source blocked, fresh download after rollback,
and final rollback. Configure `fixture.privateCandidateBase` to require
enrolled runner downloads from a fixture that denies direct candidate reads.
The driver checks signed downloads after deleting the candidate cache from the test path.
The profile supplies an absolute driver executable and argument
list, a driver-owned fixture object, three distinct runner IDs and native
targets, exact baseline and candidate release/native/proxy digests, an HTTPS
probe URL and trust file, responsiveness thresholds, a new evidence
directory and cleanup policy. See the validated schema in
[the Server rehearsal profile](../integrations/server/rehearsal/profile.ts).

The driver takes a fixed action name followed by the profile path and
returns one JSON status with the disposable scope, persisted workspace pin,
operation ID, observed active gateway, rollout phase and three runner
readbacks. **Provision** must create or verify an isolated environment and
bring up the real rehearsal spoke at the baseline. **Upgrade**,
**rollback_without_candidate_source**, **fail_next_assignment** and
**recover_baseline** use the local hub review and signed updater. The
proxy fault actions pause the current owner while retaining the previous
fault, **restore_proxies** removes both faults, and **revoke_workload_route**
removes the approved binding. **Observe** collects fresh evidence without
changing the environment. **Cleanup** uses only the resources owned by this
rehearsal. The orchestrator independently checks the TLS certificate, response
and outage budget while the driver operates. Drivers and local profiles must
use disposable infrastructure and a real Platfolio spoke workload. Keep
secrets in the driver's credential store.

The [libvirt driver](../integrations/server/rehearsal/libvirt-driver.ts)
uses three disposable Linux guests and the QEMU guest agent. Supply a private
libvirt network with a reserved wildcard IPv4 address, guest agent access,
one fresh disk per guest, and a resolver on that network that points the
workspace suffix to the reserved address. Guests need systemd and access to
their distro's Docker, Compose and Keepalived packages and the pinned Platfolio
images. The driver checks the declared disk, network and guest address
before contacting a guest. It uses a local test CA and the real retained,
attested Platfolio spoke manifest.

Prepare the profile from an operator-owned test directory. The setup JSON
contains `fixture` with the directory, libvirt network and connection URI,
bridge address, API port, workspace name, workload runner hostname, DNS suffix,
floating IP and inventory path. Keep the workload on the standby that will
retain its proxy during the two gateway pauses. Each `nodes` entry declares the guest domain, disk, hostname, address and
native target. Set `probe` and `cleanup` as in the profile above. For a private
resolver supply `probe.dnsServer` and the site's `/status` URL.

```sh
pnpm exec tsx integrations/server/rehearsal/prepare-libvirt.ts \
  "$setup" "$attested_workspace" "$baseline_packages" "$candidate_packages" "$candidate_version"
pnpm run runner:rehearse:three "$rehearsal_dir/profile.json"
```

The setup signs the four native targets with disposable local keys. The
fixture supplies the candidate evidence to the local review store so it can
exercise the real review, activation and native update without a GitHub build.
Publication and hosted receipt verification have their own acceptance checks.
The candidate intentionally loses access to its source only after the first
upgrade verifies. Retain the task directory and driver log on failure. If
the probe process stops while the first upgrade is in progress, run the same
profile with `--resume-upgrade` while the original fixture is still running.
The log marks the observation gap and preserves the earlier samples.
The driver closes the local hub and restores its proxy faults at cleanup, and
leaves the disposable guests available for inspecting their journals.

The focused routing test also checks a signed three-runner rollout and
rollback with a local HTTPS workload fixture. The single-guest native test
checks an actual package upgrade and downgrade. Use the full rehearsal to
verify the production control-plane wiring and real network election together.

### Provider-issued shared-service credentials

A provider opts in by declaring the unset runtime input `SHARED_SERVICE_PROVISIONER_TOKEN`
on its single public Compose service. Platfolio generates one scoped 32-byte bearer value
in the spoke Vault and supplies it to that service. Adapters can keep using their existing
managed resources and output definitions.

A consumer's shared dependency declares `credentialOutputs` by name, with each value
classified as `value` or `secret`, and maps them to unset runtime inputs. The existing
`origin` output comes from the verified provider deployment. An owner approves the running
workspace service through Dependencies. The spoke sends a bearer-authenticated HTTPS POST
to `/.well-known/shared-service-credentials` on that approved origin. The JSON fields are
`version` (1), `bindingId` (64 lowercase hex characters), `capability`, `contractVersion`,
and `outputs` (the requested names and classifications). The binding ID is stable for
the same provider service and consumer environment. The provider verifies its own capability
and output contract, reuses the resource on replay, and issues only permissions that it owns.

The response contains `version`, `bindingId`, `expiresAt` (UTC ISO 8601), and `outputs` (an
exact dictionary of the declared names and nonempty strings). The worker verifies the response,
retains it in Vault, and supplies only the approved mappings. Reapplying a currently approved
binding uses the Vault receipt until the credential is close to expiry. Provider-side access
can be revoked where the grant was issued.

## Review an interface change

Run `pnpm run design` and open [the workspace](http://127.0.0.1:4328/viewer).
Use [the design guide](../design/README.md#interactive-review) to select a state.
Use these checks from the repository root with the repository's Chromium installation.

| Command | Evidence |
| --- | --- |
| `pnpm run ui:check` | Compare the Astro presentation trees and transitive imports. Show existing debt and reject new errors or obsolete baseline entries. Use `--watch` for repeat checks, `--changed` for affected dependencies or `--strict` to fail on existing errors. |
| `pnpm run ui:test` | Test source rules, route priority, comparison logic, baseline and evidence handling. |
| `pnpm run ui:parity` | Build the design site, ordinary web gateway and isolated web gateway with simulated inputs. Compare indexed screens and supplemental routes in Chromium and write a report. Use `--no-build` only with current outputs. |
| `pnpm run ui:report` | Regrade the last matching browser evidence and verify the generated report. |
| `pnpm run ui:verify` | Run design verification, validator tests, source checks, a fresh full browser comparison, indexed actions and viewer readiness. Use `--recorded` to regrade existing paired captures when the measured inputs and actions are unchanged. Design replay still runs. |
| `pnpm run design:check` | Require a workflow for each screen, HTTP operation and MCP tool. Check every page adapter, scenario, transition, historical reference and handoff. Generate `test-results/design/coverage.json` and `impact.json`. |
| `pnpm run design:test` | Exercise the typed fixture transport, linked data and permission failures. |
| `pnpm run design:parity` | Build both sites, open every workflow and route link, and compare text, controls and computed styles on account notifications, Apps, Deployments, Domains, Activity and the acquired release Vault input and restart pages at all fixed widths. Exercise the undeployed domain empty state. The web gateway uses a local synthetic API. |
| `pnpm run design:replay` | Build the design site, replay browser actions and open every screen in both themes at all three fixed widths. Use `--journey` for a focused development server replay. Read `test-results/design/replay.json` for the matrix or `journey.json` for focused runs. The accompanying `navigation.json` separates direct visits and reloads from link and form navigation. A shared destination lists its candidate screens without claiming acceptance for any of them. |
| `pnpm run design:capture --screen=dashboard-ee4d911e` | Capture a full screen. Add `--region=header` for a named region. Omit the screen argument to capture all interactive states. |
| `pnpm run design:verify` | Run catalog, fixture, Astro and browser checks. The repository gate also runs the historical mockup checks. |

After a full replay, `test-results/design/workflows.md` lists responsive checks, sessions with
recorded interactions and unambiguous arrivals by workflow. Each workflow needs a session
started on one of its screens and a link or form that reaches another unique address in that
workflow. A shared journey can exercise more than one workflow. Inspect the examples and
the full sequence in `navigation.json` before assessing a specific path. Use `test-results/design/comparisons.md` for grouped links and review notes. The light-theme
sweep at each fixed width writes `comparison-desktop.json`, `comparison-tablet.json` and
`comparison-compact.json` in the same directory. These checks use visible text, disclosure
state and editable controls. They exclude hidden request IDs, password fields and URL prefixes.
When distinct states match, inspect the fixture and the shared control before changing
`comparisons` in `design/index.yaml`. A comparison does not approve the design.

Use the impact report to select affected previews and comparison screens. It follows static imports and can include conditional dependencies. Inspect intermediate widths, keyboard focus, zoom, reduced motion, text overflow and dock state. Keep captures in the ignored results directory. Record the tested actions, direct visits and outstanding discrepancies separately. The viewer always uses HTML. The archive contains the [original artwork](../design/mockups/README.md) and [standalone composed captures](../design/reference/composed/). Record the basis and finding in the screen’s `visualReview` entry. Preserve the archive and its original checksums. A successful direct visit to a scenario cannot establish that every transition works.

### Investigate UI parity

The **Page files** tab and `page-files.csv` compare every relative path under
`apps/web/src/pages` and `design/nav/src/pages`. The gate rejects missing or
extra files and directories, symlinks, differing endpoint methods and Astro
source drift. The only generated adjustment is the path to a relative import.
A rendered screen, injected route or baseline entry cannot satisfy this check.

Use `pnpm run ui:check --against origin/staging` to verify a branch before merging.
The validator checks the web and design trees in the candidate commit against the
reference commit’s web paths and the local file pairs. It prints both revisions and
every discrepancy, including files missing from the commit and uncommitted page edits.
The **Page files** tab, `page-revisions.csv` and JSON include the Git comparison.
Use the same flag with `ui:parity` or `ui:report`. The reference is resolved locally
and never fetched or checked out by the validator. Ordinary `ui:check` reports the
current branch and committed inventory while allowing local edits. Revision
findings distinguish missing paths and mode differences from pending edits.
Editing both handlers at one relative path counts as one pending path and two
uncommitted files. The report separates local file differences from blocking
revision findings. The working tree comparison always runs, including for
filtered reports. A local pass does not establish staging readiness.

After editing an Astro handler, review its dependencies, register new page paths
in `design/nav/routes.mjs` and the design index, then run `pnpm run design:sync`.
This replaces the design copies of the listed Astro files. Review the diff. Remove
retired files explicitly. Keep fixture behavior in the design transport, middleware
or server adapters. Pair new TypeScript endpoints manually so production credentials,
callbacks and remote calls stay out of the viewer.

For identity comparisons, have Docker running with the exact image from
`apps/identity/Dockerfile` available locally. The test uses Bash, a JDK supporting
Java 21, and `zip`. It runs an isolated loopback Keycloak realm with a test-only
forms provider, the production theme and synthetic challenge contexts. It compares
fresh renderings against the stored offline documents. Missing prerequisites fail
the comparison. Ordinary viewer sessions require no running Keycloak service.

Use the verification commands as the source of parity findings. If a deviation
requires a separate search, recount or browser check, reproduce it in
`ui:test` and extend the validator. Start with `pnpm run ui:check`. Use
`pnpm run ui:parity --workflow 1.4` or `pnpm run ui:parity --component ScopeHeader` to
compare selected pages. The commands also accept `--screen`, `--page` and `--changed`.
Combine filters to take their intersection. The default change base is the merge base
with local `origin/staging` when available, otherwise HEAD. Use `--base ref` to override
it. Changes to global routing or fixture infrastructure select the whole catalog.

The full browser run writes `test-results/ui-parity/report.html`. Filtered commands
use a separate directory ending in `-focused`. Repeat the same filters with
`ui:report`. The report checks the input digest, screen selection, six matrix cells
and referenced evidence. The verification commands check node samples and counts
against their detail files, reconcile the CSV inventories with the measured
results, verify the summary links and exercise the generated report filters in
offline Chromium. Missing evidence and inconsistent outputs fail the command.
The JSON, CSVs, node differences and screenshots are local
review artifacts. Keep the directory together. Do not commit the captured pages.
The viewer links assume the standard local viewer port.

On Linux, fresh full verification uses network isolation automatically when
an unprivileged namespace with working loopback is available. Other hosts use
ordinary loopback. The choice is made before capture and never retries a failed run.
To require isolation explicitly or prevent host network changes from interrupting Chromium with
`ERR_NETWORK_CHANGED`, run `pnpm run ui:verify --isolate-network`. Each
browser phase runs both Astro sites, the fixture transport and Chromium on
loopback in a temporary network namespace. The pinned Keycloak renderer
uses Docker's host loopback in a separate group. Both groups write to the
same run and use the same evidence and failure rules. This option requires
`unshare`, `ip` and permission to create an unprivileged user and network
namespace. It fails if isolation cannot be established. For a focused
comparison use `pnpm run ui:parity --isolate-network --screen <id>`.

Retain the previous `report.json` outside the output directory before a new run.
Run `pnpm run ui:verify --compare-run path/to/report.json` to measure all screens
and account for every previous failure. For a change confined to grading or
reporting, `pnpm run ui:verify --recorded --compare-run path/to/report.json`
runs the same checks against matching saved measurements. The full gate rejects
filters. Focused comparisons accept `--compare-run` on `ui:parity` or `ui:report`.

The command and `summary.md` group resolved cases, outstanding failures and
regressions by previous and current verdict. The generated `resolution.csv`
lists each affected ID, its findings and supporting actions. The screen and
supplemental route IDs must match exactly. Historical results cannot approve
a current difference. Keep the original directory to retain earlier screenshots.

Read the **verdict** before the entry or rendering result. The initial comparison
uses synthetic API records. For every difference the validator repeats the
comparison with matched inputs. **Controls** repeats preview setup in the web
browser. **Inputs** uses an isolated web build with optional view data or
synthetic capture. Neither replay on its own proves production reachability.
A proposed view can render correctly while the production loader omits its data.

Declare a task on the affected screen in `design/index.yaml`. For example, a
no-results preview can declare the following task.

```yaml
parity:
  journey: search
  region: header
  reason: Open search with the selected scope and query
```

Keep the action independent of the preview initializer. Implement the user
steps under [reach.ts](../design/nav/test/ui-parity/reach.ts) with ordinary
browser controls. The production bundle calls the loopback API and renders its
own responses. Never supply missing product markup or local page inputs in this
test. `route` records a URL that must work on entry. `outcome` records an
unverified return from a preceding action. Both stay open while the initial
difference remains. Replace an outcome declaration with a real journey once
its preceding submission is supported.

For a durable, authenticated result, set `resultActivityTeam` to the
team slug in the indexed scenario. This adds a required check. The validator
compares the expected message on both sites, navigates the web application
to Activity, submits its filter, checks for a leaked notice, follows the
event link and compares the returned page at all six sizes and themes.
Removing the declaration while the record is present fails the browser run.
A result with a separate interaction must also pass that interaction's
independent journey. See `saved-results.csv` for each return path.
These checks cover reading a verified record. Keep tests of the originating
transaction separate. A transient confirmation without a durable record
still requires the original form submission.

For browser capabilities, simulate the boundary only. Feedback tests feed
an invented display stream through the product capture and redaction code.
Railway tests submit an example value to an ephemeral local worker. Never
use an operator's screen, credentials or external services in parity runs.

A **verified-fixture** requires two independent observations. The pages match
when preview setup is removed, and the ordinary web controls reproduce the
initialized preview at 1440, 768 and 360 pixels in both themes. A named
`exception` requires six additional exact comparisons. **isolated-fixture**
means the only remaining change was the synthetic SMTP password protection,
local provider destination or fixture-only Chat registration. The validator
captures the original documents first, then changes only the declared feature
in the preview for this last comparison. It never requests display capture.
See [the evidence rules](../design/nav/test/ui-parity/isolation.ts).

Open `report.html#resolve` for the outstanding cases. Use
`fixture-review.csv` for the per-screen breakdown of declared tasks
and `screens.csv` for every verdict, including obsolete declarations.
`ui:parity` and `ui:report` exit nonzero for unexplained differences, stale
declarations, missing evidence and incomplete journeys. Keep `screens/`,
`controls/`, `states/` and `journeys/` together. Use `--no-build` only with
current builds. After changing just the independent actions or their feedback
API simulation, run `pnpm run ui:parity --recheck-journeys` with the same
filters and unchanged builds. A different screen selection, application,
preview initializer or contract requires fresh entry captures. Use
`pnpm run ui:parity --repeat-entry` with the same selection to investigate
additional unexpected or incomplete entries. This records two more ordinary
captures separately, preserving the initial observation and the failing gate.
The report flags two clean repeats as `unstable-entry` for investigation.

1. Start with unverified and routing outcomes. Compare HTTP statuses and destination
   paths, then inspect the fixture or gateway handling. A missing body, failed script
   or unimplemented operation cannot demonstrate a successful comparison.
2. Inspect **different** screens first for product drift. These differ even in a
   second comparison without the preview initializer. **Initializer** indicates
   that the second run matched. Review the original prefill, focus, disclosures or
   simulated interactions. **Seeded** identifies a decision or post-action outcome
   supplied by the preview. Check the actual transition using `design:replay`.
3. **Handoff** requires the production gateway to challenge the anonymous visitor,
   preserve the intended destination and render the same signed-in gateway page as
   the design build. Check the external document against its own scenario. A gateway
   match gives no evidence of pixel equality with an external application.
   Workflow 3.5 compares the actual web handlers. Keycloak comparisons cover
   challenge presentation only. Third-party consent, mail delivery and provider
   execution still need independent acceptance. Direct route probes borrow the
   parent fixture and do not add new catalog screens.
4. Use Handlers to compare resolved dependencies and slots. Source findings identify
   individual occurrences, including existing issues shared by both applications.
   Review numeric CSS dimensions, breakpoint rules, script changes and missing
   region markers in their actual layout before deciding whether to change them.
5. Keep repairs in the shared source. Rerun the affected workflows and inspect
   controls outside the changed graph. The existing browser journeys remain the
   acceptance evidence for real interactions and successful recovery.

The repository gate runs `pnpm run ui:verify` once, including validator tests,
static checks, fresh builds, the entire browser matrix and report verification.
All indexed screens and supplemental routes participate. A failing comparison
stops `pnpm run verify` without retries or reuse of recorded captures.
Keep the previous report directory elsewhere before running the gate.
[The baseline](../design/ui-baseline.json) is empty. Keep it empty. A validator
test requires zero structural errors independently of the baseline. Review items
such as shared breakpoint values remain visible. Run `pnpm run ui:check --strict`
to check the whole source inventory, including any recorded errors. The full
browser comparison exits nonzero for remaining differences, missing evidence,
unverified screens and routing discrepancies. `ui:report` checks the recorded results and returns the same failure status.

### Viewer readiness

Run `pnpm run ui:verify` locally from the repository root. This includes
`design:verify` once. It does not run the repository backend suite or use deployed
services. The existing local Keycloak theme renderer still requires Docker.
A full run starts isolated fixture sessions for indexed actions separately
from the screenshot comparisons. No action is retried to clear a failure.

Use `pnpm run ui:components` to review the component differences from a full run.
The paired region inventories and control counts in `design/ui-components.json`
come from the original approved staging captures. Each screen has six cells.
A missing cell, missing region, changed role, state flag or count fails verification.
This covers observed entry states. It cannot prove an unexercised interaction.
To reproduce the initial import in an empty output location, the create-only
`design/nav/test/ui-parity/component-reference.ts` script takes the preserved
capture directory and the Git commit containing its approved fingerprints.
It verifies every cell before writing the matrix.

For the #288 staging reconciliation, keep the original full reports from
`70301bcb5` and `b09a8c42d`. After building both applications, run
`pnpm exec tsx design/nav/test/ui-parity/staging-study.ts <prior> <merged> <empty-output>`
with those directories. The study checks the two input signatures, measures
the changed entries again and reconstructs the former presentation in disposable
browser documents. Every previous fingerprint must match exactly before the
study writes proposed references and `credit-audit.json` under the output
directory. Each audit entry identifies the cause, both fingerprints and the
old and new control profiles. The [staging change audit](../design/reference/ui-parity/priority-credits-b09a8c42d.json)
records the 1,500 attributed cells. Keep the originals in Git. Applying a reviewed
candidate requires a fresh full verification and action comparison. This
procedure grants no human design acceptance.

An action in `design/index.yaml` requires a label, destination screen and kind
(`open`, `submit` or `recovery`). By default the label is the exact accessible name.
Use `control: { role: link, name: "Your workspaces" }` when the displayed name
differs from the action description. Supported roles are link, button, menuitem
and tab. Add `region` for repeated controls or `menu` for the accessible label
of the enclosing disclosure. Replay opens the named disclosure with a trusted
click before resolving the control. Submissions default to button. An ambiguous address needs a distinguishing
`expectedHeading` or an exact match in both browsers to a unique approved semantic tree. Missing, disabled and ambiguous controls remain unresolved.
An alternate link is a diagnostic hint only. The validator never follows the
expected address to manufacture an arrival.

For bulk repairs, preserve the first full run outside its output directory.
Build the local web and design applications from current sources. Run
`pnpm run ui:repair inventory --from <original-run> --out <inventory>`, then
`pnpm run ui:plan --inventory <inventory>`. Review the suggested names,
disclosures and additional graph edges in `plan.json`. Use the same command
with `--write` to apply the suggestions to the unchanged catalog. The planner
cannot certify a transition. Run `pnpm run ui:repair actions --from <original-run> --out <actions>`
for paired clicks and `progress.json`. Historical outcomes come from the original
`actions.csv` checked against that run’s JSON identities, outcomes and totals.
The comparison rejects missing original actions. Current captures must satisfy
the current validator even when their earlier evidence used another format. Run the complete gate for acceptance.

Use `pnpm run ui:diagnose --graphs --actions <original-run> --focused <actions>`
to preview workflow reachability after editing memberships. The diagnostic takes
fresh action rows from the focused directory and uses the original run elsewhere.
It reports regained and lost screen IDs and groups of screens needing entry
paths. A new unreachable screen is reported as lost. Only the full gate establishes
current coverage.

On Linux, the repair command uses the same network split as the full gate
when user namespaces are available. Run it from the host so the issuer can
publish its temporary Keycloak port on host loopback. The validator runs
the remaining browsers and gateways together on isolated loopback.

Use `ui:diagnose --page <page-id>` to see shared buttons and matching links
by page, or `--label <action-label>` to see the source, destination and
regions containing potential navigation steps. Supply both the inventory
and the action run. A candidate from discovery still needs a paired replay.

Use `--full test-results/ui-parity` on the actions command to compare the
fresh full run without clicking twice. `pnpm run ui:diagnose --inventory <inventory> --actions <actions>`
groups unresolved tasks with controls and outcomes from the two applications.
For a reference change, run
`pnpm run ui:repair matrix --explain --from <original-run> --out <new-directory> --screen <id>`.
Include each screen consuming the changed fixture, including subsequent
operations and their return links. The command writes a separate inspected
tree per theme and width under `details/`. Verify the current tree against
its capture hash and attribute the entire difference to the intended change.
An example is the [Starter Worker return link audit](../design/nav/test/server-return-study.ts).
Keep the original hashes and confirm every affected transition separately.

Use `--explain` with a focused actions run to capture destination screens
separately. For ambiguous arrivals, `ui:diagnose` shows the first difference
between the approved entry and the clicked page. The full examples are in
`groups.json`. A direct capture must match the approved semantic hash to
serve as a reference. It cannot pass a click. The `arrivals.json` report
distinguishes identical sibling states, other indexed states and arrivals
without an exact match. For a filtered run, add `--partial` to `ui:diagnose`.
Use `pnpm run ui:diagnose --actions <complete-action-report> --bridges` to
find potential missing intermediate screens. Suggestions use captured actions
that still match the index. Review the task and scope before adding a screen.
Only a fresh in-workflow check establishes reachability.
Add `--siblings <new-file.json>` to the graph diagnostic to list every
required entry's address, candidates, exact approved desktop light semantic
matches and missing references. Identical presentations require independent
journey evidence. The inventory does not accept a transition.

Use `pnpm run ui:diagnose --branches --inventory <paired-inventory> --actions <complete-action-report> --probe <new-directory>`
to click paired local links from reachable screens. The diagnostic groups unique
arrivals by workflow and separates sibling states sharing an address. Its
`probes/` and `suggestions.json` never count as verification. Check scope and
intent before authoring an exactLink action, then capture the indexed journey
with `ui:repair actions` and recompute the workflow graph.

Use `pnpm run ui:diagnose --paths --workflow <id> --inventory <paired-inventory> --actions <complete-action-report>`
to look beyond existing actions for shared controls on intermediate screens.
Optionally supply `--focused <action-directory>` to use a newer diagnostic slice.
The report prefers fewer untested links and then fewer steps. Each candidate
shows how many states share the target address. A null suggestion means the
paired links and recorded actions did not yield a path. These suggestions
never contribute to readiness or change the catalog.
Use `--destination <screen-id>` on the actions command to check every source
that leads to the same screen, including its other outgoing controls.
Use `--workflow <id>` to measure the gaps in the index and in the graph of
verified clicks separately in `workflow.json`. Both graphs start at the indexed
entry and stay inside the workflow. An unreachable screen fails this check.
If a clean, isolated local run is interrupted, preserve its output before
using `pnpm run ui:parity --diagnose-interruption` on the same revision.
This command keeps completed records, including failures, and captures
only missing records. It requires the original builds and an unchanged
selection and input signature. Its exit status is always nonzero. Its
report is diagnostic only and cannot be used for recorded verification.
Run a fresh `pnpm run ui:verify` for acceptance.

For each fully measured workflow, `graphs.json` groups screens needing an
incoming link under `requiredEntries`. Each group needs at least one new
entry even if every existing action starts working. The `blocked` list shows
existing actions from reachable sources to currently unreachable targets.
`unverifiedEntries` uses only proven clicks. These groups can overlap across
workflows, so their counts should not be summed as unique missing links.

When multiple states share an address, use `pnpm run ui:addresses --inventory <inventory> --run <full-run>`
on matching captures to identify what distinguishes the states. Bind an
explicit `expectedState` in the index when the result depends on the actor or
the records carried through the click. Check visible content, valid action
targets and unavailable controls in both browsers. For instance, returning
from a member list must preserve membership and a finished launch must stay
ready. Never load the destination fixture in place of following the link.

Open `test-results/ui-parity/report.html` and filter by **Unconfirmed actions**
or **Layout or accessibility**. The visual verdict alone cannot establish
workflow completion. Filter by **Disconnected in index** to see missing paths
before execution, or **No confirmed path** for the recorded outcomes. The sibling
`readiness.md` lists every unresolved edge. The `actions.csv` inventory includes
both outcomes and candidate link names.
`readiness.json` separates graph gaps present in the index itself (`disconnected`)
from missing paths through successful interactions (`unreachable`). Both graphs
start at the workflow entry and stay within its membership. Independent action
tests do not prove a continuous journey. Retain the multi-step design replays.

Run `pnpm run ui:impact` for a changed-file inventory in
`test-results/design/changes.json`. Use `--base <ref>` to change the Git base.
Use `pnpm run ui:parity --component <name>` for focused fresh paired captures.
After a complete run the following commands filter the current measurements
without starting servers. Each accepts `--workflow <id>` or `--screen <id>`.

- `pnpm run ui:interactions` lists failed actions and unreachable members.
- `pnpm run ui:responsive` lists measured layout defects.
- `pnpm run ui:accessibility` lists automated accessibility findings. Text contrast
  checks apply to sampled text on known opaque solid backgrounds.
- `pnpm run ui:regression` compares the candidate with the approved reference.

The control state inventory records visible roles, regions and observed states.
It cannot infer which unobserved product states should exist. Declare new scenarios,
distinguishing comparisons and workflows in the index. Keep action-specific
setup, recovery and focus checks in the browser journeys.

The parity servers pin the JavaScript date to the approved staging capture
instant, independently of the fixture event timestamps. Real network timers are unaffected. `pnpm run ui:clock` requires the
built design site. It compares key creation and rotation in two isolated
sessions and verifies that a one-minute offset changes the accessible expiry.

The source error baseline remains empty. The separate `design/ui-approved.json`
holds design pixel and semantic fingerprints for each screen, theme and width.
`pnpm run ui:reference <approved-commit> --check-source` checks product files
against Git. The initial import allows only explicit default action kinds, type-only
catalog edits and verification changes. Without the flag, the command requires
a complete capture and creates the reference exclusively. It cannot overwrite it.
Use `--candidate` for a verified candidate under `test-results/ui-parity/` instead.
For later approvals review the affected entries of `candidate.json` against the
previous reference. Do not promote captures from a failing workflow to silence
a discrepancy. The regression comparison is sensitive to rendering environment,
including fonts and browser version. On Ubuntu install `fonts-noto-core`,
`fonts-dejavu-core` and `language-selector-common`
alongside the Playwright Chromium dependencies. The hosted verification
action checks the approved font hashes and the actual Chromium fallbacks
for ↗ and ⌘ before capture. Run `pnpm exec tsx design/nav/test/reference-fonts.ts`
to diagnose the same settings locally.
A fallback change can affect the layout and the action destination hashes
even when the primary web fonts load successfully.

Astro generates scoped CSS attributes from absolute shared template paths.
The island input validator compiles each registered template in the current
checkout and maps its exact attribute back to its original reference key.
Register new scoped island owners in `design/nav/test/ui-parity/island-scope.ts`.
Unknown or ambiguous attributes fail inspection. Template changes and product
input changes remain subject to the existing reference comparison.

To measure repeatability, keep the entire first results directory and use
`pnpm run ui:verify --compare-run path/to/first/report.json`. With matching
input and journey signatures the validator also writes `stability.json`.
Changed outcomes, fingerprints, visual verdicts, observed states or layout
and accessibility findings fail the comparison. Preserve both runs. A second
measurement cannot clear a failed first observation.

## Demogen acceptance

[Issue 752](https://github.com/fractalsynapse/platfolio/issues/752) adds repeatable local captures of workflows 1.1, 1.2 and 9.1. The development harness prepares isolated hub and private spoke stacks. Only synthetic local account data and a harmless text attachment belong in demos. No paid operation, publication, provisioning or deployment belongs in the scenes. Retain generated media in private storage outside Git.

Use the Node version in `.nvmrc`, the pinned pnpm and Docker Compose with `!override` support on Linux.

```sh
pnpm install --frozen-lockfile
pnpm run demo:acceptance
```

The command downloads `@fractalsynapse/demogen@0.1.7` from npm, verifies the pinned tarball integrity, and pulls the matching `ghcr.io/fractalsynapse/demogen:0.1.7` image by manifest digest. The report records the installed version and artifact identifiers. To test a local candidate, set both `DEMOGEN_TARBALL` to the local package path and `DEMOGEN_IMAGE` to the matching local image. See the [Demogen build instructions](https://github.com/fractalsynapse/demogen/blob/staging/README.md) for preparing a candidate.

The script replaces loopback ports in a temporary override and uses a unique project name per stack. It derives the starter version from the current catalog seed. It checks the actual feedback attachment bytes and removes the isolated projects before changing caption copy, logo color and fade timing in a private scratch directory. It then checks standalone and hosted players with external networking disabled and renders both video formats. The local output in `.demogen/output` includes two archives, scripts, static sites, videos and a report. Set `DEMOGEN_OUTPUT` to a fresh private directory for repeated runs. Use `--capture-only` or `--feedback-only` for diagnosis. These skip qualification. To repeat the complete test use three different output directories and record the candidate revisions with the report. Inspect the candidate at normal speed for smooth motion, readable pauses and captions, unobstructed controls, visible native dialogs, correct final states, no exposed secrets and equivalent playback. Record the reviewer and decision separately. Manual CI runs on trusted branches and discards media with its ephemeral runner. It only prints sanitized status. Keep local copies for private review.

Provision the manual job on an ephemeral Linux Docker runner with the `demogen` label and access restricted to this approved workflow. Restrict the `demo-acceptance` environment to staging and main. With the candidate variables unset, the job uses the pinned public release. For a local candidate, set `DEMOGEN_TARBALL` to the preinstalled tarball path, `DEMOGEN_SHA256` to the expected hash and `DEMOGEN_IMAGE` to the local immutable image ID. Keep the runner unavailable to pull requests. The runner requires no package or image publication access.

The two projects prepare in parallel and queue their recording sessions to avoid encoder contention. The command fails on a source frame gap over 100 ms. Preserve the original sources privately using `DEMOGEN_EDIT_DIR` set to a fresh absolute path outside the checkout. After success, edit that copy's scenes and run `demogen composition build --all --format all --project "$DEMOGEN_EDIT_DIR"` with Platfolio stopped.

### Publish a tagged Platforms release from GitHub

Open **Publishing → Platforms** on the hub. Select the listing, find tags
in its public GitHub repository, and review the tagged Compose file. GitHub
Actions can build and push images first, write the exact public digests into
Compose, then tag that revision. The marketplace pins the tag's resolved
commit and verifies every image before adding the release. The first release
and its authorization use the existing publication review.

For automatic publication, activate the GitHub integration for the publisher
team. In **Automatic publication**, select a workflow file already present at
the tag and a prefix for eligible tags. The approved recipe fixes the GitHub
repository ID, Compose path, workflow contents and integration revision.
A later reviewed release with both automation fields empty disables the
listing's authorization. Disabling or changing the publisher team's GitHub
integration also suspends automatic publication until a new review.

In the approved GitHub workflow, trigger on pushes of matching tags. Set
`permissions: { contents: read, id-token: write }` on the publication job.
After the images are reachable, request an OIDC token with audience
`<hub-api-origin>/api/v2/publishing/github/platform-releases#<team-id>/<listing-id>`.
Send a POST to the URL before the fragment with that token as the Bearer
credential and JSON containing `teamId`, `platformId` (the listing ID),
and `tag` (the exact Git tag). Both IDs appear in the first approved
publication's operation. A successful response is the released version and
pin. Retry with a fresh workflow token if the registry is temporarily
unavailable. Existing release versions are immutable. A tag with changed
images, source or workflow must go through a new review.

The authorized job needs no marketplace credential or hosting access.
The [GitHub OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)
describes the GitHub workflow permissions and token request.

## Maintain human design reviews

Run `pnpm run design:reviews:check` to validate the YAML schemas and catalog references, then `pnpm run design:reviews:test` for isolated storage and assembled viewer checks. Both feed design verification. Run `pnpm run ui:verify` for fresh product comparisons, action evidence and graph coverage. A failed graph remains a failure even when all compared presentations match.

Use `pnpm run design:reviews:impact --json` to inspect changed, unverifiable or ambiguous targets. Counts represent observations across display combinations. A repeated fallback label is a possible ambiguity. Locate checks the element's context before resolving it. Use `pnpm run design:acceptance --strict` separately when every human decision is required.

The local service uses the Git display name for attribution, without cryptographic authentication. Inspect review-file changes in Git. A stale save requires refreshing the dock and reconciling the draft. If the writer crashes, confirm no writer is active before removing an abandoned empty `design/reviews/.writing` lock. Stage only relevant records. Never publish raw personal data or secrets in feedback. Keep archived records and preserve history when changing catalog identifiers.

### Verify a shared UI change

Use `pnpm run ui:verify` for fresh captures. Supply `--compare-run path/to/report.json` for the prior report. A pending protected comparison keeps this command red. Keep the output under `test-results/ui-parity` separate from the retained historical evidence under `test-results/288/evidence`.

Each command below accepts `--json`.

| Command | Evidence |
| --- | --- |
| `pnpm run ui:changes` | Unique combinations and overlapping variant counts |
| `pnpm run ui:attribution` | Local change chain, inventory digests and exceptions |
| `pnpm run ui:representatives` | Deterministic selection and image integrity |
| `pnpm run ui:behavior` | Paired action reconciliation and graph reachability for the current capture signature |
| `pnpm run ui:exceptions` | Full captured hierarchy and presentation comparison with the proposed changes |
| `pnpm run ui:references:prepare` | Validate the full run and prepare matching local evidence for the viewer |
| `pnpm run ui:references:check` | Protected file, proposal and decision history integrity |

Inspect `behavior.json` for individual old and current outcomes, and `shared-changes.json` for unexplained differences. The local preparation step writes no approvals. See [shared review](../design/reviews/README.md#shared-changes). Without the original local images, only the tracked inventory is available. Reconstruct evidence from the original sources before reviewing.

The first proposal uses the ten resolved feedback records. Its reconstruction scripts in `design/verification` are specific to these revisions. For a new batch, preserve the last effective reference and history first. Pin the starting, intermediate and ending sources, define the intended boundaries and invariants, reproduce the protected matrix, isolate each edit, then validate the complete change chain before selecting representatives and sealing a new package. Never regenerate the prior inventory from the working UI.
