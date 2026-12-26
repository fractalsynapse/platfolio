(() => {
  const { screens, routes, routeLabels, journeys, screenGroups, bookmarks, aliases = {}, actions = {}, editors = {} } = globalThis.reviewedMockupIndex;
  const product = document.querySelector("#product");
  const screen = document.querySelector("#screen");
  const screenFilter = document.querySelector("#screen-filter");
  const workflow = document.querySelector("#journey");
  const viewport = document.querySelector("#viewport");
  const theme = document.querySelector("#theme");
  const details = document.querySelector("#reference-details");
  const state = document.querySelector("#reference-state");
  const reviewControls = document.querySelector("#review-controls");
  const reviewToggle = document.querySelector("#review-toggle");
  const reviewSteps = document.querySelector("#review-steps");
  const screenSteps = [
    [document.querySelector("#previous-screen"), -1],
    [document.querySelector("#next-screen"), 1],
  ];
  const root = new URL(".", location.href);
  const query = new URLSearchParams(location.search);
  const captureMode = query.has("capture");
  const captureRegion = captureMode ? query.get("region") : null;
  const preferenceKey = control => "platfolio.mockup-viewer." + control.id;
  const pending = new Map();
  const drafts = new Map();
  const entries = Object.entries(screens);
  const assets = new Map(entries.flatMap(([id, entry]) =>
    Object.entries(entry[3]).flatMap(([variant, [path]]) => path ? [[path, { id, variant }]] : [])));
  const landings = {
    "public-home": ["light.webp", "11-understand-the-product-and-choose-a-path"],
    "workspace-home": ["dashboard/light.webp", "14-create-join-and-switch-teams"],
  };
  const memberships = new Map();
  for (const [anchor, [, ids]] of Object.entries(journeys)) {
    for (const id of ids) {
      if (!memberships.has(id)) memberships.set(id, []);
      memberships.get(id).push(anchor);
    }
  }
  const workflowLink = anchor => "reviewed-workflow/" + anchor;
  let active = "";
  let activeWorkflow = "";
  let selectedWorkflow = "";
  let filterWorkflow;
  let generation = 0;
  let scrollBeforeExpand;

  function load(kind, route) {
    const key = kind + "/" + route;
    if (!pending.has(key)) {
      pending.set(key, new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = new URL("regions/" + key + "/reviewed.js", root);
        script.onload = () => resolve(globalThis.reviewedMockupRegions[key]);
        script.onerror = () => {
          pending.delete(key);
          script.remove();
          reject(new Error("Could not load the region recipe " + key));
        };
        document.head.append(script);
      }));
    }
    return pending.get(key);
  }

  function draw(canvas, regions, actionLayer) {
    const region = regions.some(([kind]) => kind === captureRegion) ? captureRegion : "";
    const context = canvas.getContext("2d");
    for (const [kind, layers] of regions) {
      if (region && kind !== region) continue;
      for (const { x, y, source } of layers) {
        context.drawImage(source, x, y);
      }
    }
    canvas.dataset.region = region;
    if (actionLayer) actionLayer.hidden = Boolean(region && region !== "page");
  }

  function position(node, canvas, [x, y, width, height]) {
    Object.assign(node.style, {
      left: x / canvas.width * 100 + "%", top: y / canvas.height * 100 + "%",
      width: width / canvas.width * 100 + "%", height: height / canvas.height * 100 + "%",
    });
  }

  function addEditor(layer, canvas, configuration, state) {
    if (!configuration) return { fields: [] };
    if (!drafts.has(configuration.draft)) drafts.set(configuration.draft, new Map());
    const values = drafts.get(configuration.draft);
    const fields = configuration.fields.map(field => {
      const control = document.createElement(field.options ? "select" : "input");
      control.className = "mockup-edit-field";
      control.setAttribute("aria-label", field.label);
      control.name = field.key;
      control.required = field.required;
      if (field.options) {
        for (const { value, label, disabled } of field.options) {
          const option = new Option(label, value);
          option.disabled = disabled;
          control.add(option);
        }
      } else {
        control.type = field.type;
        control.autocomplete = "off";
        control.placeholder = field.placeholder ?? "";
        if (field.maxLength > 0) control.maxLength = field.maxLength;
        if (field.pattern) control.pattern = field.pattern;
      }
      const saved = values.get(field.key)?.value;
      const available = !field.options || field.options.some(option => option.value === saved && !option.disabled);
      control.value = available && saved !== undefined ? saved : field.value;
      control.addEventListener("input", () => {
        values.set(field.key, {
          value: control.value,
          label: control.selectedOptions?.[0]?.text ?? control.value,
          invalidAt: control.validity.valid ? undefined : state,
        });
      });
      Object.assign(control.style, field.style);
      position(control, canvas, field.rect);
      return control;
    });
    for (const item of configuration.values) {
      const saved = values.get(item.key);
      if (!saved) continue;
      const text = document.createElement("span");
      text.className = "mockup-edited-value";
      text.setAttribute("role", "status");
      text.setAttribute("aria-label", item.label);
      text.textContent = saved.label || item.fallback || "None";
      text.title = text.textContent;
      Object.assign(text.style, item.style);
      position(text, canvas, item.rect);
      layer.append(text);
    }
    layer.append(...fields);
    return { fields, values };
  }

  function composedActions(canvas, targets, editor, state) {
    const frame = document.createElement("div");
    frame.className = "reviewed-composition";
    frame.style.width = canvas.width + "px";
    frame.toggleAttribute("data-native", canvas.hasAttribute("data-native"));
    const actionLayer = document.createElement("nav");
    actionLayer.className = "mockup-actions";
    actionLayer.setAttribute("aria-label", "Mockup actions");
    const { fields, values } = addEditor(actionLayer, canvas, editor, state);
    for (const { label, target, rect, validate } of targets ?? []) {
      const link = document.createElement("a");
      link.href = "#reviewed/" + target;
      link.setAttribute("aria-label", label);
      position(link, canvas, rect);
      if (validate) link.addEventListener("click", event => {
        const invalid = fields.find(field => !field.checkValidity());
        if (invalid) {
          event.preventDefault();
          invalid.reportValidity();
          return;
        }
        if (validate !== "draft" || !values) return;
        const blocked = Array.from(values.values()).find(value => value.invalidAt);
        if (blocked) {
          event.preventDefault();
          location.hash = "reviewed/" + blocked.invalidAt;
        }
      });
      actionLayer.append(link);
    }
    actionLayer.append(...Array.from(actionLayer.children).sort((a, b) =>
      Number.parseFloat(a.style.top) - Number.parseFloat(b.style.top) ||
      Number.parseFloat(a.style.left) - Number.parseFloat(b.style.left)));
    frame.append(canvas, actionLayer);
    return { frame, actionLayer };
  }

  async function loadLayer([x, y, width, height, path]) {
    const source = new Image();
    source.src = new URL(path, root).href;
    await source.decode();
    if (source.naturalWidth !== width || source.naturalHeight !== height) {
      throw new Error("Region size does not match its placement: " + path);
    }
    return { x, y, source };
  }

  function updateScreenPicker() {
    if (filterWorkflow !== selectedWorkflow) screenFilter.value = "";
    filterWorkflow = selectedWorkflow;
    workflow.value = selectedWorkflow ? workflowLink(selectedWorkflow) : "";
    screenFilter.disabled = !selectedWorkflow;
    if (!selectedWorkflow) {
      screen.replaceChildren(new Option(screens[active][1], "reviewed/" + active, false, true));
      screen.disabled = false;
      return;
    }

    const terms = screenFilter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const authored = screenGroups[selectedWorkflow];
    const groups = authored ? Object.entries(authored).map(([label, entries]) => [label, Object.entries(entries)])
      : Array.from(Map.groupBy(journeys[selectedWorkflow][1], key => screens[key][0]), ([route, ids]) =>
        [routeLabels[route], ids.map(key => [key, screens[key][1]])]);
    const options = [];
    let visible = 0;
    let includesActive = false;
    for (const [label, entries] of groups) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const [key, name] of entries) {
        const haystack = (label + " " + name + " " + screens[key][1]).toLowerCase();
        if (!terms.every(term => haystack.includes(term))) continue;
        const selected = key === active && selectedWorkflow === activeWorkflow;
        group.append(new Option(name, workflowLink(selectedWorkflow) + "/" + key, false, selected));
        visible++;
        includesActive ||= selected;
      }
      if (group.children.length) options.push(group);
    }
    if (!includesActive) {
      const prompt = new Option(visible ? (terms.length ? "Choose a matching screen" : "Choose a screen") : "No matching screens", "", false, true);
      prompt.disabled = true;
      options.unshift(prompt);
    }
    screen.replaceChildren(...options);
    screen.disabled = !visible;
  }

  function variantFor(id, exactVariant) {
    const [, , , variants, kinds] = screens[id];
    const cutoff = kinds.includes("dock") ? 900 : 800;
    const mode = viewport.value === "auto" ? (innerWidth <= cutoff ? "compact" : "desktop") : viewport.value;
    const requested = exactVariant || (query.has("native") && query.get("variant")) || mode + "-" + theme.value;
    return variants[requested] ? requested
      : Object.keys(variants).find(key => key.endsWith("-" + theme.value)) ?? Object.keys(variants)[0];
  }

  async function show(id, exactVariant) {
    const [route, title, heading, variants, kinds] = screens[id];
    const variant = variantFor(id, exactVariant);
    const [path, width, height] = variants[variant];
    const visit = ++generation;
    active = id;
    updateScreenPicker();
    updateScreenSteps();
    details.textContent = [
      routes[route],
      /draft|proposed/i.test(heading) || path?.includes("team-credits-draft") ? "Draft" : "",
      variant === "original" ? "Original viewport" : variant.endsWith("-" + theme.value) ? "" : "Available in " + variant.split("-").at(-1),
    ].filter(Boolean).join(" · ");
    details.hidden = !details.textContent;
    state.textContent = title;
    document.title = title + " · Platfolio mockup viewer";
    try {
      const regions = (await Promise.all(kinds.map(async kind => {
        const recipe = await load(kind, route);
        const layers = await Promise.all((recipe[id]?.[variant] ?? []).map(loadLayer));
        return [kind, layers];
      }))).filter(([, layers]) => layers.length);
      if (visit !== generation) return;
      const canvas = document.createElement("canvas");
      canvas.className = "reviewed-frame";
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", title);
      canvas.toggleAttribute("data-native", query.has("native"));
      canvas.width = width;
      canvas.height = height;
      const targets = actions[id]?.[variant];
      const editor = editors[id]?.[variant];
      const interactive = targets?.length || editor ? composedActions(canvas, targets, editor, id) : undefined;
      draw(canvas, regions, interactive?.actionLayer);
      product.replaceChildren(interactive?.frame ?? canvas);
      Object.assign(product.dataset, { state: "reviewed/" + id, captureVariant: variant });
      if (path) product.dataset.captureSource = path;
      else delete product.dataset.captureSource;
    } catch (error) {
      if (visit === generation) product.textContent = error.message;
    }
  }

  window.addEventListener("resize", () => {
    if (active && variantFor(active) !== product.dataset.captureVariant) show(active);
  });

  function openScreen(id, variant, requestedWorkflow = activeWorkflow) {
    const allowed = memberships.get(id) ?? [];
    activeWorkflow = allowed.includes(requestedWorkflow) ? requestedWorkflow : allowed[0] ?? "";
    selectedWorkflow = activeWorkflow;
    return show(id, variant);
  }

  function openVariant(id, variant, requestedWorkflow) {
    const [size, appearance] = variant.split("-");
    if (appearance) {
      viewport.value = size;
      theme.value = document.documentElement.dataset.theme = appearance;
    }
    return openScreen(id, variant, requestedWorkflow);
  }

  function openCapture(path) {
    const asset = assets.get(path);
    if (!asset) return false;
    openVariant(asset.id, asset.variant);
    return true;
  }

  function currentScreen(id) {
    return Object.hasOwn(aliases, id) ? aliases[id] : id;
  }

  function render(id) {
    setReviewControlsExpanded(id === "public-home");
    if (Object.hasOwn(landings, id)) {
      const [path, anchor] = landings[id];
      return openScreen(assets.get(path).id, undefined, anchor);
    }
    if (Object.hasOwn(bookmarks, id)) return openScreen(bookmarks[id]);
    if (id.startsWith("capture/")) {
      try {
        if (openCapture(decodeURIComponent(id.slice(8)))) return;
      } catch {
        // An invalid bookmark falls back to Public home.
      }
    } else if (id.startsWith("reviewed-workflow/")) {
      const [, anchor, requested, variant] = id.split("/");
      const screenId = currentScreen(requested);
      const ids = Object.hasOwn(journeys, anchor) ? journeys[anchor][1] : undefined;
      if (ids) {
        const target = ids.includes(screenId) ? screenId : ids[0];
        if (variant && Object.hasOwn(screens[target][3], variant)) return openVariant(target, variant, anchor);
        return openScreen(target, undefined, anchor);
      }
    } else if (id.startsWith("reviewed-route/")) {
      const route = id.slice("reviewed-route/".length);
      const named = [...memberships.keys()].find(key => screens[key][0] === route);
      const target = named ?? entries.find(([, [screenRoute]]) => screenRoute === route)?.[0];
      if (target) {
        return openScreen(target, undefined, "");
      }
    } else if (id.startsWith("reviewed/")) {
      const [, requested, variant] = id.split("/");
      const key = currentScreen(requested);
      if (Object.hasOwn(screens, key)) {
        if (variant && Object.hasOwn(screens[key][3], variant)) return openVariant(key, variant);
        return openScreen(key);
      }
    }
    history.replaceState(null, "", "#public-home");
    return render("public-home");
  }

  workflow.replaceChildren(...Object.entries(journeys).map(([anchor, [title]]) => new Option(title, workflowLink(anchor))));
  function adjacentScreen(offset) {
    const ids = journeys[activeWorkflow]?.[1] ?? [];
    const current = ids.indexOf(active);
    return current < 0 ? undefined : ids[current + offset];
  }

  function updateScreenSteps() {
    reviewSteps.hidden = !reviewControls.hidden || !activeWorkflow;
    for (const [button, offset] of screenSteps) {
      const target = adjacentScreen(offset);
      button.disabled = !target;
      button.title = target ? screens[target][1] : "";
    }
  }

  function setReviewControlsExpanded(expanded) {
    reviewControls.hidden = !expanded;
    state.hidden = expanded;
    reviewToggle.setAttribute("aria-expanded", String(expanded));
    reviewToggle.textContent = expanded ? "Collapse" : "Expand";
    updateScreenSteps();
  }

  reviewToggle.addEventListener("click", () => {
    const expanded = reviewControls.hidden;
    if (expanded) scrollBeforeExpand = window.scrollY;
    setReviewControlsExpanded(expanded);
    if (expanded) {
      window.scrollTo(0, 0);
    } else if (scrollBeforeExpand !== undefined) {
      window.scrollTo(0, scrollBeforeExpand);
      scrollBeforeExpand = undefined;
    }
  });
  for (const [button, offset] of screenSteps) {
    button.addEventListener("click", () => {
      const target = adjacentScreen(offset);
      if (target) location.hash = workflowLink(activeWorkflow) + "/" + target;
    });
  }
  screenFilter.addEventListener("input", () => { if (active) updateScreenPicker(); });
  workflow.addEventListener("change", () => {
    if (!active) return;
    selectedWorkflow = workflow.value.slice("reviewed-workflow/".length);
    updateScreenPicker();
  });
  screen.addEventListener("change", () => { location.hash = screen.value; });
  function navigate() {
    scrollBeforeExpand = undefined;
    window.scrollTo(0, 0);
    render(location.hash.slice(1) || query.get("screen") || "public-home");
  }

  for (const control of [theme, viewport]) {
    if (!captureMode) {
      try {
        const value = localStorage.getItem(preferenceKey(control));
        if (Array.from(control.options).some(option => option.value === value)) control.value = value;
      } catch {
        // File viewers can run with storage disabled.
      }
    }
    control.addEventListener("change", () => {
      if (!captureMode) {
        try {
          localStorage.setItem(preferenceKey(control), control.value);
        } catch {
          // The preference still applies for the current viewer.
        }
      }
      document.documentElement.dataset.theme = theme.value;
      if (active) show(active);
    });
  }
  const linkedTheme = query.get("theme");
  if (linkedTheme === "light" || linkedTheme === "dark") theme.value = linkedTheme;
  document.documentElement.dataset.theme = theme.value;
  document.documentElement.toggleAttribute("data-capture", captureMode);
  window.addEventListener("hashchange", () => navigate());
  navigate();
})();
