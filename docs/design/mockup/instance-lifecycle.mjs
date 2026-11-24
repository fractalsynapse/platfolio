import { deploymentSnapshots, environmentSecretNames } from "./fixtures.mjs";

const actions = {
  suspend: {
    title: "Suspend",
    reviewTitle: "Review suspension",
    summary: "Pause serving the instance and retain its data.",
    effects: [
      ["Railway compute", "Stop managed application compute across Production and Staging. Endpoints served by stopped services become unavailable."],
      ["Railway data", "Keep the project, databases, volumes, and backups. Retained resources can still incur Railway charges."],
      ["Connections", "Keep domain settings and the repository. Pause managed deployments until the team resumes the instance."],
    ],
  },
  resume: {
    title: "Resume",
    reviewTitle: "Review resume",
    summary: "Restart the instance with its retained configuration and data.",
    effects: [
      ["Railway compute", "Restart suspended services using the last applied configuration in each environment."],
      ["Railway data", "Use the retained databases and volumes in their existing locations."],
      ["Verification", "Check service health and HTTPS after startup. Until the checks pass, the previous smoke result is historical."],
    ],
  },
  remove: {
    reviewTitle: "Review removal",
    summary: "End Platfolio management and keep the stack with the team.",
    effects: [
      ["Railway compute", "Keep each service in its current state. Running services continue to run and suspended services stay stopped."],
      ["Railway data", "The team keeps its project, databases, volumes, backups, and domains. Railway resource charges continue where applicable."],
      ["Handoff", "Switch to the team’s own deployment workflow and retire the Platfolio workflow through a repository change. Revoke instance-specific grants and keep shared connections needed by other instances."],
    ],
  },
};

export function lifecycleStatus(instance) {
  if (instance.lifecycle === "removed") return "Removed from Platfolio · Demo";
  if (instance.lifecycle === "suspended") return "Suspended · Demo";
  if (instance.lifecycle === "resumed") return "Resumed · Demo";
  return "Managed · Demo";
}

export function sampleExport(team, instance) {
  const revisions = Object.values(deploymentSnapshots).map(run => [
    `- ${run.label}: ${run.release ? `release ${run.release}, ` : ""}commit ${run.commit}`,
    `  - Site: ${run.hosts.site}`,
    `  - API: ${run.hosts.api}`,
    `  - OIDC issuer: ${run.issuer}`,
  ].join("\n"));
  return [
    `# ${team.slug}/${instance.slug} — sample export`,
    "Design preview. This file contains a configuration inventory and a restore checklist. Actual backups and credentials stay with the team.",
    `Source repository: https://github.com/${instance.repository}`,
    "## Recorded environments",
    revisions.join("\n"),
    "## Secret inventory (names only)",
    Object.entries(environmentSecretNames).map(([name, note]) => `- ${name}: ${note}`).join("\n"),
    "## Restore and verify independently",
    [
      "1. Check out each applied revision. Keep the Compose manifest, environment registry, rendered Railway configuration, and deployment workflow.",
      "2. Take PostgreSQL dumps and volume backups from the team’s Railway project. Record checksums and verify that the backups can be restored.",
      "3. Restore into an isolated environment. Supply secrets from the team’s own store and verify the database, site, API, and sign-in before routing traffic.",
      "4. Move deployment ownership to the team’s workflow. Retire the Platfolio workflow and revoke instance-specific access after independent verification.",
    ].join("\n"),
  ].join("\n\n") + "\n";
}

export function createInstanceLifecycle({ heading, panel, link, badge, escape, authError, go, path, teamPath, isOwner, recordActivity }) {
  let current;

  function review(action, instance, exportLink) {
    const { reviewTitle, effects } = actions[action];
    return `<dialog class="team-dialog lifecycle-dialog" data-lifecycle-review="${action}" aria-labelledby="review-${action}">
      <h2 id="review-${action}">${reviewTitle}</h2>
      <dl class="facts"><div><dt>Instance</dt><dd>${escape(instance.name)} · Production and Staging</dd></div>
        ${effects.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
      ${action === "remove" ? `<div class="actions">${exportLink}</div>` : ""}
      <form class="form" data-lifecycle-confirm="${action}">
        ${action === "remove" ? `<label for="confirm-instance">Type <code>${escape(instance.slug)}</code> to confirm</label>
          <input id="confirm-instance" name="instance" autocomplete="off" spellcheck="false" required aria-describedby="lifecycle-error">
          <div id="lifecycle-error">${authError()}</div>` : ""}
        <div class="actions">
          <button class="button secondary" type="button" data-lifecycle-cancel autofocus>Cancel</button>
          <button class="button ${action === "remove" ? "danger" : "primary"}" type="submit">${action === "remove"
            ? "Confirm removal in demo" : `Simulate ${action === "suspend" ? "suspension" : "resume"}`}</button>
        </div>
      </form>
    </dialog>`;
  }

  function page(team, instance) {
    const owner = isOwner(team);
    const removed = instance.lifecycle === "removed";
    const suspended = instance.lifecycle === "suspended";
    const actionsAllowed = removed ? [] : [suspended ? "resume" : "suspend", "remove"];
    current = { team, instance, actionsAllowed };
    const lastOutcome = {
      suspended: "Suspension simulated. Production and Staging are paused in this walkthrough. The team retains its Railway data.",
      resumed: "Restart simulated. The recorded smoke results predate this restart. A new health check would verify both environments.",
      removed: instance.removedWhileSuspended
        ? "Management ended in the demo. The stack stays suspended in the team’s Railway project. Export and handoff remain available here."
        : "Management ended in the demo. The running stack stays with the team in Railway. Export and handoff remain available here.",
    }[instance.lifecycle];
    const status = lastOutcome ? `<p class="notice" role="status">${lastOutcome}</p>` : "";
    const exportLink = `<a class="button secondary" download="${team.slug}-${instance.slug}-sample-export.md"
      href="${path(team.slug, instance.slug)}/sample-export.md">Download sample export</a>`;
    const exportPanel = panel("Export", `<p>Take the applied configuration and restore instructions with you. The team exports database and volume backups directly from Railway.</p>
      <ul class="coverage-list">
        <li>Applied revisions, configuration, and workflow inventory</li>
        <li>Secret names and where to supply them</li>
        <li>Backup, restore, and independent deployment checklist</li>
      </ul>
      ${owner ? `<div class="actions">${exportLink}</div>` : '<p class="muted">Ask a team owner to export this instance.</p>'}`);
    const controls = removed
      ? panel("Operate independently", `<ol class="coverage-list">
          <li>Verify the stack and backups in the team’s Railway project.</li>
          <li>Move deployment to a team-owned workflow and retire the Platfolio workflow in GitHub.</li>
          <li>Revoke access dedicated to this instance. Keep shared grants used by other instances.</li>
        </ol><div class="actions">${link(teamPath(team.slug), "Back to team workspace", "button secondary")}</div>`)
      : panel("Manage compute", `<ul class="resource-list lifecycle-action-list">
        ${["suspend", "resume"].map(action => `<li class="resource-row">
          <div class="item-text"><strong>${actions[action].title}</strong><span>${actions[action].summary}</span></div>
          ${owner && actionsAllowed.includes(action)
            ? `<button class="button secondary" type="button" data-lifecycle-action="${action}">${actions[action].reviewTitle}</button>`
            : owner ? `<span class="muted">${suspended ? "Already suspended" : "Available after suspension"}</span>` : ""}
        </li>`).join("")}</ul>
        ${owner ? "" : '<p class="muted">A team owner can suspend or resume the instance.</p>'}`);
    const removal = removed ? "" : panel("Remove from Platfolio", `
      <p>End management for this instance. Its Railway project and data stay with your team. A shared service with active consumers needs a handoff before it can be removed.</p>
      ${owner ? '<div class="actions"><button class="button secondary" type="button" data-lifecycle-action="remove">Review removal</button></div>'
        : '<p class="muted">A team owner can remove this instance.</p>'}`, "context-panel");
    return `${heading(team, "Lifecycle", "Review how each action affects Production and Staging.")}
    <div id="instance-lifecycle">
      ${status}
      <div class="page-columns"><div>${controls}${removal}</div>
        <div>${panel("Instance state", `${badge(lifecycleStatus(instance), suspended ? "attention" : "neutral")}
          <dl class="facts"><div><dt>Railway project</dt><dd>Team-owned · ${escape(instance.name)}</dd></div>
          <div><dt>Repository</dt><dd>${escape(instance.repository)}</dd></div></dl>`, "context-panel")}${exportPanel}</div>
      </div>
      ${owner ? actionsAllowed.map(action => review(action, instance, exportLink)).join("") : ""}
    </div>`;
  }

  function connect(root) {
    const view = root.querySelector("#instance-lifecycle");
    if (!view) return;
    const { team, instance, actionsAllowed } = current;
    view.addEventListener("click", event => {
      const opener = event.target.closest("[data-lifecycle-action]");
      if (opener) view.querySelector(`[data-lifecycle-review="${opener.dataset.lifecycleAction}"]`).showModal();
      const cancel = event.target.closest("[data-lifecycle-cancel]");
      if (cancel) cancel.closest("dialog").close();
    });
    view.addEventListener("submit", event => {
      const form = event.target;
      const action = form.dataset.lifecycleConfirm;
      if (!action) return;
      event.preventDefault();
      if (!isOwner(team) || !actionsAllowed.includes(action)) return;
      if (action === "remove" && new FormData(form).get("instance") !== instance.slug) {
        form.querySelector(".form-error").textContent = "Enter the instance name shown above.";
        return;
      }
      if (action === "remove") instance.removedWhileSuspended = instance.lifecycle === "suspended";
      instance.lifecycle = { suspend: "suspended", resume: "resumed", remove: "removed" }[action];
      const href = path(team.slug, instance.slug);
      recordActivity(team, {
        kind: "lifecycle",
        label: { suspend: "Instance suspended", resume: "Instance resumed", remove: "Management removed" }[action],
        detail: `${instance.name} · Production and Staging`,
        href,
      });
      form.closest("dialog").close();
      go(href, { replace: true });
    });
  }

  return { page, connect };
}
