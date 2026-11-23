const sourcePlatforms = team => team.instances.filter(instance => instance.templateSource);
const text = (data, field) => String(data.get(field) ?? "").trim();

function priceInCents(data, field) {
  const cents = Math.round(Number(data.get(field)) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

function readOffer(data) {
  const managementMode = data.get("management-mode");
  return {
    templateCents: data.get("template-price-mode") === "paid" ? priceInCents(data, "template-price") : 0,
    included: text(data, "included"),
    management: managementMode === "self" ? null : {
      cents: managementMode === "monthly" ? priceInCents(data, "management-price") : 0,
      included: text(data, "management-included"),
    },
  };
}

export function createTemplatePublisher({ heading, panel, escape, authError, offerDetails, publishedTemplates, isOwner, save }) {
  function options(choices, selected) {
    return choices.map(([value, title]) =>
      `<option value="${escape(value)}"${value === selected ? " selected" : ""}>${escape(title)}</option>`).join("");
  }

  function priceInput(id, label, cents) {
    const amount = cents ? (cents / 100).toFixed(2) : "";
    return `<label for="${id}">${label}</label>
      <input id="${id}" name="${id}" type="number" min="0.01" step="0.01" inputmode="decimal" value="${amount}" required>`;
  }

  function publish(team) {
    const title = heading(team, "Publish template");
    if (!isOwner(team)) return `${title}${panel("Team owners can publish templates", "<p>Ask a team owner to review and publish a listing.</p>")}`;
    const sources = sourcePlatforms(team);
    if (!sources.length) return `${title}${panel("No platforms available", "<p>Choose a platform to publish once the team has a source revision to use.</p>")}`;

    const existing = publishedTemplates.find(template => template.publisherTeam === team.slug);
    const platform = sources.find(source => source.slug === existing?.platformSlug) ?? sources[0];
    const offer = existing?.offer;
    const management = offer?.management;
    return `${title}
      <div class="page-columns publish-columns">
        ${panel("Listing details", `<form class="form publish-form" id="publish-listing" data-template-publish>
          <label for="publish-platform">Source platform</label>
          <select id="publish-platform" name="platform">${options(sources.map(item => [item.slug, item.name]), platform.slug)}</select>
          <p class="input-help" data-publish-source></p>
          <label for="publish-title">Listing name</label>
          <input id="publish-title" name="title" value="${escape(existing?.title ?? `${platform.name} template`)}" maxlength="80" required>
          <label for="publish-summary">Short description</label>
          <textarea id="publish-summary" name="summary" rows="3" maxlength="240" required>${escape(existing?.summary ?? platform.templateSource.summary)}</textarea>
          <label for="template-price-mode">Template price</label>
          <select id="template-price-mode" name="template-price-mode">
            ${options([["free", "Free"], ["paid", "Paid once"]], offer?.templateCents ? "paid" : "free")}
          </select>
          <fieldset class="publish-options" data-template-price hidden disabled>
            ${priceInput("template-price", "One-time price (USD)", offer?.templateCents)}
          </fieldset>
          <label for="publish-included">Included with the template</label>
          <textarea id="publish-included" name="included" rows="3" maxlength="480" required>${escape(offer?.included ?? "Source repository, Compose manifest, and environment registry.")}</textarea>
          <label for="management-mode">Publisher management</label>
          <select id="management-mode" name="management-mode">
            ${options([["self", "Self-managed"], ["included", "Optional at no extra charge"], ["monthly", "Optional paid monthly"]], management ? (management.cents ? "monthly" : "included") : "self")}
          </select>
          <fieldset class="publish-options" data-management-price hidden disabled>
            ${priceInput("management-price", "Monthly management price (USD)", management?.cents)}
          </fieldset>
          <fieldset class="publish-options" data-management-includes hidden disabled>
            <label for="management-included">Included with management</label>
            <textarea id="management-included" name="management-included" rows="3" maxlength="480" placeholder="For example, monitored releases and scheduled upgrades." required>${escape(management?.included ?? "")}</textarea>
          </fieldset>
          ${authError()}
        </form>`)}
        <div>
          ${panel("Listing preview", '<div class="publish-preview" data-publish-preview></div>', "context-panel")}
          <p class="input-help">Publishing adds the listing to this mockup session.</p>
          <div class="actions"><button class="button primary" type="submit" form="publish-listing">Publish demo listing</button></div>
        </div>
      </div>`;
  }

  function connect(root, team) {
    const form = root.querySelector("[data-template-publish]");
    if (!form || !team || !isOwner(team)) return;
    const source = root.querySelector("[data-publish-source]");
    const preview = root.querySelector("[data-publish-preview]");
    const templatePrice = form.querySelector("[data-template-price]");
    const managementPrice = form.querySelector("[data-management-price]");
    const managementIncludes = form.querySelector("[data-management-includes]");
    const platformFor = data => sourcePlatforms(team).find(item => item.slug === data.get("platform"));

    function update() {
      templatePrice.hidden = templatePrice.disabled = form.elements["template-price-mode"].value !== "paid";
      const managementMode = form.elements["management-mode"].value;
      managementPrice.hidden = managementPrice.disabled = managementMode !== "monthly";
      managementIncludes.hidden = managementIncludes.disabled = managementMode === "self";

      const data = new FormData(form);
      const platform = platformFor(data);
      if (!platform) return;
      source.textContent = `${platform.repository} · ${platform.templateSource.commit.slice(0, 7)}`;
      preview.innerHTML = `<h3 class="publish-preview-title">${escape(text(data, "title") || platform.name)}</h3>
        <p class="template-publisher">Published by <strong>${escape(team.name)}</strong></p>
        <p>${escape(text(data, "summary"))}</p>
        ${offerDetails(readOffer(data))}`;
    }

    form.addEventListener("input", update);
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!isOwner(team)) return;
      const data = new FormData(form);
      const platform = platformFor(data);
      if (!platform) return;
      const title = text(data, "title");
      const summary = text(data, "summary");
      const offer = readOffer(data);
      const error = form.querySelector(".form-error");
      if (!title || !summary || !offer.included || (offer.management && !offer.management.included)) {
        error.textContent = "Fill in the listing name, description, and included items.";
        return;
      }
      if (offer.templateCents === null || offer.management?.cents === null) {
        error.textContent = "Enter a valid USD amount for each paid offer.";
        return;
      }
      save(team, platform, { title, summary, offer });
    });
    update();
  }

  return { publish, connect };
}
