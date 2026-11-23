# Team workspace

The team context applies to every list and operation here. Every team page uses the same buttons beneath the heading for Team workspace, Choose template, Members, and Team settings. Owners also see Publish template. Breadcrumbs on nested pages link to parents inside the team. Actions that require ownership stay subject to API policy. [Wireframe index](README.md)

## Team instances

`/dashboard/teams/:team` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Team workspace                                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team workspace | Choose template | Members | Team settings         | |
| | Publish template (owner)                                           | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Instance list            | |  | | Instance summary         | | | |
| | | | Instance rows |          | |  | | Selected instance |      | | | |
| | | | Environment states       | |  | | Latest state             | | | |
| | | | Open instance | Resume   | |  | | Setup blocker | Open     | | | |
| | | | setup                    | |  | | instance                 | | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | | Observation status       | |                                   | |
| | | | Source | Age             | |                                   | |
| | | +--------------------------+ |                                   | |
| | +------------------------------+                                   | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Team workspace                 | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team workspace | Choose       | |
| | Members | Team settings        | |
| | Publish template (owner)       | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Instance list                  | |
| | Instance rows | Environment    | |
| | states                         | |
| | Open instance | Resume setup   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Observation status             | |
| | Source | Age                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open instance summary          | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Instance summary           | | |
| | | Selected instance | Latest | | |
| | | state                      | | |
| | | Setup blocker | Open       | | |
| | | instance                   | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Open Members or Team settings from the team workspace or logo menu. Reuse the instance list and detail components. Empty state leads to [Create instance](#create-instance). A blocked row can resume [Setup](instance.md#setup).

## Create instance

`/dashboard/teams/:team/create-instance` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Choose a template                                                  | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template picker                                                    | |
| | Search | Category | Operating mode | Sort                          | |
| | Template cards | View details | Select template                    | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Instance form                                                      | |
| | Authorized repository | Instance name                              | |
| | Validation                                                         | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Target review                                                      | |
| | Team | Railway workspace                                           | |
| | Planned environments                                               | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Create action                                                      | |
| | Create instance | Open Connections                                 | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Choose a template              | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template picker                | |
| | Search | Filters | Sort        | |
| | Template cards                 | |
| | View details | Select template | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Instance form                  | |
| | Authorized repository |        | |
| | Instance name                  | |
| | Validation                     | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Target review                  | |
| | Team | Railway workspace       | |
| | Planned environments           | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Create action                  | |
| | Create instance | Open         | |
| | Connections                    | |
| +--------------------------------+ |
+------------------------------------+
```

If access is missing, go to [Connections](#connections). Once the API creates the instance record, continue to [Setup](instance.md#setup).

### Template review

`/dashboard/teams/:team/create-instance?template=:template` · Preview state

**Desktop**

```text
+------------------------------------------------------------------------+
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Review template                                                    | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Selected template                                                  | |
| | Template | Repository | Commit                                     | |
| | Production and staging                                             | |
| | Change template | View details                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Next in setup                                                      | |
| | Tenant repository and workspace                                    | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Review template                | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Selected template              | |
| | Template | Repository | Commit | |
| | Production and staging         | |
| | Change template | View details | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Next in setup                  | |
| | Tenant repository and workspace | |
| +--------------------------------+ |
+------------------------------------+
```

The prototype carries the selected template through sign-in and team selection. Review shows the source snapshot. Actual setup resolves the source revision before creating an instance.

## Publish template

`/dashboard/teams/:team/publish-template` · Later · Owner view

**Desktop**

```text
+------------------------------------------------------------------------+
| [Header]                                                               |
| [Publish template]                                                     |
| [Team workspace | Choose template | Members | Settings | Publish]      |
| +--------------------------------+  +--------------------------------+ |
| | Listing details                |  | Listing preview                | |
| | Source platform and revision   |  | Name | Publisher | Description  | |
| | Name | Description             |  | Template price and inclusions  | |
| | Free or one-time price         |  | Optional management and scope  | |
| | Included materials             |  | Infrastructure billing note    | |
| | Optional management and scope  |  | Publish demo listing           | |
| +--------------------------------+  +--------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| [Header]                           |
| [Publish template]                 |
| [Team navigation buttons]          |
| +--------------------------------+ |
| | Listing details                | |
| | Platform and revision          | |
| | Name | Description             | |
| | Template price | Inclusions    | |
| | Management | Price | Scope     | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Listing preview                | |
| | Publisher | Pricing | Scope    | |
| | Publish demo listing           | |
| +--------------------------------+ |
+------------------------------------+
```

The owner chooses a team platform with a source revision. The buyer can compare template access and optional publisher management as separate offers. The detail listing carries the same pricing and included work shown in the preview.

## Team settings

`/dashboard/teams/:team/settings` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Team settings                                                      | |
| | Team navigation buttons                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team details                                                       | |
| | Name (stable URL prefix)                                           | |
| | Display name                                                       | |
| | Save changes (owner)                                               | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Team settings                  | |
| | Team navigation buttons        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team details                   | |
| | Name (stable URL prefix)       | |
| | Display name                   | |
| | Save changes (owner)           | |
| +--------------------------------+ |
+------------------------------------+
```

Name is the stable route and instance address prefix. Owners can edit Display name. Members can view both fields.

## Members

`/dashboard/teams/:team/members` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Members                                                            | |
| | Team navigation buttons                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team tabs                                                          | |
| | Members | Invitations (owner)                                      | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Member list                                                        | |
| | Name | Username | Role                                             | |
| | Change role | Remove                                               | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Owner action review                                                | |
| | Team | Member | Proposed effect                                    | |
| | Confirm | Cancel                                                   | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Members                        | |
| | Team navigation buttons        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team tabs                      | |
| | Members | Invitations (owner)  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Member list                    | |
| | Name | Username | Role         | |
| | Change role | Remove           | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Owner action review            | |
| | Team | Member | Proposed       | |
| | effect                         | |
| | Confirm | Cancel               | |
| +--------------------------------+ |
+------------------------------------+
```

Members can see the team roster and roles. Owners can use Change role or Remove beside each eligible member. At least one owner must remain. The mock team opens with Adrian Webb as Owner and Morgan Lee and Jamie Chen as Members. Team settings, roster reads, and member mutations are design targets for the mockup. See [the API contract](../../../apps/control-plane/openapi.yaml) for the existing operations.

### Invitations tab

`/dashboard/teams/:team/members?section=invitations` · Owner view · Add `&view=history` for History

**Desktop**

```text
+------------------------------------------------------------------------+
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| | Members                                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team tabs                                                          | |
| | Members | Invitations (owner)                                      | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Active | History                                                    | |
| | Active invitations                                                 | |
| | Email | Role | Expiry                                              | |
| | Created | State | Email delivery                                   | |
| | Preview email | Revoke pending                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Invite member (owner)                                              | |
| | Email | Role | Send invitation                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Demo email preview                                                 | |
| | Team | Target address                                              | |
| | Open sign-in / sign-up                                             | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| | Members                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team tabs                      | |
| | Members | Invitations (owner)  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Active | History               | |
| | Active invitations             | |
| | Email | Role | Expiry          | |
| | Created | State | Email status | |
| | Preview email | Revoke pending | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Invite member (owner)          | |
| | Email | Role | Send invitation | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Demo email preview             | |
| | Team | Target address          | |
| | Open sign-in / sign-up         | |
| +--------------------------------+ |
+------------------------------------+
```

History uses the same list on both sizes. It shows revoked, expired, and accepted entries with creation time and email status. Owners can preview an available email from History. Revoke and Invite member are Active actions.

An owner can invite an email address before its holder has an account. The invitation record and delivery outcome are separate. The recipient signs in or creates an account, verifies the addressed primary email, then accepts in [My invitations](account.md#my-invitations). Opening or forwarding the email alone grants no membership. The mockup prepares a local email preview.

## Connections

`/dashboard/teams/:team/connections` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Connections                                                        | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | GitHub connection                                                  | |
| | App access | Authorized repositories                               | |
| | Authorize at GitHub | Revoke access                                | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Railway connection                                                 | |
| | Tenant workspace | Authorization state                             | |
| | Authorize at provider | Revoke access                              | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Custody summary                                                    | |
| | Managed grant | Self-custody runner                                | |
| | What Platfolio can verify                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Action review (when needed)                                        | |
| | Connection | Team | Affected instances                             | |
| | Review impact | Confirm or back                                    | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Connections                    | |
| +--------------------------------+ |
| +--------------------------------+ |
| | GitHub connection              | |
| | App access | Authorized        | |
| | repositories                   | |
| | Authorize at GitHub | Revoke   | |
| | access                         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Railway connection             | |
| | Tenant workspace |             | |
| | Authorization state            | |
| | Authorize at provider | Revoke | |
| | access                         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Custody summary                | |
| | Managed grant | Self-custody   | |
| | runner                         | |
| | What Platfolio can verify      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Action review (when needed)    | |
| | Connection | Team | Affected   | |
| | instances                      | |
| | Review impact | Confirm or     | |
| | back                           | |
| +--------------------------------+ |
+------------------------------------+
```

Authorized connections feed the repository and workspace selection in [Create instance](#create-instance). Revalidate access after returning from the provider.

## Team activity

`/dashboard/teams/:team/activity` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team activity                                                      | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Audit list               | |  | | Audit detail             | | | |
| | | | Time | Actor | Action |  | |  | | Target | Result | Reason | | | |
| | | | Outcome                  | |  | | Open authorized instance | | | |
| | | | Open event               | |  | | or environment           | | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | | Observation status       | |                                   | |
| | | | Source | Age             | |                                   | |
| | | +--------------------------+ |                                   | |
| | +------------------------------+                                   | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team activity                  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Audit list                     | |
| | Time | Actor | Action |        | |
| | Outcome                        | |
| | Open event                     | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Observation status             | |
| | Source | Age                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open event details             | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Audit detail               | | |
| | | Target | Result | Reason   | | |
| | | Open authorized instance   | | |
| | | or environment             | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

The event view links only to resources the signed-in person may access. The audit record describes actions and outcomes without credential values.

## Billing

`/dashboard/teams/:team/billing` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Header                                                             | |
| | Platfolio | Team | Avatar                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Billing                                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Subscription summary     | |  | | Affected instances       | | | |
| | | | Plan | Payment state |   | |  | | Instance | Lifecycle     | | | |
| | | | Instance limit           | |  | | link                     | | | |
| | | | Subscribe or manage      | |  | | Export window after      | | | |
| | | | subscription             | |  | | cancellation             | | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | | Cancellation entry       | |                                   | |
| | | | Review cancellation      | |                                   | |
| | | +--------------------------+ |                                   | |
| | +------------------------------+                                   | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Cancellation review (when open)                                    | |
| | Effects on management | Access window                              | |
| | Confirm cancellation or go back                                    | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Header                         | |
| | Platfolio | Team | Avatar      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Billing                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Subscription summary           | |
| | Plan | Payment state |         | |
| | Instance limit                 | |
| | Subscribe or manage            | |
| | subscription                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Cancellation entry             | |
| | Review cancellation            | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open affected instances        | |
| | Opens details sheet            | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Cancellation review (when      | |
| | open)                          | |
| | Effects on management | Access | |
| | window                         | |
| | Confirm cancellation or go     | |
| | back                           | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Affected instances         | | |
| | | Instance | Lifecycle link  | | |
| | | Export window after        | | |
| | | cancellation               | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Setup links here when billing or capacity blocks activation. Owners can follow a Lifecycle link after paid management access ends.
