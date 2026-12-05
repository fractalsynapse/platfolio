# Cordis kernel and extension seams

Platfolio uses Cordis to compose its backend capabilities. Only
[packages/kernel](../../packages/kernel/src/) imports Cordis. The kernel uses the
npm version pinned in its [package manifest](../../packages/kernel/package.json)
and the shared lockfile. Business rules and provider integrations live behind
framework-independent contracts. [Decision register](01-product-and-decisions.md#decision-register)

## The seams (capability names, not implementations)

- **Contracts** define capabilities, configuration shapes, and conformance
  tests. Give a provider enough information to validate and apply a plan,
  return structured status, and identify retry or recovery conditions.
  [Capability interfaces](../../packages/contracts/src/)
- **Kernel** installs and disposes capabilities and injects their declared
  dependencies. The hosting, persistence, identity, email and source-control
  services have explicit adapters. The HTTP server lives in the kernel.
  [Kernel composition](../../packages/kernel/src/app.ts)
- **Apps** select their capabilities and adapters at startup. The hub,
  private control plane, installation worker, and support worker share
  runtime contracts and keep separate execution responsibilities.
  [Backend architecture](02-architecture.md)
- **Agents** use the configured [runner](../../packages/kernel/src/agent-runner.ts).
  The support worker supplies its scope, objectives, instructions and tools
  to the Codex App Server runtime. Tool execution stays within the granted
  capability and reports structured evidence. The product MCP server will use
  the separate [draft MCP contract](../mcp.yaml). [Support worker](../../apps/control-plane/src/support-worker/)

## Configuration and trust

Validate configuration and resolve required services before accepting work.
Use scoped injection for dependency selection. In-process plugins share the
process and require trust. The design reserves an out-of-process boundary for
third-party or tenant-authored execution. [Target invariants](00-target-architecture.md)

Use the same contract for a real provider and a local double. The
[kernel tests](../../packages/kernel/test/) verify registration, startup,
scoped access and disposal. Test provider behavior with the responsible
contract and hosted acceptance separately. Contract change classification
comes from the generated [surface baseline](../../packages/contracts/api.json).

The earlier Cordis research and E9 experiment are retained in
[Git history](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/design/10-cordis-kernel-and-extension-seams.md).
