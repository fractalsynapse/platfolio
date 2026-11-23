import { startingPerson, startingTeams, startingInvitations, deploymentSnapshots } from "./fixtures.mjs";

const app = document.querySelector("#app");
const state = {
  personId: startingPerson.id,
  people: [structuredClone(startingPerson)],
  teams: structuredClone(startingTeams),
  invitations: structuredClone(startingInvitations),
  menuOpen: false,
  verification: null,
  resetRequest: null,
  removingEmail: null,
  notice: "",
};

const dashboard = "/dashboard";
const signIn = "/sign-in";
const accountPath = "/dashboard/account";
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

function header(authentication = false) {
  return `<header class="site-header">
    <div class="header-inner">
      <a class="wordmark" href="/" data-route><span class="brand-mark" aria-hidden="true">P</span>platfolio</a>
      <span class="preview-label">Prototype</span>
      ${authentication ? "" : `<div class="header-account">${person()
        ? `<a class="profile-link" href="/dashboard/account" data-route>${avatar(person().name)}<span>${escape(person().name)}</span></a>`
        : link(signIn, "Sign in", "button secondary")}</div>`}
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

function authPage(title, description, content) {
  return `<main id="main" class="public-shell auth-shell">
    ${heading(title, description)}
    ${state.notice ? `<p class="notice" role="status">${escape(state.notice)}</p>` : ""}
    <section class="panel auth-panel">${content}</section>
  </main>`;
}

function authLink(path) {
  return `${path}?next=${encodeURIComponent(nextDestination())}`;
}

function authError() {
  return '<p class="form-error" role="status"></p>';
}

function passwordFields(prefix) {
  return `<label for="${prefix}-password">New password</label>
    <input id="${prefix}-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
    <label for="${prefix}-confirmation">Confirm new password</label>
    <input id="${prefix}-confirmation" name="confirmation" type="password" autocomplete="new-password" minlength="8" required>`;
}

function signInPage() {
  return authPage("Sign in to Platfolio", "Use demo values to review the authentication flow.", `
    <form data-form="sign-in" class="form">
      <label for="sign-in-user">Username or email</label>
      <input id="sign-in-user" name="identifier" autocomplete="username" autocapitalize="none" required>
      <label for="sign-in-password">Password</label>
      <input id="sign-in-password" name="password" type="password" autocomplete="current-password" required>
      ${authError()}
      <div class="actions"><button class="button primary" type="submit">Sign in</button>
      ${link(authLink("/forgot-password"), "Forgot password?", "button secondary")}</div>
    </form>
    <div class="auth-links">
      ${button("Continue as Adrian Webb", "sign-in")}
      ${link(authLink("/sign-up"), "Create an account", "button secondary")}
    </div>`);
}

function signUpPage() {
  return authPage("Create an account", "Use a test email and password for this walkthrough.", `
    <form data-form="signup" class="form">
      <label for="signup-username">Username</label>
      <input id="signup-username" name="username" autocomplete="username" maxlength="60" required>
      <label for="signup-name">Display name</label>
      <input id="signup-name" name="name" autocomplete="name" maxlength="60" required>
      <label for="signup-email">Email</label>
      <input id="signup-email" name="email" type="email" autocomplete="email" maxlength="120" required>
      ${passwordFields("signup")}
      ${authError()}
      <div class="actions"><button class="button primary" type="submit">Create demo account</button>
      ${link(authLink(signIn), "Back to sign in", "button secondary")}</div>
    </form>`);
}

function forgotPasswordPage() {
  return authPage("Reset your password", "Enter your sign-in email.", `
    ${state.resetRequest ? `<p>If the address matches an account, a reset link will be sent. The inbox step is simulated here.</p>
      <div class="actions">${state.resetRequest.personId ? link(authLink("/reset-password"), "Open demo reset link", "button primary") : ""}
      ${button("Try another address", "retry-reset")}
      ${link(authLink(signIn), "Back to sign in", "button secondary")}</div>` : `
      <form data-form="request-reset" class="form">
        <label for="reset-email">Email</label>
        <input id="reset-email" name="email" type="email" autocomplete="email" required>
        <div class="actions"><button class="button primary" type="submit">Request reset link</button>
        ${link(authLink(signIn), "Back to sign in", "button secondary")}</div>
      </form>`}`);
}

function resetPasswordPage() {
  if (!state.resetRequest?.personId) {
    return authPage("Reset link unavailable", "", link(authLink("/forgot-password"), "Request a new link", "button primary"));
  }
  return authPage("Choose a new password", "Use test values for this preview.", `
    <form data-form="reset-password" class="form">
      ${passwordFields("reset")}
      ${authError()}
      <div class="actions"><button class="button primary" type="submit">Save new password</button>
      ${link(authLink(signIn), "Cancel", "button secondary")}</div>
    </form>`);
}

function verifyEmailPage() {
  const request = state.verification;
  if (!request || (request.source === "account" && request.personId !== state.personId)) {
    return authPage("Verification link unavailable", "", link(person() ? accountPath : signIn, person() ? "Back to Account" : "Back to sign in", "button primary"));
  }
  return authPage("Verify your email", "", `<p>Confirm <strong>${escape(request.address)}</strong>. This button simulates opening the verification link.</p>
    <div class="actions">${button("Verify email", "complete-verification", "button primary")}
    ${link(request.source === "account" ? accountPath : authLink(signIn), request.source === "account" ? "Back to Account" : "Back to sign in", "button secondary")}</div>`);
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

function emailAction(label, action, address) {
  return `<button class="button secondary" type="button" data-action="${action}" data-address="${escape(address)}" aria-label="${escape(`${label} ${address}`)}">${label}</button>`;
}

function emailsPanel() {
  const current = person();
  const rows = current.emails.map(({ address, verified }) => {
    const isSignIn = current.signInEmail === address;
    const isDefault = current.defaultEmail === address;
    const labels = [verified ? "Verified" : "Unverified", isSignIn && "Sign-in email", isDefault && "Default notifications"].filter(Boolean);
    const removable = !isSignIn && !isDefault;
    return `<li class="email-entry">
      <strong>${escape(address)}</strong>
      <span class="muted">${labels.join(" · ")}</span>
      <div class="actions">
        ${verified ? "" : emailAction("Verify", "verify-address", address)}
        ${verified && !isSignIn ? emailAction("Use for sign-in", "set-sign-in", address) : ""}
        ${verified && !isDefault ? emailAction("Set as default", "set-default", address) : ""}
        ${removable ? emailAction("Remove", "review-remove", address) : ""}
      </div>
      ${state.removingEmail === address && removable ? `<div class="email-review">
        <p>Remove this address? Any teams using it will use your default instead.</p>
        <div class="actions">${emailAction("Confirm removal", "remove-address", address)}
        ${button("Cancel removal", "cancel-remove")}</div>
      </div>` : ""}
    </li>`;
  }).join("");
  return panel("Email addresses", `<p>The sign-in email is used for account recovery. The default receives notifications without a team override.</p>
    <ul class="resource-list">${rows}</ul>
    <form data-form="add-email" class="form">
      <label for="add-address">Add email address</label>
      <input id="add-address" name="email" type="email" autocomplete="off" maxlength="120" required>
      ${authError()}
      <div class="actions"><button class="button primary" type="submit">Add email</button></div>
    </form>`);
}

function notificationPanel() {
  const current = person();
  const verified = current.emails.filter(item => item.verified);
  const rows = teams().map(team => {
    const routing = current.teamEmails[team.slug] ?? "";
    return `<label for="notify-${team.slug}">${escape(team.name)}</label>
      <select name="${team.slug}" id="notify-${team.slug}">
        <option value="">Use default</option>
        ${verified.map(({ address }) => `<option value="${escape(address)}"${routing === address ? " selected" : ""}>${escape(address)}</option>`).join("")}
      </select>`;
  }).join("");
  return panel("Notification routing", `<p>Default: <strong>${escape(current.defaultEmail)}</strong>. Choose a verified address for each team that needs a different destination.</p>
    ${rows ? `<form class="form" data-form="notifications">${rows}
    <div class="actions"><button class="button primary" type="submit">Save notification routing</button></div>
    </form>` : "<p>Team routing appears when you join a team.</p>"}`);
}

function accountPage() {
  const { username, name } = person();
  return `${heading("Account", "Manage your profile, email addresses, and password.")}
    <div class="account-settings">
      ${panel("Profile", `<form data-form="profile" class="form">
        <label for="profile-username">Username</label>
        <input id="profile-username" name="username" value="${escape(username)}" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required>
        <label for="profile-name">Display name</label>
        <input id="profile-name" name="name" value="${escape(name)}" autocomplete="name" maxlength="60" required>
        ${authError()}
        <div class="actions"><button class="button primary" type="submit">Save profile</button></div>
      </form>`)}
      ${emailsPanel()}
      ${notificationPanel()}
      ${panel("Password", `<p id="password-status" role="status"></p>
      <details class="password-editor">
        <summary>Change password</summary>
        <form data-form="password" class="form">
          <p class="input-help">Use test values in this mockup.</p>
          <label for="current-password">Current password</label>
          <input id="current-password" name="current" type="password" autocomplete="current-password" required>
          ${passwordFields("account")}
          ${authError()}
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
  const publicPages = {
    "/": landing,
    [signIn]: signInPage,
    "/sign-up": signUpPage,
    "/forgot-password": forgotPasswordPage,
    "/reset-password": resetPasswordPage,
    "/verify-email": verifyEmailPage,
  };
  const page = Object.hasOwn(publicPages, path) ? publicPages[path]() : workspacePage(path);
  document.title = "Platfolio workspace mockup";
  app.innerHTML = header(path !== "/" && Object.hasOwn(publicPages, path)) + page;
}

function completeSignIn(id, destination, message = "") {
  state.personId = id;
  state.notice = message;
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
  state.notice = "Profile saved for this session.";
  render();
  document.querySelector("#profile-username").focus();
}

function accountNotice(message) {
  state.notice = message;
  render();
}

function completeVerification() {
  const request = state.verification;
  if (!request || (request.source === "account" && request.personId !== state.personId)) return;
  const owner = state.people.find(item => item.id === request.personId);
  const entry = owner?.emails.find(item => item.address === request.address);
  if (!entry) return;
  entry.verified = true;
  state.verification = null;

  if (request.source === "signup") {
    completeSignIn(owner.id, dashboard, "Email verified. Your account is ready.");
  } else {
    state.notice = "Email verified for this demo session.";
    go(accountPath);
  }
}

function manageAddress(action, address) {
  const current = person();
  const entry = current?.emails.find(item => item.address === address);
  if (!entry) return;
  if (action === "verify-address" && !entry.verified) {
    state.verification = { personId: current.id, address, source: "account" };
    state.notice = "";
    go("/verify-email");
  } else if (entry.verified && action === "set-default") {
    current.defaultEmail = address;
    accountNotice("Default notification email updated.");
  } else if (entry.verified && action === "set-sign-in") {
    current.signInEmail = address;
    accountNotice("Sign-in email updated.");
  } else if (address !== current.signInEmail && address !== current.defaultEmail) {
    if (action === "review-remove") {
      state.removingEmail = address;
      render();
      document.querySelector('[data-action="remove-address"]')?.focus();
    } else if (action === "remove-address" && state.removingEmail === address) {
      state.removingEmail = null;
      current.emails = current.emails.filter(item => item.address !== address);
      for (const [slug, saved] of Object.entries(current.teamEmails)) {
        if (saved === address) delete current.teamEmails[slug];
      }
      accountNotice("Email address removed.");
      document.querySelector("#add-address")?.focus();
    }
  }
}

function accountWithEmail(address) {
  return state.people.find(item => item.emails.some(entry => entry.address === address));
}

function readEmail(data) {
  return String(data.get("email")).trim().toLowerCase();
}

function confirmPassword(data, error) {
  if (data.get("password") !== data.get("confirmation")) {
    error.textContent = "The new passwords don’t match.";
    return false;
  }
  return true;
}

function submitAccountWorkflow(kind, data, error) {
  if (kind === "sign-in") {
    const identifier = String(data.get("identifier")).trim().toLowerCase();
    const owner = state.people.find(item =>
      (item.username.toLowerCase() === identifier || item.signInEmail === identifier) &&
      item.emails.some(entry => entry.address === item.signInEmail && entry.verified));
    if (!owner) error.textContent = "Use the username or sign-in email for a verified demo account.";
    else completeSignIn(owner.id, nextDestination());
  } else if (kind === "signup") {
    const username = String(data.get("username")).trim();
    const name = String(data.get("name")).trim();
    const address = readEmail(data);
    if (!name || !username || /\s/.test(username)) {
      error.textContent = "Enter a display name and a username without spaces.";
    } else if (state.people.some(item => item.username.toLowerCase() === username.toLowerCase()) || accountWithEmail(address)) {
      error.textContent = "That username or email is already in use.";
    } else if (confirmPassword(data, error)) {
      const id = `demo-${state.people.length}`;
      state.people.push({ id, name, username, emails: [{ address, verified: false }], signInEmail: address, defaultEmail: address, teamEmails: {} });
      state.personId = null;
      state.verification = { personId: id, address, source: "signup" };
      state.notice = "";
      go("/verify-email");
    }
  } else if (kind === "request-reset") {
    const address = readEmail(data);
    const owner = state.people.find(item => item.signInEmail === address &&
      item.emails.some(entry => entry.address === address && entry.verified));
    state.resetRequest = { personId: owner?.id };
    render();
  } else if (kind === "reset-password") {
    if (state.resetRequest?.personId && confirmPassword(data, error)) {
      state.resetRequest = null;
      state.notice = "Password reset simulated. You can sign in again.";
      go(authLink(signIn));
    }
  } else if (kind === "add-email") {
    const address = readEmail(data);
    if (accountWithEmail(address)) error.textContent = "That email is already in use.";
    else {
      person().emails.push({ address, verified: false });
      accountNotice("Email added. Verify it to use it for sign-in or notifications.");
      document.querySelector("#add-address")?.focus();
    }
  } else if (kind === "notifications") {
    const current = person();
    const verified = new Set(current.emails.filter(item => item.verified).map(item => item.address));
    current.teamEmails = Object.fromEntries(teams().flatMap(team => {
      const address = data.get(team.slug);
      return verified.has(address) ? [[team.slug, address]] : [];
    }));
    accountNotice("Notification routing saved.");
  } else {
    return false;
  }
  return true;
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
    state.verification = null;
    state.resetRequest = null;
    state.removingEmail = null;
    state.notice = "";
    go(signInPath(location.pathname));
  } else if (action === "sign-in") {
    completeSignIn(startingPerson.id, nextDestination());
  } else if (action === "retry-reset") {
    state.resetRequest = null;
    render();
    document.querySelector("#reset-email")?.focus();
  } else if (action === "complete-verification") {
    completeVerification();
  } else if (target.dataset.address) {
    manageAddress(action, target.dataset.address);
  } else if (action === "cancel-remove") {
    state.removingEmail = null;
    render();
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
  if (submitAccountWorkflow(form.dataset.form, data, error)) return;
  if (form.dataset.form === "password") {
    if (!confirmPassword(data, error)) return;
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
  state.menuOpen = false;
  render();
  document.querySelector("h1")?.focus();
});

render();
