# Team priority credits mockup audit

**Draft screen review, December 24, 2026.** Choose a documented workflow and follow its captured states in the workflow viewer. The table below describes the actions and outcomes those screens represent.
[Open the viewer](../../viewer.html#proposals) ·
[Route captures](../../README.md#team-priority-credits-draft) ·
[Contract review](../../../../design-index.md#proposed-team-priority-credits-and-support)

Team, proposal, subscription and support states use the Platfolio shells. The dock captures show a preserved Workbench dialog and screenshot review. Starter Web shows the widget embedded in a hosted application. The agent remains a sub-tab of the publisher’s Support section.

| Workflow | Action represented by the captures | Expected outcome |
| --- | --- | --- |
| Team ballot | Start on a public proposal as a signed-in person without an eligible team. Create Harbor Studio, return to the original proposal, shortlist it and find another proposal. Allocate 22 and 18. | The new team opens the original proposal under its own budget, shortlists at zero, and saves 40 allocated and 60 available. |
| Mature project | Open Proposal priorities as an owner of Harbor Studio and Northstar Studio. The fixture has 286 proposals from February 2025 through December 2026. Search DNS, filter by area and voting state, shortlist a zero-credit proposal, open revision 2 and resume the filtered directory. Reallocate and remove a funded proposal, then page delivered items. | The active eligible team is selected. Each team keeps its own budget and draft. The removed direct vote returns ten credits only on save. Earlier text carries its own date and current priority is labeled separately. |
| Public delivery tracker | Open Public proposals in Active. Search and filter, open an implementing item, then return. Switch to Delivered using the sub-tab. Search for a legacy delivered record without verified release evidence, clear the search, page and open a verified release. Follow Proposal priorities into team setup. | Only accepted, implementing and staging work appears in Active. Delivered lists only rows with release evidence. Returning from details preserves the view, query and page. The next step for voting opens the team workspace. |
| Team delivery tracker | Open Proposals from Harbor Studio's Team section on desktop or compact. Switch sub-tabs, open a detail and return to page two. Move to Proposal priorities, Proposals, and Development subscriptions through the Team section. Finally open Public proposals from the footer. | The team identity and Team section are present in lists and details. Proposals remains selected while its sub-tabs change. The results and unsaved allocations survive switching sections. The public tracker opens separately with its own search and paging. |
| Reporter and support | Open Feedback, send PF-1047, and continue to the hub as the reporter and team owner. Reserve 20 credits and return to the private thread. Switch to the publisher queue from the review toolbar and answer the case. Return to the reporter fixture to inspect the response. | The balance drops to 40 once; critical work stays ahead of the boost; the boost moves PF-1047 ahead of a comparable case; the response uses the reservation; the private tracker shows 20 used. |
| Feedback dock and evidence | Change the TTL in Workbench's open DNS dialog and open Diagnostics. Open Feedback, review the viewport and mask the record value. Attach the redacted preview, select two files, remove one, then close the dock and change the TTL again. Reopen, verify that the attached image still shows the first TTL, use full-size and fit review, then send. Open the capture-unavailable and interrupted-file fixtures. | The dock is alongside the site on desktop and below it on compact. The same host document, viewport width, dialog, popover and unsaved TTL survive dock focus and updates. The preview reproduces the edited fixture and masks both selected fields. Host edits after attaching leave the approved screenshot intact. Only the chosen attachment names appear on the simulated report. The draft survives capture and file errors. |
| Hosted widget and Agent navigation | Open the widget in the Starter Web fixture and close it after starting a screenshot preview. Separately, enter Agent from Support on the publisher's spoke. | Widget navigation stays with the app that opened it. Agent is selected inside the existing Support section. |
| Worker and delivery | Open the spoke support agent, inspect its priority reason and draft, review the public text and issue link, approve publication, inspect the ranking, and follow the verified candidate. | The hub outcome links the canonical proposal. The reporter sees the same 20 credits counted and the team still has 40 available. The review preserves its 146 credits, 24 teams, and observation time. The delivered state cites the verified release. |
| Billing | Review 50 extra credits, follow the simulated Stripe return, inspect a failed invoice, then recover that invoice. Change the next quantity to 75. | The first quote is $25.00, the returned checkout stays pending, the failure leaves 100 free, the verified invoice gives 150, and the next approved quote is $37.50. |

## Interface audit

| Actor | Binding and authority | Expected observable evidence |
| --- | --- | --- |
| Team owner | Product REST team ballot and first-party approval, with the current project, period and revision | One project-scoped shortlist and budget change. A stale write has no side effect. Public MCP tools expose aggregate data. |
| Intended reporter and current owner | Spoke report context, opaque hub intent, scoped interactive approval, and spoke read-back | Private thread restored. Exact reservation or current actionable blocker. |
| Reporter capturing evidence | Preserved host viewport, independent feedback frame and existing `uploadFeedbackAttachment` | The mock uses an isolated host document and a sanitized, simulated preview. Real capture, pixel fidelity, redaction flattening, file transfer and staging are implementation acceptance work. |
| Opted-in support worker | Private `platfolio_support_read_intake` and `platfolio_support_send_clarification` on the assigned project | Fresh ready ordering and reason. A clarification holds the reservation. An approved substantive answer records one response through the spoke. A retry returns the same response outcome. |
| Publisher maintainer | Shared reviewed publication and technical review flow | Exact reviewed public document, one issue mapping, ranking snapshot, and verified published release. |
| Public agent | Product `platfolio_list_proposals`, `platfolio_get_proposal`, `platfolio_list_proposal_revisions`, and `platfolio_list_contributors` | Aggregate supporting teams, public progress and published editions, with private allocations and funding details excluded. |
| Buyer owner and provider | Quote/Checkout, reviewed quantity change, signed invoice and provider read-back | Invoice-backed credits or outstanding payment. Prototype review ends before any real provider transaction. |

## Observed review checks

Chromium replayed the eight journeys and the recovery controls at 1440 px and 360 px in both
themes. It inspected 77 indexed states per configuration and rendered 296 route-local captures
for 74 states. The two explorer landing states and the closed hosted launcher fixture were replayed
without new route captures.
Product contract validation, temporary OpenAPI type generation, nine delivery-group schema examples,
and the mockup inventory link check passed. The full repository gate stopped at the CLI plugin check
because the local workspace could not resolve `@platfolio/kernel`. Implementation acceptance remains open.

## Verify the screen display

Run `pnpm run mockups:verify` to check the workflow menus and compare captured pixels. See the
[implementation checklist](../../../../checklist.md#team-priority-credits-acceptance) for planned
REST/MCP, PostgreSQL, real worker, and sandbox verification.
