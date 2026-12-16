# @platfolio/codex

Codex App Server adapter for authorized support worker tasks.

The release build bundles this workspace and sets its npm version from the stable Platfolio repository tag.

The support worker can subscribe to turn and tool progress. App Server handles
the run lifecycle while the worker retains authority over its registered tools
and approval workflows.
