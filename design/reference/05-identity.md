# platfolio — identity architecture

The hub, each private workspace, and each deployed application's user system have
separate identity boundaries. See the [identity workflows](../workflows.md) for the
current operator experience and the [Shared Identity acceptance record](21-shared-services-phase-two.md)
for implementation evidence.

## Trust and custody

- The hub issues marketplace identities. Each private workspace has its own Keycloak
  and validates local authorization against its own teams. Linking a hub account
  requires a local user and grants only the access that user already has.
- A deployed app controls its own user access. A team may provision Shared Identity,
  bind an app-specific OIDC client, or connect an external issuer. Cross-project
  credentials stay in the private workspace and are delivered to the selected app.
- Verify issuer, audience, signature and required scope before accepting a token.
  Bind permissions to the actual user and team. Scope callbacks to the registered
  origin and keep each issuer's cookies on its own host.
- Private workspace owners retain independent sign-in and local authorization when
  the hub is unavailable. The hub receives the limited information needed for the
  opt-in link and marketplace connection.

## Operator browser sessions

The hub and private Platfolio operator realms use a 30-day Keycloak SSO session. The sign-in form
defaults **Remember me** to on, so Keycloak can resume the session in the same browser after it closes.
Uncheck it on a shared browser. Signing out ends the identity session. Existing realms pick up the
policy on upgrade, and an older browser cookie becomes persistent at the next password sign-in.
Keep the application's access and refresh tokens in memory and keep
`localStorage` free of tokens. Derive refresh timing from `expires_in` and
`refresh_expires_in`. Send the refresh token only to Keycloak and replace it
with the token returned by a successful refresh. Clear it after a refusal.
Call the discovered `end_session_endpoint` using the `id_token_hint` to end
the identity session, and clear the application's in-memory credentials.
Keep credentials out of logs and operation evidence under D4. The Keycloak
administration realm and hosted applications manage their own sessions.

## App and shared-service identity

The application describes its OIDC input and its callback. The private workspace
binds that input to a Shared Identity service or an existing issuer, registers the
app client where the provider supports it, and places the credential under the
workspace's secret custody. A binding records the consumer relationship so operators
can see what will be affected before revocation or removal.

## Rotating the temporary Keycloak admin (runbook)

Identify the installation and its Keycloak admin realm. Establish a verified
permanent administrator before retiring a temporary bootstrap administrator.
Keep administrative credentials in the installation operator's custody.
The `KC_BOOTSTRAP_ADMIN_*` settings are used at initial setup. Changing those
settings on the service is separate from changing a credential in an existing
realm. Use the pinned Keycloak release's recovery procedure if administrative
access is lost. Confirm the current service and recovery evidence before any
operation that stops an identity service.

The [November 15, 2026 rotation record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/05-identity.md#rotating-the-temporary-keycloak-admin-runbook)
describes the old hub and retains its measured details. Use
[the maintenance guide](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)
for the current hub targets and DNS workflow.

## Platfolio authentication theme

The `platfolio` login theme inherits Keycloak’s native authentication layout. Its sign-in form places
**Forgot password?** beside **Sign in**. A realm with password recovery enabled opens Keycloak’s reset
form. During first setup, the link explains how to retrieve the temporary private owner password or
ask the installation administrator to recover an account. The identity image
includes the standalone Platfolio logo and wordmark alongside the React workspace's favicon, generated tokens and component styles. The layer
also styles form fields, validation, and password visibility controls. The managed identity image
selects the login theme in the operator and administration realms on startup, including when
upgrading an existing realm. The release candidate records
the identity image digest alongside the API and site digests. [Keycloak theme guide](https://www.keycloak.org/ui-customization/themes)

Shared Identity also uses the branded identity image for authentication at a managed application realm.
Its Compose recipe starts Keycloak with the provider's own database. Platfolio verifies that the image serves
the theme and selects it when provisioning the realm. Reapplying setup on the upgraded provider preserves
the realm, accounts and delegated credentials. The sign-in, registration, email verification, password
recovery and action result pages reuse the existing authentication theme and reviewed layouts.
[Authentication screens](../history.md#sign-in-and-keycloak)

The hub’s operator sign-in offers **Create an account** and shows an email setup message until public
registration is enabled. Spoke sign-in offers password recovery and uses the installation’s existing
account policy.

The build derives the stylesheet and branding asset filenames from their contents, so a new image serves
updated branding even when a browser has cached the earlier assets.

Build and start the local identity image with the development Compose overlay. Seed the operator
realm once, then apply the theme and direct development mail to Mailpit.

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d --build identity mailpit
pnpm run identity:seed
pnpm run identity:theme --enable-self-service --local-mailpit
```

To change an existing hosted operator realm’s account policy, deploy the candidate’s identity image first. Run `identity:theme`
with its HTTPS origin, exact `--realm`, `--allow-remote`, and administrator credentials in the
operator environment. The command selects the theme and disables any existing `account-console`
client without reseeding users. The identity image disables the Account Console feature and retains the
Account REST API for the Platfolio-owned account UI. [Keycloak features](https://www.keycloak.org/server/features)

Verify the realm’s SMTP relay before using `--enable-self-service` on a hosted realm. That flag
opens registration, requires email verification, and enables password recovery. The realm’s default role
receives the existing Platfolio API role. It lets verified registrants enter the workspace. Platfolio
assigns team membership independently. The staging and production realms can select the theme
independently on the shared identity host.

New Platfolio installations import the Account profile configuration with their operator realm.
When an operator identity image started by `start-private` is upgraded, Keycloak applies
the missing Account profile settings in a versioned transaction before it serves requests.
It retains the existing realm, users, credentials and profile schema. It gives the
built-in self-service role to local human users who already have the Platfolio API role.
The migration uses Keycloak's local model and database lock. It requires no administrator
account and runs once per realm. Sign in again to receive the updated browser claims.
For separately administered realms, `--enable-account-profile` remains available to the
realm administrator. Platfolio reads and saves only the signed-in person's profile through the
issuer's Account REST API. The Password tab starts Keycloak's themed password change and
returns to Account. The Emails tab shows the verified sign-in address.
