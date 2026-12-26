# Reusable mockup viewer

**Workflow** lists the workflows in the design index. **Screen** lists the associated captured
states. The home buttons open the reviewed public and workspace landings. **Theme** and
**Viewport** work across the library and store their selections in the browser.
[Viewer](../../viewer.html) · [Route catalog](../../library.md) · [Design index](../../../../design-index.md#reusable-mockup-viewer)

## Sources

- The viewer loads separate artwork files under `regions/` and assembles them at their native size.
  Each route recipe lists the asset and where it goes. Repeated artwork points to one shared file.
  Capture links can isolate a region for drift checks using `?capture=1&region=page` or the
  desired region kind. [Mockup authoring](../../regions/README.md)
- The design index’s **Pages and handoffs** links determine workflow order.
  `workflow-handoffs.json` scopes the shared Review change and Operation examples.
  `workflow-context.json` scopes captures where a route serves multiple tasks.
- The team credits review table provides the draft states, route IDs, and screen bookmarks.
  The generator checks that each bookmark has a capture and belongs to a displayed workflow.
  The draft and previously reviewed screens use the same renderer. New composed states can
  register in `regions/states.json` and enter the same workflows.
- Image hashes and dimensions are pinned in `reviewed-baselines.json`. Review status stays with
  the original review round. The two historical pilot reference archives are retained as evidence.
- The compact source set uses high-quality 4:4:4 AVIF for large panels where the encoding passes
  the color and alpha checks. Chrome consolidation compares equal-sized artwork within the same
  theme and viewport. The team proposals and priorities rails isolate the menu from variable padding.
- Compaction reduced region artwork from 832 MiB to 239 MiB. It consolidated 1,130 header files
  and 3,187 footer files. The original capture inventory still contains all 3,983 baselines.
- `composite-layouts.mjs` records measured boundaries for Feedback captures with a host page,
  workspace access screens, Workbench app pages, and the registry-handover capture. Verification
  checks those placements. This split 96 additional variants and left 108 single-surface variants.
  All 77 previous visual fingerprints were preserved, and 14 comparisons were added. Region
  artwork decreased by a further 324 KiB through reuse of host and chrome assets.

## Verify

Run `pnpm run mockups:verify` with Playwright Chromium installed. It checks original digests,
region dimensions and coverage, generated navigation metadata, and the exact pixels of sampled
frames. `reviewed-visual-diffs.json` records the original and optimized pixel hashes where the
compaction changes pixels. The report counts and highlights those differences against the original.
A browser test serves a one-pixel modification of one header, footer, and rail source and compares
dependent screens with control screens. CI retains both reports from `test-results/mockup-viewer/`.
Product
acceptance is tracked in the [checklist](../../../../checklist.md#team-priority-credits-acceptance).

Run `node docs/design/mockups/assets/mockup-viewer/migrate.mjs` to update the catalog after a route
or state mapping changes. This leaves hand-edited region artwork and placement recipes intact.
`--record` is for an explicitly reviewed update to the original-image digest inventory.

`compact-regions.mjs --apply` optimizes eligible regions and rewrites their references. After reviewing
a compaction, `verify-reviewed.mjs --record-compaction` can record its bounded pixel differences.
Use `verify-reviewed.mjs --record-additional-frames` when adding comparison cases while retaining
the existing fingerprints. These commands preserve the original capture files.
