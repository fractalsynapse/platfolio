import { startingPerson, startingTeams, startingInvitations, deploymentSnapshots } from "./fixtures.mjs";

const app = document.querySelector("#app");
const state = {
  personId: startingPerson.id,
  people: [structuredClone(startingPerson)],
  teams: structuredClone(startingTeams),
  invitations: structuredClone(startingInvitations),
  menuOpen: false,
  signupOpen: false,
  notice: "",
};

const dashboard = "/dashboard";
const signIn = "/sign-in";
const teamPath = slug => `${dashboard}/teams/${slug}`;
const instancePath = (team, instance) => `${teamPath(team)}/instances/${instance}`;
const environmentPath = (team, instance, env) => `${instancePath(team, instance)}/environments/${env}`;
const initialPath = teamPath("fractalsynapse");
const person = () => state.people.find(item => item.id === state.personId);
const teams = () => state.teams.filter(team => person() && Object.hasOwn(team.memberships, state.personId));
const invites = () => state.invitations.filter(invite => invite.personId === state.personId);

function escape(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function nextDestination() {
  const next = new URLSearchParams(location.search).get("next") ?? "";
  const dashboardRoute = /^\/dashboard(?:\/[a-z0-9-]+)*$/;
  return dashboardRoute.test(next) ? next : initialPath;
}

function signInPath(next) {
  return `${signIn}?next=${encodeURIComponent(next)}`;
}

function go(url, { replace = false, focus = true } = {}) {
  state.menuOpen = false;
  state.signupOpen = false;
  history[replace ? "replaceState" : "pushState"](null, "", url);
  render();
  if (focus) {
    document.querySelector("h1")?.focus();
    window.scrollTo(0, 0);
  }
}

function link(path, label, classes = "") {
  return `<a href="${escape(path)}" data-route class="${classes}">${escape(label)}</a>`;
}

function button(label, action, classes = "button secondary") {
  return `<button class="${classes}" type="button" data-action="${action}">${escape(label)}</button>`;
}

function heading(title, description = "") {
  return `<header class="page-heading">
    <h1 tabindex="-1">${escape(title)}</h1>
    ${description ? `<p>${escape(description)}</p>` : ""}
  </header>`;
}

function panel(title, content, classes = "") {
  return `<section class="panel ${classes}"><h2>${escape(title)}</h2>${content}</section>`;
}

function avatar(name) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("");
  return `<span class="avatar" aria-hidden="true">${escape(initials.toUpperCase())}</span>`;
}

function header() {
  return `<header class="site-header">
    <div class="header-inner">
      <a class="wordmark" href="/" data-route><span class="brand-mark" aria-hidden="true">P</span>platfolio</a>
      <span class="preview-label">Prototype</span>
      <div class="header-account">${person()
        ? `<a class="profile-link" href="/dashboard/account" data-route>${avatar(person().name)}<span>${escape(person().name)}</span></a>`
        : link(signIn, "Sign in", "button secondary")}</div>
    </div>
  </header>`;
}

function landing() {
  return `<main id="main" class="public-shell">
    <section class="welcome panel">
      ${heading("Managed hosting for your platforms", "Connect a repository and operate your platform on infrastructure your team owns.")}
      ${person() ? link(dashboard, "Open workspace", "button primary") : link(signIn, "Sign in", "button primary")}
    </section>
    ${panel("How hosting works", `<ol class="hosting-steps">
      <li>Connect a repository and workspace</li><li>Review the install pull request</li><li>Verify and operate each environment</li>
    </ol>`)}
  </main>`;
}

function signInPage() {
  const next = nextDestination();
  return `<main id="main" class="public-shell auth-shell">
    ${heading(state.signupOpen ? "Create an account" : "Sign in to Platfolio")}
    <section class="panel auth-panel">
      ${state.signupOpen ? `<form data-form="signup" class="form">
        <label for="signup-name">Display name</label>
        <input id="signup-name" name="name" autocomplete="off" maxlength="60" required>
        <p class="form-error" aria-live="polite"></p>
        <div class="actions"><button class="button primary" type="submit">Create demo account</button>
        ${button("Back to sign in", "signup-cancel", "button secondary")}</div>
      </form>` : `<p>Use the demo account to try the sign-in flow.</p>
      <div class="actions">
        ${button("Continue as Adrian Webb", "sign-in", "button primary")}
        ${button("Create an account", "signup-start")}
      </div>`}
      ${next !== initialPath ? `<p class="muted">After sign-in, return to <span class="path">${escape(next)}</span>.</p>` : ""}
    </section>
  </main>`;
}

function navLink(path, title) {
  const current = location.pathname === path;
  return `<a class="nav-link" href="${escape(path)}" data-route${current ? ' aria-current="page"' : ""}>${escape(title)}</a>`;
}

function workspace(content, scope) {
  const { team, instance, environment } = scope;
  const breadcrumbs = [
    link(dashboard, "Workspace"),
    team && link(teamPath(team.slug), team.name),
    instance && link(instancePath(team.slug, instance.slug), instance.name),
    environment && `<span aria-current="page">${escape(deploymentSnapshots[environment].label)}</span>`,
  ].filter(Boolean).map(crumb => `<li>${crumb}</li>`).join("");

  return `<div class="layout">
    <div class="workspace">
      <div class="mobile-bar">
        <button class="button secondary" type="button" data-action="toggle-menu" aria-controls="workspace-nav" aria-expanded="${state.menuOpen}">Menu</button>
        <span>${escape(team?.name ?? "Your workspace")}</span>
      </div>
      <nav class="workspace-nav" id="workspace-nav" data-open="${state.menuOpen}" aria-label="Workspace">
        <section><h2>Workspace</h2>
          ${navLink(dashboard, "Your teams")}
          ${navLink("/dashboard/invitations", invites().length ? `Invitations (${invites().length})` : "Invitations")}
        </section>
        ${team ? `<section><h2>${escape(team.name)}</h2>
          ${navLink(teamPath(team.slug), "Instances")}
          ${instance ? navLink(instancePath(team.slug, instance.slug), instance.name) : ""}
        </section>` : ""}
        <section><h2>Personal</h2>
          ${navLink("/dashboard/account", "Account")}
          ${button("Sign out", "sign-out", "nav-link")}
        </section>
      </nav>
      <main class="workspace-main" id="main">
        <nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${breadcrumbs}</ol></nav>
        ${state.notice ? `<p class="notice" role="status">${escape(state.notice)}</p>` : ""}
        ${content}
      </main>
    </div>
  </div>`;
}

function teamCards() {
  const rows = teams().map(team => `<li>
    <a href="${teamPath(team.slug)}" data-route class="list-link">
      ${avatar(team.name)} <span class="item-text"><strong>${escape(team.name)}</strong>
      <span>${escape(team.memberships[state.personId])} · ${team.instances.length} ${team.instances.length === 1 ? "instance" : "instances"}</span></span>
      <span class="chevron" aria-hidden="true">›</span>
    </a>
  </li>`).join("");
  return `${heading("Your teams", "Choose a team to view its platform instances.")}
    <div class="actions">${link("/dashboard/create-team", "Create team", "button primary")}</div>
    ${panel("Teams", rows ? `<ul class="resource-list">${rows}</ul>` : "<p>You don’t belong to a team yet.</p>")}
    ${invites().length ? panel("Pending invitations", `<p>Review invitations addressed to this demo account.</p>
      ${link("/dashboard/invitations", "View invitations", "button secondary")}`) : ""}`;
}

function createTeam() {
  return `${heading("Create team", "Choose a name and a unique URL slug. You’ll become the team owner.")}
    ${panel("Team details", `<form data-form="team" class="form">
      <label for="team-name">Team name</label>
      <input id="team-name" name="name" maxlength="60" required>
      <label for="team-slug">Team slug</label>
      <input id="team-slug" name="slug" maxlength="60" aria-describedby="slug-help" required>
      <p class="input-help" id="slug-help">Lowercase letters, numbers, and hyphens.</p>
      <p class="form-error" aria-live="polite"></p>
      <div class="actions"><button class="button primary" type="submit">Create team</button>
      ${link(dashboard, "Cancel", "button secondary")}</div>
    </form>`)}`;
}

function invitationsPage() {
  const rows = invites().map(invite => `<li class="resource-row">
    ${avatar(invite.team)} <div class="item-text"><strong>${escape(invite.team)}</strong>
    <span>${escape(invite.role)} · Demo invitation</span></div>
    <button class="button secondary" type="button" data-accept="${escape(invite.id)}">Accept invitation</button>
  </li>`).join("");
  return `${heading("Invitations", "Review requests to join a team.")}
    ${panel("Pending invitations", rows ? `<ul class="resource-list">${rows}</ul>` : "<p>No pending invitations.</p>")}`;
}

function accountPage() {
  const { username, name, email, pendingEmail } = person();
  return `${heading("Account", "Manage your profile and password.")}
    <div class="account-settings">
      ${panel("Profile", `<form data-form="profile" class="form">
        <label for="profile-username">Username</label>
        <input id="profile-username" name="username" value="${escape(username)}" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required>
        <label for="profile-name">Display name</label>
        <input id="profile-name" name="name" value="${escape(name)}" autocomplete="name" maxlength="60" required>
        <label for="profile-email">Email</label>
        <input id="profile-email" name="email" type="email" value="${escape(pendingEmail ?? email)}" autocomplete="email" maxlength="120" aria-describedby="profile-email-help" required>
        <p id="profile-email-help" class="input-help">Verify a new address before it replaces your current email.</p>
        <p class="form-error" role="status"></p>
        <div class="actions"><button class="button primary" type="submit">Save profile</button></div>
      </form>
      ${pendingEmail ? `<section class="email-verification" aria-label="Email verification">
        <p><strong>Verification pending</strong></p>
        <p>Verify <strong>${escape(pendingEmail)}</strong> to replace <strong>${escape(email)}</strong>.</p>
        <div class="actions">
          ${button("Simulate email verification", "verify-email")}
          ${button("Cancel change", "cancel-email")}
        </div>
      </section>` : ""}`)}
      ${panel("Password", `<p id="password-status" role="status"></p>
      <details class="password-editor">
        <summary>Change password</summary>
        <form data-form="password" class="form">
          <p class="input-help">Use test values in this mockup.</p>
          <label for="current-password">Current password</label>
          <input id="current-password" name="current" type="password" autocomplete="current-password" required>
          <label for="new-password">New password</label>
          <input id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
          <label for="confirm-password">Confirm new password</label>
          <input id="confirm-password" name="confirmation" type="password" autocomplete="new-password" minlength="8" required>
          <p class="form-error" role="status"></p>
          <div class="actions"><button class="button primary" type="submit">Save password</button>
          ${button("Cancel", "cancel-password")}</div>
        </form>
      </details>`)}
    </div>`;
}

const snapshotDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  timeZone: "America/New_York",
});

function snapshotLabel(run) {
  return run.release ? `Release ${run.release}` : "Untagged candidate";
}

function environmentCards(team, instance) {
  return `<ul class="resource-list">${Object.entries(deploymentSnapshots).map(([env, run]) =>
    `<li><a href="${environmentPath(team.slug, instance.slug, env)}" data-route class="list-link">
      <span class="item-text"><strong>${run.label}</strong><span>${snapshotLabel(run)} · ${run.commit}</span></span>
      <span class="chevron" aria-hidden="true">›</span>
    </a></li>`).join("")}</ul>`;
}

function teamPage(team) {
  const instance = team.instances[0];
  return `${heading(team.name, "Team workspace")}
    <div class="actions">
      ${link(dashboard, "Switch team", "button secondary")}
      ${link("/dashboard/create-team", "Create team", "button secondary")}
    </div>
    <div class="page-columns">
      ${panel("Instances", instance ? `<ul class="resource-list">${team.instances.map(item =>
        `<li><a href="${instancePath(team.slug, item.slug)}" data-route class="list-link">
          <span class="instance-symbol" aria-hidden="true">P</span>
          <span class="item-text"><strong>${escape(item.name)}</strong><span>${escape(item.repository)}</span></span>
          <span class="chevron" aria-hidden="true">›</span>
        </a></li>`).join("")}</ul>` : "<p>This team has no instances yet.</p>")}
      ${instance ? panel("Environments", environmentCards(team, instance), "context-panel")
        : panel("Team access", `<p>${escape(person().name)} · ${escape(team.memberships[state.personId])}</p>`, "context-panel")}
    </div>`;
}

function instancePage(team, instance) {
  return `${heading(instance.name, "Platform instance")}
    <div class="page-columns">
      ${panel("Environments", environmentCards(team, instance))}
      ${panel("Instance source", `<dl class="facts"><div><dt>Repository</dt><dd>${escape(instance.repository)}</dd></div>
      <div><dt>Team</dt><dd>${escape(team.name)}</dd></div></dl>`, "context-panel")}
    </div>`;
}

function environmentPage(team, instance, name) {
  const run = deploymentSnapshots[name];
  return `${heading(run.label, `${team.name} / ${instance.name}`)}
    <div class="actions">${Object.entries(deploymentSnapshots).map(([env, snapshot]) =>
      `<a href="${environmentPath(team.slug, instance.slug, env)}" data-route class="button secondary"${env === name ? ' aria-current="page"' : ""}>${snapshot.label}</a>`).join("")}</div>
    <div class="page-columns">
      ${panel("Deployment snapshot", `<span class="snapshot-badge">Railway smoke passed</span>
        <dl class="facts"><div><dt>Build</dt><dd>${snapshotLabel(run)}</dd></div>
        <div><dt>Commit</dt><dd><code>${run.commit}</code></dd></div>
        <div><dt>Identity protocol</dt><dd>${run.protocolChecks}/${run.protocolChecks} checks passed</dd></div></dl>
        <p class="muted">Captured <time datetime="${run.observedAt}">${snapshotDate.format(new Date(run.observedAt))}</time> · Historical fixture</p>`)}
      ${panel("Smoke coverage", "<p>Site and API status, build identity, database readiness, and site routes.</p>", "context-panel")}
    </div>`;
}

function workspacePage(path) {
  const pages = {
    [dashboard]: teamCards,
    "/dashboard/create-team": createTeam,
    "/dashboard/invitations": invitationsPage,
    "/dashboard/account": accountPage,
  };
  if (Object.hasOwn(pages, path)) return workspace(pages[path](), {});

  const match = path.match(/^\/dashboard\/teams\/([a-z0-9-]+)(?:\/instances\/([a-z0-9-]+)(?:\/environments\/(production|staging))?)?$/);
  const [, teamSlug, instanceSlug, environment] = match ?? [];
  const team = teams().find(item => item.slug === teamSlug);
  const instance = team?.instances.find(item => item.slug === instanceSlug);
  if (!team || (instanceSlug && !instance)) {
    return workspace(`${heading("Page unavailable", "This demo account can open the teams and instances listed in its workspace.")}
      ${link(dashboard, "Back to teams", "button secondary")}`, {});
  }
  if (environment) return workspace(environmentPage(team, instance, environment), { team, instance, environment });
  if (instance) return workspace(instancePage(team, instance), { team, instance });
  return workspace(teamPage(team), { team });
}

function render() {
  const path = location.pathname.replace(/\/$/, "") || "/";
  if (path === "/callback") {
    go(person() ? nextDestination() : signInPath(nextDestination()), { replace: true });
    return;
  }
  if (path.startsWith(dashboard) && !person()) {
    go(signInPath(path), { replace: true });
    return;
  }
  const page = path === signIn ? signInPage() : path === "/" ? landing() : workspacePage(path);
  document.title = "Platfolio workspace mockup";
  app.innerHTML = header() + page;
}

function completeSignIn(id, destination) {
  state.personId = id;
  go(`/callback?next=${encodeURIComponent(destination)}`);
}

function finishPasswordEdit(form, message = "") {
  form.reset();
  form.querySelector(".form-error").textContent = "";
  document.querySelector("#password-status").textContent = message;
  const details = form.closest("details");
  details.open = false;
  details.querySelector("summary").focus();
}

function saveProfile(data, name, error) {
  const username = String(data.get("username")).trim();
  const email = String(data.get("email")).trim();
  if (!username || /\s/.test(username)) {
    error.textContent = "Enter a username without spaces.";
    return;
  }
  const current = person();
  if (state.people.some(item => item.id !== current.id && item.username.toLowerCase() === username.toLowerCase())) {
    error.textContent = "That username is already in use.";
    return;
  }
  current.name = name;
  current.username = username;
  current.pendingEmail = email === current.email ? undefined : email;
  state.notice = current.pendingEmail ? "Profile saved. Verify the new email to finish the change." : "Profile saved for this session.";
  render();
  document.querySelector("#profile-username").focus();
}

function acceptInvitation(id) {
  const invite = invites().find(item => item.id === id);
  if (!invite) return;
  let team = state.teams.find(item => item.slug === invite.slug);
  if (!team) {
    team = { slug: invite.slug, name: invite.team, memberships: {}, instances: [] };
    state.teams.push(team);
  }
  team.memberships[state.personId] = invite.role;
  state.invitations = state.invitations.filter(item => item.id !== id);
  state.notice = `You joined ${team.name}.`;
  go(teamPath(team.slug));
}

document.addEventListener("click", event => {
  const target = event.target.closest("a[data-route],button[data-action],button[data-accept]");
  if (!target) return;
  if (target.matches("a")) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.notice = "";
    go(target.getAttribute("href"));
    return;
  }
  if (target.dataset.accept) {
    acceptInvitation(target.dataset.accept);
    return;
  }

  const action = target.dataset.action;
  if (action === "toggle-menu") {
    state.menuOpen = !state.menuOpen;
    document.querySelector("#workspace-nav").dataset.open = String(state.menuOpen);
    target.setAttribute("aria-expanded", state.menuOpen);
  } else if (action === "sign-out") {
    state.personId = null;
    state.notice = "";
    go(signInPath(location.pathname));
  } else if (action === "sign-in") {
    completeSignIn(startingPerson.id, nextDestination());
  } else if (action === "signup-start" || action === "signup-cancel") {
    state.signupOpen = action === "signup-start";
    render();
    document.querySelector(state.signupOpen ? "#signup-name" : '[data-action="sign-in"]')?.focus();
  } else if (action === "verify-email" || action === "cancel-email") {
    const current = person();
    if (action === "verify-email" && current.pendingEmail) current.email = current.pendingEmail;
    current.pendingEmail = undefined;
    state.notice = action === "verify-email" ? "New email verified for this demo session." : "Email change canceled.";
    render();
    document.querySelector("#profile-email").focus();
  } else if (action === "cancel-password") {
    finishPasswordEdit(target.form);
  }
});

function slugify(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

document.addEventListener("input", event => {
  const input = event.target;
  const slug = input.form?.elements.namedItem("slug");
  if (input.id === "team-slug") input.dataset.edited = "true";
  if (input.id === "team-name" && slug && !slug.dataset.edited) slug.value = slugify(input.value);
});

document.addEventListener("toggle", event => {
  const details = event.target;
  if (!details.matches(".password-editor") || details.open) return;
  const form = details.querySelector("form");
  form.reset();
  form.querySelector(".form-error").textContent = "";
}, true);

document.addEventListener("submit", event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  const error = form.querySelector(".form-error");
  if (form.dataset.form === "password") {
    if (data.get("password") !== data.get("confirmation")) {
      error.textContent = "The new passwords don’t match.";
      return;
    }
    if (data.get("password") === data.get("current")) {
      error.textContent = "Choose a new password that differs from the current one.";
      return;
    }
    finishPasswordEdit(form, "Password change simulated. Test values cleared.");
    return;
  }
  const name = String(data.get("name")).trim();
  if (!name) {
    error.textContent = "Enter a name.";
    return;
  }
  if (form.dataset.form === "profile") {
    saveProfile(data, name, error);
    return;
  }
  if (form.dataset.form === "signup") {
    const id = `demo-${state.people.length}`;
    state.people.push({ id, name, username: id, email: `${id}@example.test` });
    completeSignIn(id, dashboard);
    return;
  }

  const slug = String(data.get("slug")).trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60) {
    error.textContent = "Use lowercase letters, numbers, and single hyphens.";
    return;
  }
  if (state.teams.some(team => team.slug === slug) || state.invitations.some(invite => invite.slug === slug)) {
    error.textContent = "That team slug is already in use.";
    return;
  }
  state.teams.push({ slug, name, memberships: { [state.personId]: "Owner" }, instances: [] });
  state.notice = `Created ${name}. You’re the owner.`;
  go(teamPath(slug));
});

window.addEventListener("popstate", () => {
  state.notice = "";
  state.signupOpen = false;
  state.menuOpen = false;
  render();
  document.querySelector("h1")?.focus();
});

render();
