# Database baseline

Apply the numbered migrations with `pnpm run db:migrate` or the API's migration
setting. These files establish a fresh Platfolio schema for the rebuild. They
define the tables, constraints, and indexes used by the retained hosting,
marketplace, and support capabilities. New product data starts empty.

The runner locks the selected schema for the transaction and records each
applied version and filename in `schema_migrations`. Startup verifies the full
shipped ledger before reporting readiness. The former deployment's ledger
requires a separate cutover to a fresh schema or database. Applying migrations
against that ledger fails before any product state changes.

Add further schema changes as contiguous numbered files. Keep shipped files
immutable. Test schema changes against PostgreSQL, including fresh startup and
restart. Use a named disposable Compose project or integration schema for reset
tests.

[Implementation plan](../../docs/plan.md)
