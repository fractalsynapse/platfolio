---
name: platform-manifest
description: Use when adding a platform to the catalog, updating Compose import or hosting configuration, or changing how a manifest becomes a provider plan.
---

# Import Compose and verify the hosting plan

Follow [project instructions](../../../AGENTS.md),
[the hosting input reference](../../../design/reference/03-manifest-spec.md),
and [the deployment workflow](../../../design/workflows.md#review-deploy-and-verify-the-first-environment).

1. Read the app's normal Compose at a pinned source revision. Keep any Platfolio
   hosting decisions in the deployment settings. Preserve existing embedded
   metadata for previously recorded sources.
2. Validate Compose and the separate hosting settings. Check image pins,
   exposure, environments, resources, domain conflicts, and secret names.
   Report unsupported features with the service and setting involved.
3. Build the provider plan with the actual deployment target, exact image
   pins, named secret sources, and resource bindings. Keep the app's source
   and the resolved plan available for review and recovery.
4. Run the manifest, provider-plan, and repository checks locally. Use the
   existing authorized staging target if a provider-specific behavior needs
   a hosted check. Confirm provider read-back before claiming hosted support.

Use the [capability skill](../capability-seams/SKILL.md) for changes to provider
contracts and the [safety checks](../tenant-safety-check/SKILL.md) for
deployment or recovery claims.
