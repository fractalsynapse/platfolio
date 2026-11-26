# Team workspace

The team context applies to every list and operation here. Actions that require ownership stay subject to API policy. [Wireframe index](README.md)

## Team instances

`/dashboard/teams/:team` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Team instances                                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Page actions                                                       | |
| | Create instance                                                    | |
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
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Team instances                 | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Page actions                   | |
| | Create instance                | |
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

Reuse the instance list and detail components. Empty state leads to [Create instance](#create-instance). A blocked row can resume [Setup](instance.md#setup).

## Create instance

`/dashboard/teams/:team/create-instance` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Create instance                                                    | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template picker                                                    | |
| | Starter web | Starter worker                                       | |
| | Shared identity                                                    | |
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
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Create instance                | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template picker                | |
| | Starter web | Starter worker   | |
| | Shared identity                | |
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

## Members

`/dashboard/teams/:team/members` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Members                                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Member list              | |  | | Invitation list          | | | |
| | | | Person | Role            | |  | | Address | Role | Expiry  | | | |
| | | +--------------------------+ |  | | Email delivery | Revoke  | | | |
| | | +--------------------------+ |  | | (owner)                  | | | |
| | | | Invitation actions       | |  | +--------------------------+ | | |
| | | | Invite a member (owner)  | |  +------------------------------+ | |
| | | +--------------------------+ |                                   | |
| | +------------------------------+                                   | |
| +--------------------------------------------------------------------+ |
| When opened                                                            |
| +--------------------------------------------------------------------+ |
| | Invite member dialog                                               | |
| | +----------------------------------------------------------------+ | |
| | | Invitation form                                                | | |
| | | Email | Role | Send invitation                                 | | |
| | +----------------------------------------------------------------+ | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Members                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Member list                    | |
| | Person | Role                  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Invitation actions             | |
| | Invite a member (owner)        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open invitation status         | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Invitation list            | | |
| | | Address | Role | Expiry    | | |
| | | Email delivery | Revoke    | | |
| | | (owner)                    | | |
| | +----------------------------+ | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Invite member sheet            | |
| | +----------------------------+ | |
| | | Invitation form            | | |
| | | Email | Role | Send        | | |
| | | invitation                 | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

An invitation can exist while email delivery is unavailable. The invitee sees it in [My invitations](account.md#my-invitations).

## Connections

`/dashboard/teams/:team/connections` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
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
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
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
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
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
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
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
| | Workspace navigation                                               | |
| | Dashboard | Account | Sign out                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Context and section navigation                                     | |
| | Team | Team switcher                                               | |
| | Instances | Connections | Billing                                  | |
| | Members | Activity (later)                                         | |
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
| | Workspace navigation           | |
| | Dashboard | Account | Sign out | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Context and section navigation | |
| | Team | Team switcher           | |
| | Instances | Connections |      | |
| | Billing                        | |
| | Additional sections when       | |
| | enabled                        | |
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
