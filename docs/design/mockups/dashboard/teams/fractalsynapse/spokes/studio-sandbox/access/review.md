# Private workspace first sign-in review

**Status** · Draft contract and interactive mockup. The Keycloak captures are the existing reviewed design.

Open the [review explorer](preview.html#server/ready) and switch hosting between Server and Railway.
The fixture uses Fractal Synapse, Studio Sandbox, reserved example addresses, and an example credential.
The explorer runs on local fixture data and displays example credentials.

| Journey | Start | Action | Evidence |
| --- | --- | --- | --- |
| Railway owner | [Workspace ready](preview.html#railway/ready) | Show temporary password, open private sign-in, preview the required change | The credential opens in the new sign-in tab. The shared Keycloak screen leads to [First sign-in complete](preview.html#railway/complete). |
| Server owner | [Workspace ready](preview.html#server/ready) | Show temporary password, open private sign-in, preview the required change | The workspace record stays open while the disclosure opens on the private Site. The same Keycloak screen leads to [First sign-in complete](preview.html#server/complete). |
| Keycloak administrator | [Railway disclosure](preview.html#railway/admin) · [Server disclosure](preview.html#server/admin) | Show temporary admin password, copy it and open Identity console | The account is `admin`. [Administrator completion](preview.html#server/complete/admin) leaves owner status independent. The reviewed Keycloak captures represent the shared authentication styling. |
| Verification pending | [First blocker](preview.html#server/blocked) | Inspect the owner status, then reopen the workspace | Verification guides the owner back to the same record. The unrelated administrator action remains available in this fixture. |
| Provider comparison | [Keycloak password change](preview.html#server/change-password) | Open the screen for each hosting provider | Both use the exact same approved screenshot, including the mobile and dark variants. |

Replay the mockup from the repository checkout with the installed Playwright Chromium.

```sh
node docs/design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/replay.mjs
```

The replay checks both themes at 1440 and 360 px. It opens both credential
journeys, observes the original tab and absent opener, reaches the shared
password-change reference, and confirms the recovery and completion views.
The separate real Keycloak check verifies the shared screen with a
disposable local realm and no provider services.

Implementation maps the workspace record to the existing workspace route and credential
disclosure component. The Server credential exchange is a private Site operation using the
approved placement and current enrolled runner's evidence. Keycloak owns the sign-in and
password change, and the existing owner setup route handles mail and Vault.

Rehearse with a newly deployed Railway workspace and Server workspace, plus an existing
Server workspace with a managed temporary owner password. Verify both credentials independently
and check that each becomes unavailable immediately after rotation. Record the browser URL,
original tab retention, identity provider, next setup step, and TLS on each verified origin.
Exercise missing, unmanaged, stale, expired, replayed, wrong-owner, wrong-purpose, and
cross-placement handoffs, plus a response lost before disclosure. Check that no value is
available through MCP, ordinary reads, logs, or the hub for a Server workspace.


## Proposed session policy

The fixture is a signed-in original owner of Studio Sandbox with a reviewed
staging workspace update and two independent managed temporary passwords.

| Start | Action | Expected evidence |
| --- | --- | --- |
| [Active session](preview.html#server/review-update) | Choose **Approve and update** in the existing exact plan review. | [Workspace update verified](preview.html#server/update-verified). The happy path has no browser redirect to Keycloak. |
| [Session expired](preview.html#server/session-expired) | Sign in after inactivity. The preview continuation simulates a successful identity callback. | The same installer and workspace return for review. An expired or changed plan still needs a fresh review. |
| [Workspace access](preview.html#server/ready) | Choose either credential control while signed in. | The matching disclosure opens in its own tab. The private issuer handles first-use password change. |
| MCP preview | Ask for an exact operation review link and open it in the authorized browser. | HTTP and MCP preserve the plan digest and scoped evidence. Neither can record human approval through an agent credential. |

The replay clicks through the active update, the expired-session return, and
both credential journeys at desktop and 360 px in both themes. Preview data
and actions are fixtures. Staging acceptance must verify the actual inactivity
boundary, active-session approval, browser return, and issuer revocation.
