import { deploymentSnapshots, environmentSecretNames } from "./fixtures.mjs";

export const environmentSections = {
  overview: "Overview",
  deployments: "Deployments",
  configuration: "Configuration",
  domains: "Domains",
};

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  timeZoneName: "short", timeZone: "America/New_York",
});
const buildLabel = run => run.release ? `Release ${run.release}` : "Untagged candidate";
const timestamp = date => `<time datetime="${date}">${dateTime.format(new Date(date))}</time>`;
const smokeChecks = ["Site and API status", "Build identity", "Database readiness", "Site routes"];
const services = { site: "Site", api: "Control plane API" };
const domainStages = [
  ["Awaiting DNS", "Waiting for DNS", "Pending"],
  ["Verified", "Pending", "Pending"],
  ["Verified", "Issued", "Pending verification"],
  ["Verified", "Issued", "Ready"],
];
const domainChecks = ["Simulate DNS check", "Simulate certificate issuance", "Simulate HTTPS check"];
const domainFeedback = [
  "DNS verified in the demo. Certificate issuance is pending.",
  "Certificate issued in the demo. HTTPS verification is pending.",
  "HTTPS verified in the demo.",
];

export function createEnvironmentManagement({ heading, panel, link, navLink, badge, escape, authError, go, path, canManage }) {
  const sessions = new Map();
  let current;
  const historicalStatus = () => badge("Smoke passed", "success");
  const action = (label, name, value = "", style = "secondary") =>
    `<button type="button" class="button ${style}" data-env-action="${name}" data-value="${escape(value)}">${label}</button>`;

  function list(team, instance) {
    const status = instance.lifecycle === "suspended" ? badge("Suspended · Demo", "attention")
      : instance.lifecycle === "resumed" ? badge("Health unverified · Demo", "attention") : historicalStatus();
    return `<p class="muted">Status from the latest captured Railway smoke check in each environment.</p>
      <ul class="resource-list env-list">${Object.entries(deploymentSnapshots).map(([env, run]) =>
        `<li><a href="${path(team.slug, instance.slug, env)}" data-route class="list-link">
          <span class="environment-symbol" data-environment="${env}" aria-hidden="true"></span>
          <span class="item-text"><strong>${run.label}</strong>
            <span>${buildLabel(run)} · <code>${run.commit}</code></span>
            <span>${instance.lifecycle ? "Last smoke passed" : "Checked"} ${timestamp(run.observedAt)}</span>
          </span>
          ${status}<span class="chevron" aria-hidden="true">›</span>
        </a></li>`).join("")}</ul>`;
  }

  function overview(run, url, session) {
    return `<div class="page-columns">
      ${panel("Last verified deployment", `${historicalStatus()}
        <dl class="facts fact-grid"><div><dt>Build</dt><dd>${buildLabel(run)}</dd></div>
        <div><dt>Commit</dt><dd><code>${run.commit}</code></dd></div></dl>
        <p class="panel-meta">Captured ${timestamp(run.observedAt)} · Historical Railway smoke</p>
        <div class="actions">${link(url("deployments", "captured-smoke"), "View smoke details", "button secondary")}</div>`, "deployment-panel")}
      ${panel("Manage environment", `<ul class="source-links env-quick-links">
        <li>${link(url("deployments"), session.requests.length ? "Deployments · Demo requests" : "Deployments")}</li>
        <li>${link(url("configuration"), "Configuration")}</li>
        <li>${link(url("domains"), "Domains")}</li>
      </ul>`, "context-panel")}
    </div>`;
  }

  function deployments(instance, run, url, session, detail, editable) {
    if (detail) {
      const captured = detail === "captured-smoke";
      const request = session.requests.find(item => item.id === detail);
      if (!captured && !request) return panel("Deployment unavailable", `<p>Open a deployment from this environment’s history.</p>
        <div class="actions">${link(url("deployments"), "Deployment history", "button secondary")}</div>`);
      return `<div class="page-columns">
        ${panel(captured ? "Captured Railway smoke" : "Demo redeploy request", `
          ${captured ? historicalStatus() : badge("Requested · Demo", "attention")}
          <dl class="facts fact-grid"><div><dt>Build</dt><dd>${buildLabel(run)}</dd></div>
          <div><dt>Commit</dt><dd><code>${run.commit}</code></dd></div>
          <div><dt>Target</dt><dd>${run.label}</dd></div>
          <div><dt>${captured ? "Captured" : "Requested"}</dt><dd>${timestamp(captured ? run.observedAt : request.at)}</dd></div></dl>
          ${captured ? "" : '<p class="muted">This request is held in the mockup. It has no provider run or verification result.</p>'}
          <div class="actions">${link(url("deployments"), "Deployment history", "button secondary")}</div>`, "deployment-panel")}
        ${captured ? panel("Smoke coverage", `<ul class="coverage-list">
          ${smokeChecks.map(check => `<li>${check}</li>`).join("")}
          <li>Identity protocol · ${run.protocolChecks}/${run.protocolChecks} checks passed</li></ul>`, "context-panel") : ""}
      </div>`;
    }
    const rows = [
      ...session.requests.map(request => [request.id, "Demo redeploy", badge("Requested", "attention"), request.at]),
      ["captured-smoke", buildLabel(run), historicalStatus(), run.observedAt],
    ];
    return `<div class="page-columns">
      ${panel("Deployment history", `<ul class="resource-list env-list">${rows.map(([id, label, status, at]) =>
        `<li><a href="${url("deployments", id)}" data-route class="list-link">
          <span class="item-text"><strong>${label}</strong><span><code>${run.commit}</code> · ${timestamp(at)}</span></span>
          ${status}<span class="chevron" aria-hidden="true">›</span>
        </a></li>`).join("")}</ul>`)}
      ${editable ? panel("Redeploy a build", `<p class="muted">Review the recorded build and target before requesting a demo redeploy.</p>
        <div class="actions">${action("Review redeploy", "review-deploy")}</div>`, "context-panel") : ""}
    </div>
    ${editable ? `<dialog class="team-dialog" aria-labelledby="redeploy-title">
      <h2 id="redeploy-title">Review demo redeploy</h2>
      <dl class="facts fact-grid"><div><dt>Instance</dt><dd>${escape(instance.name)}</dd></div>
      <div><dt>Environment</dt><dd>${run.label}</dd></div>
      <div><dt>Build</dt><dd>${buildLabel(run)} · <code>${run.commit}</code></dd></div></dl>
      <p class="muted">This adds a request to the ${run.label} demo history.</p>
      <div class="actions">${action("Cancel", "cancel-deploy")}${action("Request demo redeploy", "deploy", "", "primary")}</div>
    </dialog>` : ""}`;
  }

  function configuration(run, session, editable) {
    return `<div class="page-columns">
      ${panel("Secrets", `<p class="muted">Presence and service health are checked separately. Secret values are never displayed.</p>
        <ul class="resource-list">${Object.entries(environmentSecretNames).map(([name, description]) => `
          <li class="management-row"><div class="item-text">
            <strong class="env-value"><code>${name}</code></strong><span>${description}</span>
            <div class="badge-list">${session.present.has(name) ? badge("Present · Demo", "success") : badge("Presence unverified")}
              ${badge("Service health unverified")}</div></div>
            ${editable ? action(session.present.has(name) ? "Simulate replacement" : "Simulate delivery", "set-secret", name) : ""}
          </li>`).join("")}</ul>`)}
      ${panel("Application identity", `<dl class="facts"><div><dt>Issuer in the captured configuration</dt>
        <dd class="env-value">${run.issuer}</dd></div>
        ${session.issuerDraft ? `<div><dt>Proposed issuer · Demo</dt><dd class="env-value">${escape(session.issuerDraft)}</dd></div>` : ""}</dl>
        ${editable ? `<form class="form" data-env-form="issuer">
          <label for="issuer-url">Propose an issuer URL</label>
          <input id="issuer-url" name="issuer" type="url" required value="${escape(session.issuerDraft ?? run.issuer)}" aria-describedby="issuer-help">
          <span class="input-help" id="issuer-help">Preview the change for ${run.label}. The captured setting stays in use in this walkthrough.</span>
          ${authError()}
          <div class="actions"><button class="button primary" type="submit">Review change</button>
            ${session.issuerDraft ? action("Discard proposal", "discard-issuer") : ""}</div>
        </form>` : ""}`, "context-panel")}
    </div>`;
  }

  function dnsRecords(domain) {
    const records = [
      ["CNAME", domain.host, `${domain.service}.railway.example.test`],
      ["TXT", `_railway-verify.${domain.host}`, "railway-verify=demo-only"],
    ];
    return `<div class="env-dns"><h3>DNS records · Demo</h3>
      <p class="input-help">Sample records for the domain’s DNS provider. Use the full names shown here.</p>
      ${records.map(([type, name, value]) => `
        <dl class="facts fact-grid"><div><dt>Type</dt><dd>${type}</dd></div>
        <div><dt>Name</dt><dd><code>${escape(name)}</code></dd></div>
        <div><dt>Value</dt><dd><code>${value}</code></dd></div></dl>
        ${action(`Copy ${type} record`, "copy-record", `${name}\t${type}\t${value}`)}`).join("")}</div>`;
  }

  function domains(run, session, editable) {
    return `<div class="page-columns">
      ${panel("Hostnames", `<p class="muted">Public endpoints from the captured build and custom domains added in this demo.</p>
        <ul class="resource-list">
          ${Object.entries(run.hosts).map(([service, host]) => `<li class="env-domain-row">
            <div class="item-text"><strong>${host}</strong><span>${services[service]}</span></div>
            ${badge("HTTPS checked", "success")}<span class="muted">Captured ${timestamp(run.observedAt)}</span>
          </li>`).join("")}
          ${session.domains.map(domain => `<li class="env-domain-row">
            <div class="item-text"><strong>${escape(domain.host)}</strong><span>${services[domain.service]} · Demo</span></div>
            <dl class="facts fact-grid">${["DNS", "Certificate", "HTTPS"].map((label, index) =>
              `<div><dt>${label}</dt><dd>${domainStages[domain.stage][index]}</dd></div>`).join("")}</dl>
            <details class="env-domain-records"${domain === session.domains.at(-1) && domain.stage === 0 ? " open" : ""}>
              <summary>DNS setup</summary>${dnsRecords(domain)}
            </details>
            ${editable ? `<div class="actions">
              ${domainChecks[domain.stage] ? action(domainChecks[domain.stage], "check-domain", domain.host) : ""}
              ${action("Remove demo domain", "remove-domain", domain.host)}
            </div>` : ""}
          </li>`).join("")}
        </ul>`)}
      ${editable ? panel("Attach a custom domain", `<form class="form" data-env-form="domain">
        <label for="domain-host">Hostname</label>
        <input id="domain-host" name="host" placeholder="app.example.test" required maxlength="253" autocapitalize="none" spellcheck="false">
        <label for="domain-service">Service</label>
        <select id="domain-service" name="service">${Object.entries(services).map(([key, label]) =>
          `<option value="${key}">${label}</option>`).join("")}</select>
        ${authError()}
        <div class="actions"><button class="button primary" type="submit">Add demo domain</button></div>
      </form>`, "context-panel") : ""}
    </div>`;
  }

  function page(team, instance, env, section, detail) {
    const key = `${team.slug}/${instance.slug}/${env}`;
    if (!sessions.has(key)) sessions.set(key, { present: new Set(), requests: [], domains: [], issuerDraft: null, notice: "" });
    const session = sessions.get(key);
    const run = deploymentSnapshots[env];
    const url = (name, id) => path(team.slug, instance.slug, env, name, id);
    const suspended = instance.lifecycle === "suspended";
    const editable = canManage(team) && !suspended;
    current = { url, session, section, editable };
    const tabs = (label, links) => `<nav class="account-tabs" aria-label="${label}">${links.join("")}</nav>`;
    const views = {
      overview: () => overview(run, url, session),
      deployments: () => deployments(instance, run, url, session, detail, editable),
      configuration: () => configuration(run, session, editable),
      domains: () => domains(run, session, editable),
    };

    return `${heading(team, run.label)}
      <div id="environment-view">
        <div class="environment-navigation">
          ${tabs("Target environment", Object.entries(deploymentSnapshots).map(([name, item]) =>
            navLink(path(team.slug, instance.slug, name, section), item.label, env === name)))}
          ${tabs("Environment pages", Object.entries(environmentSections).map(([name, label]) =>
            navLink(url(name), label, section === name)))}
        </div>
        ${suspended ? '<p class="notice">Suspended in the demo. Resume the instance to manage this environment. The displayed smoke evidence is historical.</p>'
          : instance.lifecycle === "resumed" ? '<p class="notice">Restart simulated. A new health check would verify this environment.</p>' : ""}
        <p id="environment-notice" class="notice env-notice" role="status" tabindex="-1">${escape(session.notice)}</p>
        ${views[section]()}
      </div>`;
  }

  function connect(root) {
    const view = root.querySelector("#environment-view");
    if (!view) return;
    const { url, session, section, editable } = current;
    session.notice = "";
    const update = message => {
      session.notice = message;
      go(url(section), { replace: true, focus: false });
      root.querySelector("#environment-notice")?.focus();
    };
    view.addEventListener("click", async event => {
      const control = event.target.closest("[data-env-action]");
      if (!control) return;
      const { envAction, value } = control.dataset;
      if (envAction === "copy-record") {
        const notice = view.querySelector("#environment-notice");
        try {
          await navigator.clipboard.writeText(value);
          notice.textContent = "Sample DNS record copied.";
        } catch {
          notice.textContent = "Clipboard unavailable. Select the record text to copy it.";
        }
        return;
      }
      if (!editable) return;
      if (envAction === "review-deploy") view.querySelector("dialog").showModal();
      if (envAction === "cancel-deploy") view.querySelector("dialog").close();
      if (envAction === "deploy") {
        const id = `demo-${session.requests.length + 1}`;
        session.requests.unshift({ id, at: new Date().toISOString() });
        go(url("deployments", id));
      }
      if (envAction === "set-secret") {
        session.present.add(value);
        update("Secret delivery simulated. Service health remains unverified.");
      }
      if (envAction === "discard-issuer") {
        session.issuerDraft = null;
        update("Issuer proposal discarded.");
      }
      const domain = session.domains.find(item => item.host === value);
      if (domain && envAction === "check-domain" && domainChecks[domain.stage]) {
        const message = domainFeedback[domain.stage];
        domain.stage += 1;
        update(message);
      }
      if (domain && envAction === "remove-domain") {
        session.domains = session.domains.filter(item => item !== domain);
        update("Demo domain removed.");
      }
    });

    view.addEventListener("submit", event => {
      const form = event.target;
      if (!form.matches("[data-env-form]")) return;
      event.preventDefault();
      if (!editable) return;
      const data = new FormData(form);
      const error = form.querySelector(".form-error");
      if (form.dataset.envForm === "issuer") {
        const issuer = data.get("issuer").trim();
        const candidate = URL.parse(issuer);
        if (candidate?.protocol !== "https:" || candidate.username || candidate.password || candidate.search || candidate.hash) {
          error.textContent = "Enter an HTTPS issuer URL without credentials, query parameters, or a fragment.";
          return;
        }
        session.issuerDraft = issuer;
        update("Issuer proposal ready for review.");
        return;
      }
      const host = data.get("host").trim().toLowerCase().replace(/\.$/, "");
      const service = data.get("service");
      if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host) || !Object.hasOwn(services, service)) {
        error.textContent = "Enter a valid hostname and select a service.";
        return;
      }
      const existing = Object.values(deploymentSnapshots).some(run => Object.values(run.hosts).includes(host)) ||
        [...sessions.values()].some(item => item.domains.some(domain => domain.host === host));
      if (existing) {
        error.textContent = "This hostname is already listed. Choose another hostname.";
        return;
      }
      session.domains.push({ host, service, stage: 0 });
      update("Demo domain added. Review its DNS records to continue.");
    });
  }

  return { list, page, connect, clear: () => sessions.clear() };
}
