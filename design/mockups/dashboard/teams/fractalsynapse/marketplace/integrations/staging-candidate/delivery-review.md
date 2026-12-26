# Automatic staging delivery review

This proposal uses fixture build run 42, the Rehearsal team, three enrolled
Server runners and an existing private workspace. The current interactive
candidate workflow remains available in the same explorer.

| Step | Start or action | Evidence |
| --- | --- | --- |
| Routine staging PR | Maintainer receives the PR link. The PR and deployment can advance once the required checks pass. | CI evidence pins the exact successful staging build, attempt and signed candidate. |
| [Runner updates](preview.html#scheduled-light) | The staging hub reconciles the configured candidate and runs the existing guarded fleet update. | Show the build, verified host count and why the workspace is waiting. |
| [First blocker](preview.html#paused-light) | A host stops reporting readiness. Open this branch from the screen index. | [360 px light](paused-360-light.png) · [360 px dark](paused-360-dark.png) · [Desktop light](paused-1440-light.png) · [Desktop dark](paused-1440-dark.png) |
| [Verified](preview.html#finished-light) | From Runner updates, open rollout status after all targets and the workspace pass. | [360 px light](finished-360-light.png) · [360 px dark](finished-360-dark.png) · [Desktop light](finished-1440-light.png) · [Desktop dark](finished-1440-dark.png) |
| Workspace link | Open the verified workspace. | A new tab opens and the status page stays open. Replay uses a local response for the fixture hostname. |
| MCP | An authorized team member lists staging candidates. | The response contains the verified delivery state and first blocker when applicable. The same tool provides no delivery write. |
| Production | A reviewed PR to `main` is ready. | Deployment still requires the maintainer's release decision and Production checks. |

Run `node delivery-replay.mjs` from this directory to replay both themes at
1440 px and 360 px. Add `--captures` to refresh the linked screenshots.
