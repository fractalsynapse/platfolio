// Presentation snapshots from the published Compose manifests.
// The source commits are review evidence. Instance setup will resolve and record its own ref.
const templates = [
  {
    id: "starter-web", title: "Starter Web Service",
    summary: "Run a public web UI and JSON API backed by managed PostgreSQL.",
    repository: "fractalsynapse/platfolio-starter-web", commit: "f2a095711f98696a98ed1711a87ed288ef034bf4",
    kind: "Web", mode: "Development", service: "web", ingress: "Public web endpoint",
    resource: "PostgreSQL · app-db", production: "main", staging: "staging", developmentOverlay: true,
  },
  {
    id: "starter-worker", title: "Starter Worker Service",
    summary: "Run a background worker with state on a volume that survives redeployment.",
    repository: "fractalsynapse/platfolio-starter-worker", commit: "d270cd25777c030a4035fbce38793f83b73cadd2",
    kind: "Worker", mode: "Development", service: "queue", ingress: "No public endpoint",
    resource: "5 GB retained volume · job-state", production: "main", staging: "staging", developmentOverlay: true,
  },
  {
    id: "shared-identity", title: "Shared Identity (Keycloak)",
    summary: "Run a shared OIDC issuer that other instances can bind to.",
    repository: "fractalsynapse/platfolio-shared-identity", commit: "4d0e298f3dd4c0fb24737f4b493da972aa12ba1c",
    kind: "Web", mode: "Hosted", service: "keycloak", ingress: "Public OIDC endpoint",
    resource: "PostgreSQL · keycloak-db", production: "main", provides: "Identity (OIDC)",
    requirement: "Supply the Keycloak administrator password through the configured secret custody path.",
  },
];

export const findTemplate = id => templates.find(template => template.id === id);
const detailsPath = template => `/templates/${template.id}`;

export function createTemplateCatalog({ heading, panel, link, escape, breadcrumb }) {
  function facts(entries) {
    return `<dl class="facts">${entries.map(([label, value]) =>
      `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl>`;
  }

  function list(destination) {
    return `<ul class="resource-list">${templates.map(template => `<li>
      <a href="${escape(destination(template))}" data-route class="list-link template-link">
        <span class="item-text">
          <strong>${escape(template.title)}</strong>
          <span>${escape(template.kind)} · ${escape(template.mode)}</span>
          <span class="template-summary">${escape(template.summary)}</span>
        </span>
        <span class="chevron" aria-hidden="true">›</span>
      </a>
    </li>`).join("")}</ul>`;
  }

  function catalog() {
    return `<main class="public-shell" id="main">
      ${breadcrumb("Templates", ["Home", "/"])}
      ${heading("Templates", "Choose a published platform to start from.")}
      <div class="panel">${list(detailsPath)}</div>
    </main>`;
  }

  function detail(template, destination, teamName) {
    if (!template) return `<main class="public-shell" id="main">
      ${breadcrumb("Template unavailable", ["Home", "/"], ["Templates", "/templates"])}
      ${heading("Template unavailable", "This template is outside the published catalog.")}
      ${link("/templates", "Browse templates", "button secondary")}
    </main>`;

    const source = `https://github.com/${template.repository}`;
    const snapshot = `${source}/blob/${template.commit}`;
    return `<div class="layout"><main class="public-shell" id="main">
      ${breadcrumb(template.title, ["Home", "/"], ["Templates", "/templates"])}
      ${heading(template.title, template.summary)}
      <div class="actions">
        ${link(destination, teamName ? `Use template for ${teamName}` : "Use template", "button primary")}
        ${link("/templates", "All templates", "button secondary")}
      </div>
      <div class="page-columns">
        <div>
          ${panel("What runs", facts([
            ["Type", `${template.kind} · ${template.mode}`],
            ["Service", template.service],
            ["Public access", template.ingress],
            ["Data", template.resource],
            ...(template.provides ? [["Provides", template.provides]] : []),
          ]))}
          ${panel("Environments", facts([
            ["Production branch", template.production],
            ["Staging branch", template.staging ?? "Staging disabled"],
            ["Local development", template.developmentOverlay ? "Compose development overlay" : "Hosted template"],
          ]))}
        </div>
        <div>
          ${panel("Source", `${facts([["Repository", template.repository], ["Reviewed commit", template.commit.slice(0, 7)]])}
            <ul class="source-links">
              <li><a href="${source}" target="_blank" rel="noopener">Repository</a></li>
              <li><a href="${snapshot}/compose.yaml" target="_blank" rel="noopener">Compose manifest</a></li>
              <li><a href="${snapshot}/environment.yaml" target="_blank" rel="noopener">Environment registry</a></li>
              ${template.developmentOverlay ? `<li><a href="${snapshot}/compose.dev.yaml" target="_blank" rel="noopener">Development overlay</a></li>` : ""}
            </ul>`)}
          ${panel("Before setup", `<p>Platfolio version 0.4.0 or newer in the 0.x series. Choose the tenant repository and provider workspace during setup.</p>
              ${template.requirement ? `<p>${escape(template.requirement)}</p>` : ""}`)}
        </div>
      </div>
    </main></div>`;
  }

  function setup(team, template, selectionPath) {
    const path = selectionPath(team);
    if (!template) return `${heading("Choose a template", team.name)}
      <div class="panel">${list(item => `${path}?template=${item.id}`)}</div>`;

    return `${heading("Review template", team.name)}
      ${panel("Selected template", `${facts([
        ["Template", template.title],
        ["Template source", template.repository],
        ["Reviewed commit", template.commit.slice(0, 7)],
        ["Team", team.name],
        ["Environments", template.staging ? "Production and staging" : "Production"],
      ])}
      <div class="actions">${link(path, "Change template", "button secondary")}
        ${link(detailsPath(template), "View template details", "button secondary")}</div>`)}
      ${panel("Next in setup", "<p>Choose your tenant repository and provider workspace, then review the resources to provision.</p>")}`;
  }

  return { catalog, detail, setup };
}
