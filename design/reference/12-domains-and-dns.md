# Domains and DNS

Custom hostnames belong to a specific installation or app environment. The
provider reports the DNS records it expects and the current certificate state.
The team changes DNS in its own DNS console. [Railway measurements](../../docs/research/railway-domains-dns-2026-11-09.md)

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
the [release runbook](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release).
The [workflow guide](../workflows.md#configure-secrets-and-domains) and
[route mockups](../mockups/README.md) describe the new UI surfaces. The domain
status, application health, and last observation each have their own evidence.

The spoke's web gateway and Keycloak can serve a second exact site origin
alongside the Railway address. They share `PLATFOLIO_ADDITIONAL_SITE_ORIGIN`.
The gateway uses that origin for callback, form, and cookie policy. Keycloak
sets the browser client's allowed origins and exact callbacks at startup. The
authorization attempt is bound to the initiating host and browser. Keep the
Railway address available for sign-in while configuring or verifying the alias.
The hub's domain review applies this configuration to the verified
production placement. The spoke reports completed sign-in separately.

Use the existing attachment review to finish an already attached hostname.
After the DNS, certificate, and endpoint checks pass, the owner reviews the
Site and Keycloak changes for that exact attachment. Recheck the evidence
at approval and keep both pinned images. The hub can keep checking saved
public DNS records and the exact spoke endpoint when its Railway grant is
unavailable. A matching deployment and a completed Site sign-in can be
recorded through that read-only check. When the public checks leave provider
evidence unresolved, **Check DNS now** opens Railway consent and resumes
the checks on return. An ordinary evidence refresh records observations
only. Show the updated review before changing authentication to keep those
writes separate from the read-only provider check.

The spoke records sign-in when it completes the callback and verifies the local
session. The evidence binds the provider domain ID, hostname, and workspace
revision. The hub receives the verification result, with account attributes
and credentials held on the spoke. On removal, revoke the extra callback and
invalidate its evidence before releasing the hostname. [Railway DNS and certificate API](https://docs.railway.com/integrations/api/manage-domains) · [Keycloak server administration](https://www.keycloak.org/docs/latest/server_admin/index.html)

For apps, use the public service and container port from the applied deployment
review. Bind an owner’s domain change to the app, environment, Railway project,
and verified service deployment. Keep provider records authoritative and verify
the custom TLS name through the service’s Railway ingress. The web and MCP
gateways share the same app-scoped listing and review.

Earlier domain proposals remain in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/12-domains-and-dns.md).
