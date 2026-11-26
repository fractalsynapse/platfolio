# Instance workspace

The instance context is the team and the instance slug. Each environment row opens a durable route. [Wireframe index](README.md)

## Instance overview

`/dashboard/teams/:team/instances/:instance` · MVP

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
| | Team / Instance                                                    | |
| | Overview | Setup | Lifecycle                                       | |
| | Dependencies when enabled                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Instance overview                                                  | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Environment list         | |  | | Instance summary         | | | |
| | | | Staging | Production     | |  | | Template and source      | | | |
| | | | State | Open environment | |  | | commit                   | | | |
| | | +--------------------------+ |  | | Tenant repository |      | | | |
| | | +--------------------------+ |  | | Railway project          | | | |
| | | | Next action              | |  | +--------------------------+ | | |
| | | | Resume setup | Resolve   | |  +------------------------------+ | |
| | | | blocker                  | |                                   | |
| | | +--------------------------+ |                                   | |
| | | +--------------------------+ |                                   | |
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
| | Team / Instance                | |
| | Overview | Setup | Lifecycle   | |
| | Dependencies when enabled      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Instance overview              | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Environment list               | |
| | Staging | Production           | |
| | State | Open environment       | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Next action                    | |
| | Resume setup | Resolve blocker | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Observation status             | |
| | Source | Age                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open source and project        | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Instance summary           | | |
| | | Template and source commit | | |
| | | Tenant repository |        | | |
| | | Railway project            | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Open the environment named in a row. Incomplete installs lead to [Setup](#setup). Export and exit live in [Lifecycle](#lifecycle).

## Setup

`/dashboard/teams/:team/instances/:instance/setup` · MVP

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
| | Team / Instance                                                    | |
| | Overview | Setup | Lifecycle                                       | |
| | Dependencies when enabled                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Setup                                                              | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Setup checklist          | |  | | Setup evidence           | | | |
| | | | Install PR | Plan        | |  | | PR link | Plan revision  | | | |
| | | | validation               | |  | | Workflow and environment | | | |
| | | | Workflow | First         | |  | | links                    | | | |
| | | | verification             | |  | +--------------------------+ | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | +--------------------------+ |  | | Observation status       | | | |
| | | | Blocker and next action  | |  | | Source | Age             | | | |
| | | | Open GitHub review |     | |  | +--------------------------+ | | |
| | | | Open Billing             | |  +------------------------------+ | |
| | | | Open environment         | |                                   | |
| | | | configuration            | |                                   | |
| | | +--------------------------+ |                                   | |
| | | +--------------------------+ |                                   | |
| | | | Setup outcome            | |                                   | |
| | | | Awaiting input | Failed  | |                                   | |
| | | | | Verified               | |                                   | |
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
| | Team / Instance                | |
| | Overview | Setup | Lifecycle   | |
| | Dependencies when enabled      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Setup                          | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Setup checklist                | |
| | Install PR | Plan validation   | |
| | Workflow | First verification  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Blocker and next action        | |
| | Open GitHub review | Open      | |
| | Billing                        | |
| | Open environment configuration | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Setup outcome                  | |
| | Awaiting input | Failed |      | |
| | Verified                       | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open setup evidence            | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Setup evidence             | | |
| | | PR link | Plan revision    | | |
| | | Workflow and environment   | | |
| | | links                      | | |
| | +----------------------------+ | |
| | +----------------------------+ | |
| | | Observation status         | | |
| | | Source | Age               | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Resume from recorded progress. Activation depends on subscription, entitlement, and capacity. A verified run opens the corresponding environment overview.

## Dependencies

`/dashboard/teams/:team/instances/:instance/dependencies` · Later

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
| | Team / Instance                                                    | |
| | Overview | Setup | Lifecycle                                       | |
| | Dependencies when enabled                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Dependencies                                                       | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Consumer bindings        | |  | | Affected consumers       | | | |
| | | | Required capability |    | |  | | Consumer instance |      | | | |
| | | | Provider                 | |  | | Binding state            | | | |
| | | | Binding state | Change   | |  | | Authorized instance      | | | |
| | | | binding                  | |  | | links                    | | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | | Capability offers        | |                                   | |
| | | | Offered capability |     | |                                   | |
| | | | Shares                   | |                                   | |
| | | | Manage explicit shares   | |                                   | |
| | | | (owner)                  | |                                   | |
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
| | Team / Instance                | |
| | Overview | Setup | Lifecycle   | |
| | Dependencies when enabled      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Dependencies                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Consumer bindings              | |
| | Required capability | Provider | |
| | Binding state | Change binding | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Capability offers              | |
| | Offered capability | Shares    | |
| | Manage explicit shares (owner) | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open affected consumers        | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Affected consumers         | | |
| | | Consumer instance |        | | |
| | | Binding state              | | |
| | | Authorized instance links  | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Both shared identity and other declared capabilities fit this page. The consumer list informs change review and lifecycle blockers.

## Lifecycle

`/dashboard/teams/:team/instances/:instance/lifecycle` · MVP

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
| | Team / Instance                                                    | |
| | Overview | Setup | Lifecycle                                       | |
| | Dependencies when enabled                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Lifecycle                                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Export access                                                      | |
| | Owner access | Export window                                       | |
| | Download applied stack and inventory                               | |
| | Open data restore instructions                                     | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Exit choices                                                       | |
| | Suspend compute and retain data                                    | |
| | Eject and keep stack running                                       | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Action review (when open)                                          | |
| | Compute | Data | Workflow | Access                                 | |
| | Dependent instances | Confirm or back                              | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Lifecycle outcome                                                  | |
| | Requested | Blocked | Verified result                              | |
| | Independent restore guidance                                       | |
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
| | Team / Instance                | |
| | Overview | Setup | Lifecycle   | |
| | Dependencies when enabled      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Lifecycle                      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Export access                  | |
| | Owner access | Export window   | |
| | Download applied stack and     | |
| | inventory                      | |
| | Open data restore instructions | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Exit choices                   | |
| | Suspend compute and retain     | |
| | data                           | |
| | Eject and keep stack running   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Action review (when open)      | |
| | Compute | Data | Workflow |    | |
| | Access                         | |
| | Dependent instances | Confirm  | |
| | or back                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Lifecycle outcome              | |
| | Requested | Blocked | Verified | |
| | result                         | |
| | Independent restore guidance   | |
| +--------------------------------+ |
+------------------------------------+
```

The same route remains available to the authorized owner during the export window. Keep export reachable when paid management is disabled. Review applies to the chosen action.
