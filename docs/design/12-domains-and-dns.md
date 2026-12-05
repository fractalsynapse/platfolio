# Domains and DNS

Custom hostnames belong to a specific installation or app environment. The
provider reports the DNS records it expects and the current certificate state.
The team changes DNS in its own DNS console. [Railway measurements](../research/railway-domains-dns-2026-11-09.md)

## The flow

1. Select the deployed workspace or the app environment and public service.
   Attach the requested hostname to that target.
2. Show the provider's exact record type, name, value, and zone. Include
   certificate validation records as well as traffic routing records when
   required.
3. Re-read DNS recognition and certificate issuance independently. Preserve the
   provider address while the custom hostname is pending. For a workspace
   hostname, verify identity redirects continue to work before calling the
   hostname ready.

The [Railway domain adapter](../../packages/contracts/src/railway-domains.ts)
reads the provider records. The private installation worker handles its
approved domain operations. CI reports the official hub's DNS records through
the [release runbook](../MAINTAINING.md#official-hub-and-private-spoke-release).
The [workflow guide](../workflows.md#configure-secrets-and-domains) and
[route mockups](mockups/README.md) describe the new UI surfaces. The domain
status, application health, and last observation each have their own evidence.

Earlier domain proposals remain in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/design/12-domains-and-dns.md).
