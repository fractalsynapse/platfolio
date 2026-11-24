import { recordedChecksId } from "./fixtures.mjs";

const eventDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const dayLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayKey = date => date.toISOString().slice(0, 10);
const scopeLabel = { deployment: "Deployment", lifecycle: "App management", configuration: "Configuration", domain: "Domain", team: "Team", template: "Template" };

export function createTeamActivity({ panel, link, badge, escape, environmentPath }) {
  const demoEvents = new Map();

  function record(team, actor, event) {
    if (!demoEvents.has(team.slug)) demoEvents.set(team.slug, []);
    demoEvents.get(team.slug).unshift({ ...event, actor, at: event.at ?? new Date().toISOString() });
  }

  function timeline(team) {
    const captured = team.instances.flatMap(instance => Object.entries(instance.recordedEnvironments ?? {}).map(([env, run]) => ({
      kind: "deployment",
      label: `${run.label} deployment checks passed`,
      detail: `${instance.name} · ${run.release ? `Release ${run.release} · ` : ""}${run.commit}`,
      at: run.observedAt,
      actor: "Deployment check",
      href: instance.lifecycle === "removed" ? undefined : environmentPath(team.slug, instance.slug, env, "deployments", recordedChecksId),
      captured: true,
    })));
    return [...captured, ...(demoEvents.get(team.slug) ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  }

  function when(event) {
    return `<time datetime="${event.at}">${eventDate.format(new Date(event.at))}</time>`;
  }

  function deploymentActivity(events) {
    const deployments = events.filter(event => event.kind === "deployment");
    if (!deployments.length) return panel("Deployment activity", '<p class="empty-state">Once a deployment is checked, it will appear here.</p>');

    const utc = new Date();
    const days = Array.from({ length: 14 }, (_, index) =>
      new Date(Date.UTC(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate() - 13 + index)));
    const counts = new Map();
    for (const event of deployments.filter(item => item.captured)) {
      const key = dayKey(new Date(event.at));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const total = days.reduce((sum, date) => sum + (counts.get(dayKey(date)) ?? 0), 0);
    return panel("Deployment activity", `
      <p class="muted"><strong>${total}</strong> ${total === 1 ? "deployment" : "deployments"} checked in the last 14 days</p>
      <div class="deployment-chart">
        <ol class="deployment-bars" aria-label="Deployments that passed checks each day (UTC)">
          ${days.map(date => {
            const count = counts.get(dayKey(date)) ?? 0;
            const label = `${dayLabel.format(date)}: ${count} ${count === 1 ? "deployment" : "deployments"} passed`;
            return `<li data-count="${Math.min(count, 2)}" title="${label}"><span class="visually-hidden">${label}</span></li>`;
          }).join("")}
        </ol>
        <div class="deployment-range" aria-hidden="true"><span>${dayLabel.format(days[0])}</span><span>${dayLabel.format(days.at(-1))} · UTC</span></div>
      </div>
      <ul class="resource-list deployment-activity-list">${deployments.slice(0, 5).map(event => {
        const summary = `<span class="item-text"><strong>${escape(event.label)}</strong><span>${escape(event.detail)} · ${when(event)}</span></span>
          ${event.captured ? badge("Passed", "success") : badge("Requested · Demo", "attention")}`;
        return `<li>${event.href
          ? `<a class="list-link" data-route href="${escape(event.href)}">${summary}<span class="chevron" aria-hidden="true">›</span></a>`
          : `<div class="resource-row">${summary}</div>`}</li>`;
      }).join("")}</ul>`, "profile-activity");
  }

  function activityLog(events, morePath) {
    const shown = morePath ? events.slice(0, 5) : events;
    return panel("Activity log", shown.length ? `
      <ol class="activity-timeline">
        ${shown.map(event => `<li>
          <div class="activity-meta">${badge(scopeLabel[event.kind])}${when(event)}</div>
          ${event.href ? link(event.href, event.label, "activity-event") : `<strong class="activity-event">${escape(event.label)}</strong>`}
          <p>${escape(event.actor)} · ${escape(event.detail)}${event.captured ? "" : " · Demo"}</p>
        </li>`).join("")}
      </ol>
      ${morePath && events.length > shown.length ? `<div class="actions">${link(morePath, "All activity", "button secondary")}</div>` : ""}`
      : '<p class="empty-state">No hosting activity recorded for this team yet.</p>');
  }

  function profile(team, morePath) {
    const events = timeline(team);
    return deploymentActivity(events) + activityLog(events, morePath);
  }

  return { record, profile, log: team => activityLog(timeline(team)), clear: () => demoEvents.clear() };
}
