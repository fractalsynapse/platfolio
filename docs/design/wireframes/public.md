# Public site and sign-in

The public shell carries navigation to the available content and sign-in. The callback is an empty technical transition. [Wireframe index](README.md)

## Landing

`/` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Landing                                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Product summary                                                    | |
| | Managed hosting for supported platforms                            | |
| | Infrastructure and data ownership                                  | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Start links                                                        | |
| | Sign in | Hosting guide                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Hosting steps                                                      | |
| | Connect repository and workspace                                   | |
| | Review install PR | Verify deploy                                  | |
| | Operate or export                                                  | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Landing                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Product summary                | |
| | Managed hosting for supported  | |
| | platforms                      | |
| | Infrastructure and data        | |
| | ownership                      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Start links                    | |
| | Sign in | Hosting guide        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Hosting steps                  | |
| | Connect repository and         | |
| | workspace                      | |
| | Review install PR | Verify     | |
| | deploy                         | |
| | Operate or export              | |
| +--------------------------------+ |
+------------------------------------+
```

Sign in opens [Sign-in](#sign-in). Hosting guide opens [Guides](#guides). The public page can be served as static content.

## Template catalog

`/templates` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template catalog                                                   | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template list                                                      | |
| | Starter web | Starter worker                                       | |
| | Shared identity                                                    | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template item                                                      | |
| | Name | Service shape | Prerequisites                               | |
| | View template                                                      | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template catalog               | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template list                  | |
| | Starter web | Starter worker   | |
| | Shared identity                | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template item                  | |
| | Name | Service shape |         | |
| | Prerequisites                  | |
| | View template                  | |
| +--------------------------------+ |
+------------------------------------+
```

View template opens [Template detail](#template-detail). MVP uses the template picker inside [Create instance](team.md#create-instance).

## Template detail

`/templates/:template` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template detail                                                    | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Template summary                                                   | |
| | Name | Service shape | Public endpoints                            | |
| | Source repository and ref                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Start links              | |  | | Prerequisites            | | | |
| | | | Start setup with         | |  | | Provider resources |     | | | |
| | | | template selected        | |  | | Required inputs          | | | |
| | | +--------------------------+ |  | | Source and template      | | | |
| | | +--------------------------+ |  | | guide links              | | | |
| | | | Capabilities             | |  | +--------------------------+ | | |
| | | | Provides | Requires      | |  +------------------------------+ | |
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
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template detail                | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Template summary               | |
| | Name | Service shape | Public  | |
| | endpoints                      | |
| | Source repository and ref      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Start links                    | |
| | Start setup with template      | |
| | selected                       | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Capabilities                   | |
| | Provides | Requires            | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open prerequisites             | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Prerequisites              | | |
| | | Provider resources |       | | |
| | | Required inputs            | | |
| | | Source and template guide  | | |
| | | links                      | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Start setup goes through sign-in and team selection as needed. Create instance records the resolved source commit.

## Guides

`/docs` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Guides                                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Guide list                                                         | |
| | Connect | Operate | Export and restore                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Local development link                                             | |
| | Run the same manifest with Compose                                 | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Guides                         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Guide list                     | |
| | Connect | Operate | Export and | |
| | restore                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Local development link         | |
| | Run the same manifest with     | |
| | Compose                        | |
| +--------------------------------+ |
+------------------------------------+
```

Connect and Operate explain the managed workflow. Export and restore points to Lifecycle and the [Compose and restore guide](#compose-and-restore-guide).

## Compose and restore guide

`/docs/self-host` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Compose and restore guide                                          | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Guide steps              | |  | | Guide contents           | | | |
| | | | Resolve prerequisites |  | |  | | Run locally | Restore |  | | | |
| | | | Run Compose              | |  | | Verify                   | | | |
| | | | Restore tenant data |    | |  | | Export prerequisites     | | | |
| | | | Check services           | |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | +--------------------------+ |                                   | |
| | | | Reference block          | |                                   | |
| | | | Manifest source |        | |                                   | |
| | | | Compose instructions     | |                                   | |
| | | | Restore and verify       | |                                   | |
| | | | instructions             | |                                   | |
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
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Compose and restore guide      | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Guide steps                    | |
| | Resolve prerequisites | Run    | |
| | Compose                        | |
| | Restore tenant data | Check    | |
| | services                       | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Reference block                | |
| | Manifest source | Compose      | |
| | instructions                   | |
| | Restore and verify             | |
| | instructions                   | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open guide contents            | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Guide contents             | | |
| | | Run locally | Restore |    | | |
| | | Verify                     | | |
| | | Export prerequisites       | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Cover both local development from the same manifest and standalone restore from the downloaded export.

## API reference

`/docs/api` · Later

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | API reference                                                      | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Split                                                              | |
| | +------------------------------+  +------------------------------+ | |
| | | Stack                        |  | Context rail                 | | |
| | | +--------------------------+ |  | +--------------------------+ | | |
| | | | Operation detail         | |  | | Operation index          | | | |
| | | | Method and path | Auth   | |  | | Operations grouped by    | | | |
| | | | and scope                | |  | | resource                 | | | |
| | | | Request | Response |     | |  | | Jump to operation        | | | |
| | | | Errors                   | |  | +--------------------------+ | | |
| | | +--------------------------+ |  +------------------------------+ | |
| | | +--------------------------+ |                                   | |
| | | | Source link              | |                                   | |
| | | | OpenAPI contract         | |                                   | |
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
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | API reference                  | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Operation detail               | |
| | Method and path | Auth and     | |
| | scope                          | |
| | Request | Response | Errors    | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Source link                    | |
| | OpenAPI contract               | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Open operation index           | |
| | Opens details sheet            | |
| +--------------------------------+ |
| When opened                        |
| +--------------------------------+ |
| | Details sheet                  | |
| | +----------------------------+ | |
| | | Operation index            | | |
| | | Operations grouped by      | | |
| | | resource                   | | |
| | | Jump to operation          | | |
| | +----------------------------+ | |
| +--------------------------------+ |
+------------------------------------+
```

Derive groups and operation details from OpenAPI. This draft treats the page as reference content.

## Sign-in

`/sign-in` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Desktop screen                                                         |
| +--------------------------------------------------------------------+ |
| | Public navigation                                                  | |
| | Home | Guides | Sign in                                            | |
| | Templates when enabled                                             | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Sign-in                                                            | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Sign-in entry                                                      | |
| | Continue to Keycloak | Create account                              | |
| +--------------------------------------------------------------------+ |
| +--------------------------------------------------------------------+ |
| | Return context                                                     | |
| | Requested in-site destination                                      | |
| | Retry sign-in when an attempt ends                                 | |
| +--------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Mobile screen                      |
| +--------------------------------+ |
| | Public navigation              | |
| | Home | Guides | Sign in        | |
| | Templates when enabled         | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Sign-in                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Sign-in entry                  | |
| | Continue to Keycloak | Create  | |
| | account                        | |
| +--------------------------------+ |
| +--------------------------------+ |
| | Return context                 | |
| | Requested in-site destination  | |
| | Retry sign-in when an attempt  | |
| | ends                           | |
| +--------------------------------+ |
+------------------------------------+
```

Keycloak handles login and signup. [Callback](#callback) returns the person to the authorized dashboard route.

## Callback

`/callback` · MVP

**Desktop**

```text
+------------------------------------------------------------------------+
| Callback document (empty view)                                         |
+------------------------------------------------------------------------+
```

**Mobile**

```text
+------------------------------------+
| Callback document (empty view)     |
+------------------------------------+
```

An empty transition performs the PKCE exchange. Success opens the requested dashboard route within the authenticated shell. A refused exchange returns to sign-in with a retry path. See D67 in the [decision register](../01-product-and-decisions.md#decision-register).
