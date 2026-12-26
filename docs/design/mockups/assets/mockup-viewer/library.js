(() => {
  const { screens, routes, journeys, bookmarks } = globalThis.reviewedMockupIndex;
  const product = document.querySelector("#product");
  const screen = document.querySelector("#screen");
  const workflow = document.querySelector("#journey");
  const viewport = document.querySelector("#viewport");
  const theme = document.querySelector("#theme");
  const regionPicker = document.querySelector("#region");
  const details = document.querySelector("#reference-details");
  const root = new URL(".", location.href);
  const query = new URLSearchParams(location.search);
  const pending = new Map();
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
  const regionName = kind => kind === "dock" ? "Feedback dock" : kind[0].toUpperCase() + kind.slice(1);
  let active = "";
  let selectedWorkflow = "";
  let generation = 0;
  let rendered;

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

  function draw() {
    if (!rendered) return;
    const { canvas, regions } = rendered;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const [kind, layers] of regions) {
      if (regionPicker.value && kind !== regionPicker.value) continue;
      for (const { x, y, source } of layers) {
        context.drawImage(source, x, y);
      }
    }
    canvas.dataset.region = regionPicker.value;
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

  function selectScreen(id) {
    const allowed = memberships.get(id) ?? [];
    if (!allowed.includes(selectedWorkflow)) selectedWorkflow = allowed[0] ?? "";
    const ids = selectedWorkflow ? journeys[selectedWorkflow][1] : [id];
    workflow.value = selectedWorkflow ? workflowLink(selectedWorkflow) : "";
    screen.replaceChildren(...ids.map(key => new Option(screens[key][1],
      selectedWorkflow ? workflowLink(selectedWorkflow) + "/" + key : "reviewed/" + key, false, key === id)));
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
    selectScreen(id);
    details.textContent = [
      routes[route],
      /draft|proposed/i.test(heading) || path?.includes("team-credits-draft") ? "Draft" : "",
      variant === "original" ? "Original viewport" : variant.endsWith("-" + theme.value) ? "" : "Available in " + variant.split("-").at(-1),
    ].filter(Boolean).join(" · ");
    details.hidden = !details.textContent;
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
      const previousRegion = regionPicker.value;
      regionPicker.replaceChildren(new Option("Full screen", ""), ...regions.map(([kind]) => new Option(regionName(kind), kind)));
      if (regions.some(([kind]) => kind === previousRegion)) regionPicker.value = previousRegion;
      rendered = { canvas, regions };
      draw();
      product.replaceChildren(canvas);
      Object.assign(product.dataset, { state: "reviewed/" + id, captureVariant: variant });
      if (path) product.dataset.captureSource = path;
      else delete product.dataset.captureSource;
    } catch (error) {
      if (visit === generation) product.textContent = error.message;
    }
  }

  theme.addEventListener("change", () => { if (active) show(active); });
  viewport.addEventListener("change", () => { if (active) show(active); });
  regionPicker.addEventListener("change", () => { if (active) draw(); });
  window.addEventListener("resize", () => {
    if (active && variantFor(active) !== product.dataset.captureVariant) show(active);
  });

  function openCapture(path) {
    const asset = assets.get(path);
    if (!asset) return false;
    const [size, appearance] = asset.variant.split("-");
    if (appearance) {
      viewport.value = size;
      theme.value = document.documentElement.dataset.theme = appearance;
    }
    show(asset.id, asset.variant);
    return true;
  }

  function render(id) {
    regionPicker.value = "";
    if (Object.hasOwn(landings, id)) {
      const [path, anchor] = landings[id];
      selectedWorkflow = anchor;
      return show(assets.get(path).id);
    }
    if (Object.hasOwn(bookmarks, id)) return show(bookmarks[id]);
    if (id.startsWith("capture/")) {
      try {
        if (openCapture(decodeURIComponent(id.slice(8)))) return;
      } catch {
        // An invalid bookmark falls back to Public home.
      }
    } else if (id.startsWith("reviewed-workflow/")) {
      const [, anchor, requested, variant] = id.split("/");
      const ids = Object.hasOwn(journeys, anchor) ? journeys[anchor][1] : undefined;
      if (ids) {
        selectedWorkflow = anchor;
        const screenId = ids.includes(requested) ? requested : ids[0];
        if (variant && Object.hasOwn(screens[screenId][3], variant)) {
          const [size, appearance] = variant.split("-");
          viewport.value = size;
          theme.value = document.documentElement.dataset.theme = appearance;
          return show(screenId, variant);
        }
        return show(screenId);
      }
    } else if (id.startsWith("reviewed-route/")) {
      const route = id.slice("reviewed-route/".length);
      const named = [...memberships.keys()].find(key => screens[key][0] === route);
      const target = named ?? entries.find(([, [screenRoute]]) => screenRoute === route)?.[0];
      if (target) {
        selectedWorkflow = "";
        return show(target);
      }
    } else if (id.startsWith("reviewed/") && Object.hasOwn(screens, id.slice(9))) {
      return show(id.slice(9));
    }
    history.replaceState(null, "", "#public-home");
    return render("public-home");
  }

  workflow.replaceChildren(...Object.entries(journeys).map(([anchor, [title]]) => new Option(title, workflowLink(anchor))));
  for (const picker of [workflow, screen]) picker.addEventListener("change", () => { location.hash = picker.value; });
  function navigate() {
    window.scrollTo(0, 0);
    render(location.hash.slice(1) || query.get("screen") || "public-home");
  }
  theme.value = document.documentElement.dataset.theme = query.get("theme") === "dark" ? "dark" : "light";
  theme.addEventListener("change", () => { document.documentElement.dataset.theme = theme.value; });
  document.documentElement.toggleAttribute("data-capture", query.has("capture"));
  window.addEventListener("hashchange", navigate);
  navigate();
})();
