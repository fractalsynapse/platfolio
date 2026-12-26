# Mockup region sources

Every displayed state is assembled from artwork files in this directory. For example, a team state
can use a shared header, a route-specific scope and sidebar, a state-specific page, and a shared
footer. The feedback dock has its own region. The viewer uses the same renderer for every workflow.
[Workflow viewer](../viewer.html) · [Design index](../../../design-index.md#pages-and-mockups)

| Location | What to edit there |
| --- | --- |
| `<region>/all/<component>/<variant>.webp` | Shared artwork used across routes. For example, the named artwork under `header/all/hub-home/` is the reviewed hub landing header. |
| `<region>/<route-id>/shared/<component>.webp` | Artwork reused by states on one route. |
| `<region>/<route-id>/<state-id>/<variant>.avif` or `.webp` | Artwork specific to one state. Large content regions typically use AVIF. |
| `<region>/<route-id>/reviewed.js` | Region placements for that route. Each entry has `[x, y, width, height, assetPath]` in original viewport pixels. The route ID corresponds to a path pattern in the design index. |
| `states.json` | Metadata for new states composed directly from region artwork. |

Shared chrome uses canonical artwork for pixel-identical files and visually matching same-size
variants with minor codec differences. The team proposal sidebars share their menu artwork across
different page heights. Integrated Feedback captures share host artwork and keep the dock content
in its own region. Workspace access, Workbench app pages, and the registry-handover capture also
separate their reusable chrome. Standalone forms and widgets each occupy a single region.
Whole captures outside `regions/` remain immutable comparison inputs and bookmark identifiers.

## Change an existing design

1. Find the route in the [design index](../../../design-index.md#pages-and-mockups). Open the
   region placement file for that route and look up the screen and variant. The asset path is
   the file to edit. Search for that exact path in `regions/` to see all consumers.
2. Replace the artwork at that path to update every consumer. A change that fits the existing
   bounds needs no recipe changes. If the artwork dimensions change, update the dependent
   placements so the frame still has full, nonoverlapping coverage.
3. Reload the viewer and use **Screen** to inspect layouts that use the edited part. For drift
   checks, add `?capture=1&region=page` before the URL fragment to isolate the page. Replace
   `page` with the relevant region kind. Theme and viewport variants have their own artwork
   where they differ.

## Compose a new state

Capture the production screen for existing behavior and preserve its approved layout. For a
proposed interaction, render it with the product's actual shell, components, and theme using
scoped fixture data. Reuse the unchanged regions from the same layout.


Add an entry to `states.json` keyed by the new state ID. Supply its `route`, `title`, `variants`,
and `workflows`. Use route IDs and workflow anchors from the design index. Add that state and its
variants to the applicable `reviewed.js` placement files, referring to existing artwork for
shared regions and creating artwork only for changed regions. Each frame's dimensions follow its
placements. Run `node docs/design/mockups/assets/mockup-viewer/migrate.mjs` to update the viewer
catalog. The new state link has the form `viewer.html#reviewed/<state-id>`.
Append `/desktop-light`, `/desktop-dark`, `/compact-light`, or `/compact-dark` to open a specific variant.

For click-through review, a state can declare `actions` keyed by variant. Each action names an
accessible label, the destination state ID, and a `rect` of `[x, y, width, height]` over its visible
control. The rectangle uses original frame pixels and must fit inside the page region. Actions
move between mockup states and are hidden when inspecting another region.

Run `pnpm run mockups:verify` for layout coverage, comparisons against the original captures, and
the shared-source edit proof. Visual verification checks optimized frames against exact recorded
pixel hashes and shows their compression differences alongside the immutable originals.
