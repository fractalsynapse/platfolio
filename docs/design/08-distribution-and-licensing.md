# platfolio — distribution, packaging and licensing

## Distribution

GitHub Actions builds pinned OCI images. CI deploys the hub from its Compose definition
and Platfolio deployment configuration. The hub launches private workspaces from the
published image-only Platfolio package. Each private workspace runs its own identity and
secret services. See [installation roles](18-hub-and-private-installations.md#installation-roles)
and the [maintenance guide](../MAINTAINING.md) for the release procedure.

Docker Compose provisions the developer stack. Compose projects in the marketplace may
reuse their source Compose and supply deployment configuration separately. See
[Compose-first execution](13-compose-first-and-execution.md).

## Licensing

Facts that anchor the choice ([research](../research/billing-oss-feasibility-2025-11-06.md)):
Coolify is **Apache-2.0** with self-hosted "free forever… no limitations" and monetizes its cloud
($5/mo + $3/server); Dokploy is Apache-2.0 core with a `/proprietary` directory under a "Dokploy
Source Available License"; GitLab is MIT with `ee/`; n8n uses a Sustainable Use License plus `.ee.`
files; Elastic's ELv2 says "You may not provide the software to third parties as a hosted or managed
service"; Redis is RSALv2/SSPLv1/**or** AGPLv3; HashiCorp BUSL-1.1 defines "competitive offering",
"Embedded", and makes internal use non-competitive; Sentry's FSL-1.1-Apache-2.0 has a two-year change
date and an explicit trademark clause; AWS renamed Elasticsearch Service to OpenSearch because the
**name**, not the code, was the scarce asset.

**OD2 options (decided — see D18: option A adopted, 2026-11-08):**

| Option | Control plane | Customer-shipped artifacts | Tradeoff |
| --- | --- | --- | --- |
| **A — permissive core + `/proprietary`** (recommended) | Apache-2.0, with a documented `/proprietary` (or `.ee.`) directory for enterprise features (SSO/SCIM, audit export, white-label, multi-region) | Apache-2.0 | "open source" stays literally true, community-friendly, weakest anti-rebrand |
| B — BUSL/FSL with change date | source-available, e.g. 24 months → Apache-2.0, Additional Use Grant explicitly permitting internal use, self-hosting your own workloads, and agency work for client workloads | Apache-2.0 | strongest anti-hyperscaler; **not OSI open source**, so the README and marketing must say "source-available" |

**Decision (D18): A**, for the reason argued below — under D1/D2 the resale threat that restrictive
licenses exist to fight is already blocked by *provider policy* (Railway's AUP forbids reselling
compute), and platfolio's value is the catalog plus operations, not the right to forbid self-hosting.
The root `LICENSE` now carries the Apache-2.0 notice, `Copyright 2026 Fractal Synapse Labs LCA PBC`.

### Remaining under D18

Deciding "Apache-2.0" settles the grant, not the three details the option table assumed:

1. **Short-form vs full text.** The current `LICENSE` is Apache-2.0's 13-line boilerplate notice, which
   is the form Apache recommends for per-source headers. A file named `LICENSE` at the root
   conventionally carries the complete terms plus the Appendix; tools and SPDX expectations assume that.
   Expanding it is a legal-text change and the maintainer's call, so it was left exactly as written.
2. **The `/proprietary` boundary.** Option A's shape includes a documented directory or file suffix for
   enterprise features (SSO/SCIM, audit export, white-label, multi-region). That boundary is not drawn
   yet and nothing is gated today; it should be decided before the first such feature lands, not after.
3. **Trademark policy.** Option A leans on brand rather than license for protection, so the GitLab-style
   policy described below is the load-bearing piece and does not exist yet.

`package.json` declares `"license": "Apache-2.0"` for tooling and SPDX hygiene. Either way,
non-negotiables:

- Everything a **customer ships** (templates, `railway.ts`, workflow files, SDK, their realm exports) is
  Apache-2.0/MIT, directory-declared, so an ejected stack carries no encumbrance.
- Redistribution permission for binaries stated in the license/README: copy/publish/redistribute
  unmodified copies including compiled artifacts, with license text and notices retained, no
  rebranding, and not as a competing managed offering.
- A **trademark policy** in the GitLab idiom: "platfolio" and the logo are reserved for the hosted
  service; descriptive and interoperability use permitted ("managed service for platfolio",
  "compatible with platfolio"); the mark may not be the first word of a fork or plugin name; logos
  reserved; explicit safe harbor for package managers and distros; naming rules for forks.
- A **security disclosure** path (bug bounty or documented `security@`) — mandatory posture for a
  product that provisions other people's infrastructure.
- `ENTERPRISE.md` describing what is in `/proprietary` and why, if option A is chosen; candid README
  wording about the license either way.

## Self-hosted support policy

- Supported window: latest minor **and** the one before; security cherry-picks to the previous minor
  for ~6 months; breaking changes only in minors with forward-only migrations; major roughly every
  2–3 years (mirrors Keycloak's published cadence, and the Coolify/Zitadel/Ory/Red Hat pattern of
  monetizing older-version support rather than withholding features).
- Migrations run at startup behind a lock, with an explicit "back up first" warning and a documented
  rollback story for the schema.
- Self-hosted and hosted share CI: the same manifests are rendered and validated against both the
  compose stack and `railway config plan`, so "works on our cloud" and "works in your laptop" are the
  same claim.
- Version visibility: build version compiled in, `/api/version`, update-check banner, and a published
  support matrix (platfolio version × manifest `apiVersion` × platform versions) — this is the
  mechanism that makes D9 ("platforms added over time") survivable operationally.
- **Feature-gating rule:** never gate security-relevant capability (authentication, SSO, encryption,
  audit, export) behind the paid tier. Gate convenience: managed upgrades, backups, monitoring,
  support SLAs, white-label, team features in `/proprietary`.
