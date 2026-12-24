# Locked plugin profiles

Platfolio operators assemble trusted npm, tagged Git, and local packages through the same Cordis registration boundary as the built-in capabilities. The base `cordis.yml` and role-specific `cordis.patch.yml` still describe the built-in graph. `.platfolio/plugins/profile.json` declares the external packages and their role and process scopes. The default profile is empty.

## Install and review a plugin

Run these commands from the Platfolio checkout. Review the profile and generated files before using them in a deployment.

```sh
pnpm run platfolio -- plugin add @example/hosting-adapter@1.2.3 --profile spoke
pnpm run platfolio -- plugin add git+https://github.com/example/platform-plugin.git#v1.2.3 --profile hub
pnpm run platfolio -- plugin add ../platform-plugin --profile spoke
pnpm run platfolio -- plugin list --profile spoke
pnpm run platfolio -- plugin update @example/hosting-adapter --profile spoke --source @example/hosting-adapter@1.3.0
pnpm run platfolio -- plugin remove @example/hosting-adapter --profile spoke
pnpm run platfolio -- plugin check --portable --digest
```

These commands illustrate sources and names. Each actual package supplies the role, process, and SDK compatibility it supports. Use `--process api,installation-worker` to narrow a package's declared processes and `--config '{"region":"us-east"}'` to set its declared inputs. Use `plugin build` to pick up changes in a local package. Run `pnpm run action:bundle` after changing the profile so the checked-in managed Action carries the same lock.

The loader accepts a repository-relative tarball written as `./plugins/my-plugin.tgz#sha256:<hex>`. Pack generated JavaScript and its package manifest with scripts disabled. The tarball digest is checked before unpacking. CI permits exact npm pins, HTTPS Git tags resolved to commits, and digest-pinned tarballs. Unpacked directories are for development. Plugins run as trusted code with the privileges of their target process. Review code and dependencies before building it, and keep credentials out of the authoring and generated files.

The build uses an isolated pnpm project with install scripts disabled. It packs local or tagged source into package artifacts and builds standalone ESM. Git tag movement is rejected for sources in the existing lock. The checked-in `profile.lock.json` includes the exact package declarations, resolved Git commits, and bundle digests. The adjacent pnpm lock records resolved packages and their integrity. Commit the authoring profile, both locks, and modules together. Runtime loads checked bytes without a package manager or source checkout. A build is a deliberate resolution operation. A deploy checks and uses the committed outputs.

## Author a plugin

`pnpm run plugin:sdk:build` builds the ESM SDK and declarations in `packages/plugin-sdk/dist`. Pack it from that package with `npm pack --ignore-scripts` for an external local consumer. The SDK exports `definePlugin`, provider and runner types, the current hosting provider contract version, and the extension lifecycle.

A package declares the factory in `package.json`.

```json
{
  "name": "@example/platform-observer",
  "version": "1.2.3",
  "type": "module",
  "platfolio": {
    "id": "platform-observer",
    "sdk": "^1.0.0",
    "entry": "./dist/index.mjs",
    "roles": ["hub", "spoke"],
    "processes": ["api"],
    "capabilities": ["extension"],
    "config": { "region": "string" }
  }
}
```

```ts
import { definePlugin } from '@platfolio/plugin-sdk';

export default definePlugin(({ config }) => ({
  async start(_context, signal) {
    const timer = setInterval(() => {
      if (!signal.aborted) process.stdout.write(String(config.region) + '\n');
    }, 60_000);
    return () => clearInterval(timer);
  },
}));
```

A factory returns the exact capabilities it declared. Start background work in the lifecycle hook so Cordis can abort and dispose it. Keep the executable bundle standalone ESM and use static imports. The API and workers check contributions at their registration boundaries. Custom browser routes and MCP tools require a product contract. A plugin can declare a `credentialRef` setting for its own adapter to resolve with its process-scoped grant. The loader supplies the reference only.

| Process | External contribution |
| --- | --- |
| Hub API | Installation provider registration and backend lifecycle |
| Spoke API | Hosting provider registration and backend lifecycle |
| Installation worker | Hosting provider registration and backend lifecycle |
| Support worker | Backend lifecycle under the support worker's existing permissions |
| Hub and spoke CI | Installation provider registration |
| Spoke managed Action | Runner binding for the provider named by the reviewed dispatch |

An adapter registration does not create a connection type or select it for an existing Railway workflow. The current Railway CI wrappers still supply Railway's target and credentials. A new provider needs its own target and approval contract before it can take those workflows over.

## Build and verify the same profile

Local Compose and the control-plane, installation-worker, and support-worker images read the same lock. This lock contains both roles. The gateway and the worker entry points select the relevant scope. The managed Action embeds the locked modules at bundle time. The image build checks the live API and compares the profile inside the image with the checked-out profile before publishing the image candidate. Hub and spoke CI verify the checkout's digest before deployment and verify the running API reports the same digest after deployment.

See [pnpm source types](https://pnpm.io/package-sources) and [frozen installs](https://pnpm.io/cli/install).

## Proposed hub launcher contract

Maintainer-approved revision `b3c583a56a570493e1f1cdd5fcff9d844de2d3a1` covers all three product contracts. The draft passed cross-contract validation and OpenAPI type generation.

This proposal extends the approved [launch workflow](../design-index.md#new-spoke), [review](../design-index.md#review-plan), and [deployment progress](../design-index.md#operation). The first-party package remains the default. A team owner may select a named, admitted build with a release tag and inspect the plugin names and versions before approving launch or update. CI-driven external spokes remain under their operator's deployment control after marketplace enrollment.

| Contract location | Proposed change |
| --- | --- |
| OpenAPI `listSpokePackages` and `getSpokePackage` | Preserve existing first-party access. A team-scoped read adds that team's admitted packages. Filter visibility before pagination and return the existing hidden-resource response for unknown or ungranted IDs. |
| OpenAPI `SpokePackage` | Add a display name and immutable build evidence consisting of release tag, source commit, exact service image digests, canonical installer recipe digest, and plugin profile digest. Include public plugin IDs and versions only. |
| OpenAPI `planSpokeChange` and its plan output | Bind the chosen package evidence to the saved plan, along with the existing team, target, workspace authorization, and release pin. Approval and retries act on that exact evidence. Withdrawal affects future selection. Resume reads the saved evidence and checks provider state before any write. |
| MCP `platfolio_list_spoke_packages` and `platfolio_get_spoke_package` | Expose the same team scope and evidence to callers whose grants allow the read. Use the same pinned plan and existing human approval to apply. |
| Sitemap launch, update, review, and operation routes | Keep existing team ownership and navigation. Add package selection and evidence on the reviewed screens. Carry the chosen package and review through blocked launch and resume. |

Admission is an installation-operator action. It verifies a trusted repository and build workflow's attestation against exact image digests, release tag, profile digest, and recipe before saving the immutable package and its team grant. Per-team admission and withdrawal are audit events. The current Railway bootstrap uses publicly pullable images for launch. Deliver confidential plugin code only through an authenticated image-pull path. See [GitHub artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations).

The maintainer approved this revision under the [locked-contract rule](../sitemap.yaml#L4). It enables team-scoped package reads and the existing review and operation paths.

### Admit a tagged package to a hub team

Use the release build's candidate JSON, the matching checked-out plugin lock, and the spoke installer rendered for the destination hub. Render with `scripts/render-railway-installer.ts` using the exact `--release-tag`. Run preparation inside the trusted release workflow. Attest the resulting file as the subject of the build's GitHub provenance attestation.

```sh
pnpm run spoke-package -- prepare --candidate release-candidate.json --installer spoke-installer.json \
  --tag "$GITHUB_REF_NAME" --repository "$GITHUB_REPOSITORY" \
  --workflow "$GITHUB_REPOSITORY/.github/workflows/release.yml" --name "Workspace profile" > spoke-package.json
```

With a GitHub CLI that supports artifact attestations and an installation-operator connection to the intended hub database, verify and admit that exact file. Pick the trusted repository and signing workflow explicitly. Admission verifies the signed source tag and commit, checks every pinned image anonymously, and writes the team's grant and operator identity. It creates no hosting project.

```sh
pnpm run spoke-package -- admit --artifact spoke-package.json --team "$team_id" \
  --repository "$trusted_repository" --workflow "$trusted_workflow" \
  --operator "$operator_name" --name "Workspace profile"
pnpm run spoke-package -- withdraw --team "$team_id" --release "$package_id" --operator "$operator_name"
```

The hub API image includes the operator command at
`/app/scripts/spoke-package-admission.ts`. An operator with access to the
hub's private network can run it with Node and a GitHub CLI that supports
attestations. To use an offline verification bundle, supply both
`--attestation-bundle` and `--trusted-root`. Obtain the root from the GitHub CLI
outside the hub. The CLI still verifies the expected repository, workflow, tag,
commit and runner before making any catalog write.

Choose the custom installer from the existing team launch or update form. The review shows its release, plugins, image pins, and recipe. The saved operation retains the verified installer, even after withdrawal. The provider checks the running API's source commit, release tag, and profile digest before marking it ready. Existing project and service identity checks still apply during upgrade. [GitHub CLI attestation verification](https://cli.github.com/manual/gh_attestation_verify)

### Sign a staging rehearsal package

The first-party Integration workflow reserves the `0.0.0-staging-rehearsal.*`
tag family. It accepts a new tag on an integrated staging commit, reruns the
light suite, reuses the images from the exact green staging run, and attests
the package JSON. Set the
repository's `PLATFOLIO_HUB_API_HOST` to the staging API hostname for these
tag builds. The workflow uses the repository Railway grant to read the managed
PostgreSQL template. It performs no installation or database write. The
Release workflow excludes these tags.

For an isolated Railway rehearsal, follow the
[staging merge procedure](../MAINTAINING.md#official-hub-and-private-spoke-release). The reserved tag
can check, build, and sign images directly from that integrated commit.
The signing job verifies the candidate artifact from the same GitHub run.

Use the same admission command with
`fractalsynapse/platfolio/.github/workflows/integration.yml` as the signer
when granting a rehearsal package to the approved staging team.

## Acceptance

Local acceptance covers npm, Git and directory resolution, package script suppression, process selection, SDK compatibility, tamper detection, and Cordis cleanup. The repository gate verifies the checked-in managed Action can be reproduced. Compose and live API and MCP smoke checks exercise the packaged runtime boundary. Hosted acceptance uses an approved spoke, verifies launch and upgrade with the same admitted package, resumes an interrupted operation without another project, and accounts for all Railway resources.
