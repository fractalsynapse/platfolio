# Target architecture and invariants

Platfolio lets teams deploy Docker Compose projects through a private workspace
connected to a central marketplace. Follow the [product design](../design.md),
[workflow guide](../workflows.md), and [backend architecture](02-architecture.md)
for current scope and boundaries.

## Invariants

- **Installation ownership.** The hub launches private Platfolio. Each private
  workspace manages its own apps and environments in the connected hosting account.
- **Scope.** Resolve installation, team, role, and resource before acting. A hub
  account alone grants no spoke membership. UI, API and agent callers share policy.
- **Credential custody.** Keep local secrets, private registry credentials, and
  private feedback in the responsible installation. Redact values from evidence.
- **Compose source.** Keep the application's Compose file usable for local
  development. Pair it with separate Platfolio hosting choices and verify each
  resolved provider target.
- **Release identity.** Keep immutable image digests, exact acquisition receipts,
  and the applied pin per app environment. Recovery depends on verified artifacts.
- **Operations.** Record intent before execution. Bind human approval to exact
  plans where required. Reconcile interrupted provider requests before retrying.
- **Composition.** Keep provider-specific implementation behind contracts and
  wire capabilities with Cordis plugins. [Cordis seams](10-cordis-kernel-and-extension-seams.md)

The [decision register](01-product-and-decisions.md) tracks accepted choices.
The [workflow guide](../workflows.md) identifies what belongs in current product
work and which experiences are deferred.
