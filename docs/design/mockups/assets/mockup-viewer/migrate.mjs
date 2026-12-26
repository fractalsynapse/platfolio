import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { parse } from "yaml";
import { importRegionSources, kinds, readRecipes, validateRegionAssets } from "./region-sources.mjs";
import { compositeLayout } from "./composite-layouts.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(root, "../..");
const pin = resolve(here, "reviewed-baselines.json");
const image = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const links = /\[([^\]]*)\]\(([^)]+)\)/g;
const documents = [resolve(docs, "design-index.md"), resolve(root, "README.md")];
const sitemapRoutes = Object.entries(parse(await readFile(resolve(docs, "sitemap.yaml"), "utf8")).routes);
const routes = Object.fromEntries(sitemapRoutes.map(([id, route]) => [id, route.path]));
const routeLabels = Object.fromEntries(sitemapRoutes.map(([id, route]) => [id, route.label]));
const sharedRoutes = new Set(["feedback-dock", "app-user-identity", "page-unavailable", "global-search"]);
const handoffs = JSON.parse(await readFile(resolve(here, "workflow-handoffs.json"), "utf8"));
const contexts = JSON.parse(await readFile(resolve(here, "workflow-context.json"), "utf8"));
const screenGroups = JSON.parse(await readFile(resolve(here, "workflow-screen-groups.json"), "utf8"));
const authored = JSON.parse(await readFile(resolve(root, "regions/states.json"), "utf8"));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const formatName = text => text.replace(/[-_]/g, " ").replace(/^./, letter => letter.toUpperCase());

function indexedImages() {
  const notes = new Map();
  const workflows = {};
  const journeys = {};
  const bookmarks = {};
  for (const path of documents) {
    const designIndex = path.endsWith("design-index.md");
    let inRoutes = false;
    let inWorkflows = false;
    let route = "";
    let heading = "";
    let journey;
    for (const [order, line] of readFileSync(path, "utf8").split("\n").entries()) {
      if (designIndex && line.startsWith("## ")) {
        inRoutes = line === "## Pages and mockups";
        inWorkflows = line === "## Workflows";
        route = "";
      }
      if (/^#{2,4} /.test(line)) heading = line.replace(/^#+ /, "").trim();
      if (inWorkflows && /^#### \d+\.\d+ /.test(line)) {
        const anchor = slug(heading.replace(/^(\d+)\.(\d+)/, "$1$2"));
        journey = journeys[anchor] = { title: heading, routes: [] };
      }
      if (inWorkflows && journey && line.startsWith("**Pages and handoffs**")) {
        journey.routes = [...line.matchAll(links)].map(([, , url]) => url.slice(1));
      }
      if (inRoutes && line.startsWith("#### ")) {
        route = Object.hasOwn(routes, heading) || sharedRoutes.has(heading) ? heading : "";
      }
      if (inRoutes && route && line.startsWith("**Workflow")) {
        workflows[route] ??= {};
        for (const [, label, url] of line.matchAll(links)) if (/^#\d/.test(url)) workflows[route][url.slice(1)] = label;
      }
      if (!line.startsWith("|")) continue;
      const title = line.split("|")[1].replace(links, "$1").replaceAll("**", "").replaceAll("`", "").trim();
      if (!title || /^(compact )?(light|dark)$/i.test(title)) continue;
      const rowLinks = [...line.matchAll(links)];
      const [first, second] = rowLinks;
      const stateLink = first?.[2].match(/^design\/mockups\/viewer\.html#([a-z0-9-]+)$/);
      const stateRoute = second?.[2].slice(1);
      const creditState = designIndex && heading === "Proposed team priority credits and support"
        && stateLink && second?.[2].startsWith("#") && Object.hasOwn(routes, stateRoute);
      const declaredRoute = creditState ? stateRoute : route;
      for (const [, , url] of rowLinks) {
        const [file, anchor] = url.split("#");
        const target = resolve(dirname(path), file);
        const asset = target === resolve(root, "viewer.html") && anchor?.startsWith("capture/")
          ? resolve(root, decodeURIComponent(anchor.slice("capture/".length))) : target;
        if (!image.test(asset)) continue;
        const pathInLibrary = relative(root, asset);
        if (pathInLibrary.startsWith("../") || !existsSync(asset)) continue;
        if (creditState) bookmarks[stateLink[1]] ??= pathInLibrary;
        const priority = creditState ? 4 : declaredRoute ? 3 : designIndex ? 2 : 1;
        if ((notes.get(pathInLibrary)?.priority ?? 0) < priority) {
          notes.set(pathInLibrary, { priority, title, route: declaredRoute, heading, order });
        }
      }
    }
  }
  return { notes, workflows, journeys, bookmarks };
}

function inferRoute(directory) {
  if (directory === ".") return "home";
  const parts = directory.split("/");
  const matches = Object.entries(routes).flatMap(([id, path]) => {
    const pattern = path.split("/").filter(Boolean);
    if (!pattern.length || pattern.length > parts.length || !pattern.every((part, i) => part.startsWith("{") || part === parts[i])) return [];
    return [[id, pattern.length, pattern.filter(part => !part.startsWith("{")).length]];
  });
  matches.sort((left, right) => right[1] - left[1] || right[2] - left[2]);
  return matches[0]?.[0] ?? "design-library";
}

function variantName(stem) {
  const parts = stem.split("-");
  const theme = parts.pop();
  if (!["light", "dark"].includes(theme)) return [stem, "original"];
  const viewport = ["compact", "360", "1440"].includes(parts.at(-1)) ? parts.pop() : "";
  return [parts.join("-"), (viewport === "compact" || viewport === "360" ? "compact-" : "desktop-") + theme];
}

async function assetGroups(notes) {
  const groups = new Map();
  for (const path of (await readdir(root, { recursive: true })).filter(path => image.test(path) && !path.startsWith("regions/")).sort()) {
    const directory = dirname(path);
    const stem = path.split("/").at(-1).replace(image, "");
    const [base, variant] = variantName(stem);
    let key = directory + "/" + base;
    if (groups.get(key)?.paths[variant]) key = directory + "/" + stem + "-" + path.split(".").at(-1);
    if (!groups.has(key)) groups.set(key, { directory, paths: {}, base });
    groups.get(key).paths[variant] = path;
  }
  return [...groups].map(([key, { directory, base, paths }]) => {
    const images = Object.values(paths);
    const note = images.map(path => notes.get(path)).filter(Boolean).sort((left, right) => right.priority - left.priority)[0];
    const route = images.some(path => path.startsWith("assets/")) ? "supporting-artwork" : note?.route || inferRoute(directory);
    const id = (slug(key) || "home") + "-" + digest(key).slice(0, 8);
    return { id, route, title: note?.title || formatName(base || directory.split("/").at(-1) || "Home"),
      heading: note?.heading ?? "", indexed: Boolean(note?.route), creditState: note?.priority === 4,
      order: note?.order ?? Infinity, paths };
  });
}

function workflowScreens(groups, workflows, journeys) {
  const byRoute = Map.groupBy(groups.filter(group => group.indexed && !Object.values(group.paths).some(path => /(?:^|\/)walkthrough-/.test(path)))
    .sort((a, b) => a.order - b.order), group => group.route);
  return Object.fromEntries(Object.entries(journeys).flatMap(([anchor, { title, routes }]) => {
    const extra = Object.keys(workflows).filter(route => Object.hasOwn(workflows[route], anchor));
    const number = title.split(" ")[0];
    const families = handoffs[number] ?? [];
    const ids = [...new Set([...routes, ...extra])].flatMap(route => {
      const context = contexts[route];
      const pattern = context?.[number] ?? context?.default;
      const matcher = pattern ? new RegExp(pattern) : null;
      const candidates = (byRoute.get(route) ?? []).filter(group => !group.creditState || number.startsWith("9."));
      return candidates.filter(group => Object.values(group.paths).some(path => {
        if (route === "review-plan" || route === "operation") return families.includes(path.split("/")[2]);
        return !matcher || matcher.test(path);
      })).map(group => group.id);
    });
    return ids.length ? [[anchor, [title, ids]]] : [];
  }));
}

function seam({ data, width, height }, first, last, { vertical = false, top = 0, bottom = height } = {}) {
  const span = vertical ? bottom - top : width;
  const step = Math.max(3, Math.floor(span / 54));
  const points = [];
  for (let point = Math.floor(step / 2); point < span; point += step) points.push(point);
  let best = 0;
  let border;
  for (let position = first; position <= last; position++) {
    let score = 0;
    const offset = vertical ? 3 : width * 3;
    for (const point of points) {
      const i = vertical ? ((point + top) * width + position) * 3 : (position * width + point) * 3;
      if (Math.max(Math.abs(data[i] - data[i - offset]), Math.abs(data[i + 1] - data[i - offset + 1]),
        Math.abs(data[i + 2] - data[i - offset + 2])) >= 10) score++;
    }
    if (score >= best) { best = score; border = position; }
  }
  return best >= points.length * 0.72 ? border : undefined;
}

const sampledRails = JSON.parse(await readFile(resolve(root, "regions/sidebar/all/reviewed-rails.json"), "utf8"));

function splitRegions(source, path, route) {
  const { width, height } = source;
  const reviewed = compositeLayout(path, width, height);
  if (reviewed) return reviewed;
  const whole = { page: [[0, 0, width, height]] };
  if (![360, 1440].includes(width) || height < 240 || ["supporting-artwork", "app-user-identity"].includes(route)
    || /^(?:assets|keycloak|identity)\/|walkthrough/.test(path)) return whole;
  if (path.startsWith("embed/")) return { dock: whole.page };
  const dock = (route === "feedback-dock" || /\/feedback\/(spoke|hub)\//.test(path)) && !path.includes("/closed/");
  const header = seam(source, 51, 68);
  let footer = seam(source, height - 68, height - 36);
  const regions = {};
  let x = width;
  let bottom = height;
  if (dock) {
    if (width === 1440) x = seam(source, 930, 1100, { vertical: true }) || 1011;
    else bottom = seam(source, 230, Math.min(485, height - 100)) || height;
    if (x < width) regions.dock = [[x, 0, width - x, height]];
    if (bottom < height) regions.dock = [[0, bottom, width, height - bottom]];
    footer = undefined;
  }
  let top = header || 0;
  if (top) regions.header = [[0, 0, x, top]];
  if (footer && footer < bottom) {
    regions.footer = [[0, footer, x, bottom - footer]];
    bottom = footer;
  }
  if (top >= bottom) return whole;
  const team = path.startsWith("dashboard/teams/") && !dock;
  const scope = team && top && top + 54 < bottom - 20
    ? seam(source, top + 54, Math.min(top + 132, bottom - 20)) : undefined;
  if (scope) {
    regions.scope = [[0, top, x, scope - top]];
    top = scope;
  }
  const rail = team && scope && width === 1440
    ? sampledRails[dirname(path)] ?? seam(source, 220, 365, { vertical: true, top, bottom }) : undefined;
  if (rail) regions.sidebar = [[0, top, rail, bottom - top]];
  regions.page = [[rail ?? 0, top, x - (rail ?? 0), bottom - top]];
  return regions;
}

function verifyPartition(regions, width, height, path) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw new Error("Invalid frame size: " + path);
  const rects = Object.values(regions).flat();
  const area = rects.reduce((sum, [x, y, w, h], index) => {
    if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1 || x + w > width || y + h > height) {
      throw new Error("Invalid region placement: " + path);
    }
    for (const [left, top, wide, high] of rects.slice(0, index)) {
      if (x < left + wide && x + w > left && y < top + high && y + h > top) throw new Error("Overlapping crops " + path);
    }
    return sum + w * h;
  }, 0);
  if (area !== width * height) throw new Error("Incomplete composition " + path);
}

function placeScreen(id, { route, title, heading, variants }, recipes, placements, usedRecipes) {
  const regions = new Set();
  const frames = {};
  for (const [variant, [baseline, originalWidth, originalHeight]] of Object.entries(variants)) {
    const layout = {};
    for (const kind of kinds) {
      const key = kind + "/" + route;
      const rects = recipes.get(key)?.[id]?.[variant];
      if (!rects?.length) continue;
      layout[kind] = rects;
      placements.push(...rects.map(rect => [kind, rect]));
      usedRecipes.add(key + "/" + id + "/" + variant);
      regions.add(kind);
    }
    const rects = Object.values(layout).flat();
    const width = originalWidth ?? Math.max(...rects.map(([x, , width]) => x + width));
    const height = originalHeight ?? Math.max(...rects.map(([, y, , height]) => y + height));
    verifyPartition(layout, width, height, baseline ?? id + "/" + variant);
    const reviewed = baseline && compositeLayout(baseline, width, height);
    if (reviewed) {
      for (const kind of kinds) {
        const actual = (layout[kind] ?? []).map(rect => rect.slice(0, 4));
        if (JSON.stringify(actual) !== JSON.stringify(reviewed[kind] ?? [])) {
          throw new Error("Incorrect " + kind + " boundary in " + baseline);
        }
      }
    }
    frames[variant] = [baseline, width, height];
  }
  return [route, title, heading, frames, kinds.filter(kind => regions.has(kind))];
}

async function save(path, value, check) {
  if (check) {
    if (!existsSync(path) || await readFile(path, "utf8") !== value) throw new Error("Stale viewer source " + relative(root, path));
  } else {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, value);
  }
}

function json(value) {
  return JSON.stringify(value) + "\n";
}

async function migration({ check, record, extract, groups, workflows, journeys, bookmarks, groupsByPath }) {
  const pinned = record ? null : JSON.parse(await readFile(pin, "utf8"));
  const captures = groups.flatMap(group => Object.values(group.paths));
  if (pinned && (captures.length !== Object.keys(pinned).length || captures.some(path => !pinned[path]))) {
    throw new Error("The list of reviewed originals changed. Review additions or removals before recording.");
  }
  const pins = {};
  const source = new Map();
  // Verify bytes before decoding. A comparison never updates its approved input.
  for (let i = 0; i < captures.length; i += 16) {
    await Promise.all(captures.slice(i, i + 16).map(async path => {
      const bytes = await readFile(resolve(root, path));
      const hash = digest(bytes);
      if (pinned && pinned[path].sha256 !== hash) throw new Error("Reviewed original changed: " + path);
      const raster = sharp(bytes, { failOn: "error" });
      const [width, height] = pinned ? pinned[path].size : await raster.metadata().then(meta => [meta.width, meta.height]);
      pins[path] = { size: [width, height], sha256: hash };
      let crops;
      if (extract && groupsByPath.get(path) !== "supporting-artwork") {
        const route = groupsByPath.get(path);
        const data = [360, 1440].includes(width)
          ? await raster.flatten({ background: "white" }).toColourspace("srgb").removeAlpha().raw().toBuffer() : null;
        crops = splitRegions({ data, width, height }, path, route);
        verifyPartition(crops, width, height, path);
      }
      source.set(path, { crops, width, height });
    }));
  }
  if (record) await save(pin, json(Object.fromEntries(Object.keys(pins).sort().map(path => [path, pins[path]]))), false);
  const pages = groups.filter(group => group.route !== "supporting-artwork");
  const recipes = extract ? await importRegionSources(root, pages.flatMap(({ id, route, paths }) =>
    Object.entries(paths).map(([variant, path]) => ({ state: id, route, variant, path, crops: source.get(path).crops }))))
    : await readRecipes(root);
  const screens = {};
  const placements = [];
  const usedRecipes = new Set();
  for (const { id, paths, ...state } of pages) {
    const variants = Object.fromEntries(Object.entries(paths).map(([variant, path]) => {
      const { width, height } = source.get(path);
      return [variant, [path, width, height]];
    }));
    screens[id] = placeScreen(id, { ...state, variants }, recipes, placements, usedRecipes);
  }
  const workflowIndex = workflowScreens(groups, workflows, journeys);
  for (const [id, state] of Object.entries(authored)) {
    const { route, title, variants, workflows: memberships } = state;
    if (!/^[a-z0-9-]+$/.test(id) || Object.hasOwn(screens, id) || !Object.hasOwn(routes, route)
      || typeof title !== "string" || !title || !Array.isArray(variants) || !variants.length
      || variants.some(variant => !/^(?:desktop|compact)-(?:light|dark)$/.test(variant))
      || !Array.isArray(memberships) || !memberships.length) throw new Error("Invalid authored screen: " + id);
    for (const anchor of new Set(memberships)) {
      const journey = journeys[anchor];
      if (!journey || !journey.routes.includes(route) && !Object.hasOwn(workflows[route] ?? {}, anchor)) {
        throw new Error("Link " + route + " to " + anchor + " in the design index before adding " + id);
      }
      (workflowIndex[anchor] ??= [journey.title, []])[1].push(id);
    }
    const layouts = Object.fromEntries(variants.map(variant => [variant, [null]]));
    screens[id] = placeScreen(id, { route, title, heading: state.status ?? "Draft", variants: layouts }, recipes, placements, usedRecipes);
  }
  for (const [key, states] of recipes) for (const [id, variants] of Object.entries(states)) {
    for (const variant of Object.keys(variants)) {
      if (!usedRecipes.has(key + "/" + id + "/" + variant)) throw new Error("Unused region recipe: " + key + "/" + id + "/" + variant);
    }
  }
  const assetCount = await validateRegionAssets(root, placements);
  const usedRoutes = [...new Set(Object.values(screens).map(([route]) => route))].sort();
  const pathsToStates = new Map(groups.flatMap(({id, paths}) => Object.values(paths).map(path => [path, id])));
  const workflowStates = new Set(Object.values(workflowIndex).flatMap(([, ids]) => ids));
  const bookmarkIndex = Object.fromEntries(Object.entries(bookmarks).map(([name, path]) => {
    const id = pathsToStates.get(path);
    if (!workflowStates.has(id)) throw new Error("Team credit state is missing from the workflow display: " + name);
    return [name, id];
  }));
  function pageContains(id, variant, rect) {
    if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isInteger)) return false;
    const [route, , , variants] = screens[id];
    if (!variants[variant]) return false;
    const page = recipes.get("page/" + route)?.[id]?.[variant] ?? [];
    const [x, y, w, h] = rect;
    return w > 0 && h > 0 && page.some(([left, top, width, height]) =>
      x >= left && y >= top && x + w <= left + width && y + h <= top + height);
  }
  const actions = Object.fromEntries(Object.entries(authored).filter(([, state]) => state.actions).map(([id, state]) => {
    const [, , , variants] = screens[id];
    for (const [variant, targets] of Object.entries(state.actions)) {
      if (!variants[variant] || !Array.isArray(targets)) throw new Error("Invalid action variant: " + id + "/" + variant);
      for (const { label, target, rect, validate } of targets) {
        if (typeof label !== "string" || !label.trim() || !Object.hasOwn(screens, target) ||
          (validate && !["draft", "section"].includes(validate))) {
          throw new Error("Invalid mockup action: " + id + "/" + variant);
        }
        if (!pageContains(id, variant, rect)) {
          throw new Error("Mockup action outside the page region: " + id + "/" + variant + "/" + label);
        }
      }
    }
    return [id, state.actions];
  }));
  const editors = Object.fromEntries(Object.entries(authored).filter(([, state]) => state.editors).map(([id, state]) => {
    for (const [variant, editor] of Object.entries(state.editors)) {
      if (!/^[a-z0-9-]+$/.test(editor.draft) || !Array.isArray(editor.fields) || !Array.isArray(editor.values)) {
        throw new Error("Invalid mockup editor: " + id + "/" + variant);
      }
      for (const { key, label, rect } of [...editor.fields, ...editor.values]) {
        if (!/^[a-z0-9-]+$/.test(key) || !label || !pageContains(id, variant, rect)) {
          throw new Error("Mockup editor control outside the page region: " + id + "/" + variant + "/" + key);
        }
      }
      for (const field of editor.fields) {
        if (field.options ? !Array.isArray(field.options) || !field.options.some(option => option.value === field.value)
          : !["text", "email"].includes(field.type)) throw new Error("Unsupported draft control: " + id + "/" + field.key);
      }
    }
    return [id, state.editors];
  }));
  // Follow the design index for workflows and the picker's route groups for screen navigation.
  const orderedWorkflows = Object.fromEntries(Object.keys(journeys).filter(anchor => Object.hasOwn(workflowIndex, anchor))
    .map(anchor => {
      const [title, ids] = workflowIndex[anchor];
      return [anchor, [title, Array.from(Map.groupBy(ids, id => screens[id][0]).values()).flat()]];
    }));
  for (const [anchor, groups] of Object.entries(screenGroups)) {
    const remaining = new Set(orderedWorkflows[anchor]?.[1]);
    if (!remaining.size) throw new Error("Screen groups need a known workflow: " + anchor);
    for (const [group, entries] of Object.entries(groups)) {
      if (!group.trim() || !Object.keys(entries).length) throw new Error("Empty screen group: " + anchor);
      for (const [id, title] of Object.entries(entries)) {
        if (!remaining.delete(id) || typeof title !== "string" || !title.trim()) {
          throw new Error("Invalid grouped screen: " + anchor + "/" + id);
        }
      }
    }
    if (remaining.size) throw new Error("Missing grouped screens in " + anchor + ": " + [...remaining].join(", "));
    orderedWorkflows[anchor][1] = Object.values(groups).flatMap(entries => Object.keys(entries));
  }
  const aliases = {};
  for (const [id, state] of Object.entries(authored)) {
    const retired = state.aliases ?? [];
    if (!Array.isArray(retired)) throw new Error("Invalid screen aliases: " + id);
    for (const alias of retired) {
      if (typeof alias !== "string" || !/^[a-z0-9-]+$/.test(alias) || Object.hasOwn(screens, alias) || Object.hasOwn(aliases, alias)) {
        throw new Error("Invalid screen alias: " + alias);
      }
      aliases[alias] = id;
    }
  }
  const index = { screens, routes: Object.fromEntries(usedRoutes.map(route => [route, routes[route] ?? null])),
    routeLabels: Object.fromEntries(usedRoutes.map(route => [route, routeLabels[route] ?? formatName(route)])),
    journeys: orderedWorkflows, screenGroups, bookmarks: bookmarkIndex, aliases, actions, editors };
  await save(resolve(here, "reviewed-index.js"), "globalThis.reviewedMockupIndex = " + JSON.stringify(index) + ";\n", check);
  const rows = usedRoutes.map(route => {
    const count = Object.values(screens).filter(([screenRoute]) => screenRoute === route).length;
    const links = Object.entries(workflows[route] ?? {}).map(([anchor, label]) => "[" + label + "](../../design-index.md#" + anchor + ")");
    return "| `" + (routes[route] ?? route) + "` | " + (links.join(" · ") || "—")
      + " | [" + count + " states](viewer.html#reviewed-route/" + route + ") |";
  });
  await save(resolve(root, "library.md"), "# Existing mockup library\n\n"
    + "The viewer assembles independent region assets into workflow states. Route groups link to the associated workflows when the design index provides them. "
    + "Original captures remain at their existing paths as comparison baselines. [Viewer](viewer.html) · [Viewer audit](assets/mockup-viewer/audit.md)\n\n"
    + "| Route or shared surface | Workflows | Viewer |\n| --- | --- | --- |\n" + rows.join("\n") + "\n", check);
  console.log(Object.keys(screens).length + " states · " + captures.length + " original baselines · " + assetCount + " region assets · " + placements.length + " placements");
}

const { notes, workflows, journeys, bookmarks } = indexedImages();
const groups = await assetGroups(notes);
const groupsByPath = new Map(groups.flatMap(group => Object.values(group.paths).map(path => [path, group.route])));
const check = process.argv.includes("--check");
const record = process.argv.includes("--record");
const extract = process.argv.includes("--import-regions");
if (process.argv.includes("--viewer-links")) {
  for (const file of documents) {
    const page = relative(dirname(file), resolve(root, "viewer.html"));
    const original = await readFile(file, "utf8");
    const linked = original.replace(links, (match, label, url, offset) => {
      if (original[offset - 1] === "!") return match;
      const target = resolve(dirname(file), url);
      const asset = relative(root, target);
      if (target === resolve(root, "team-priority-credits-review.html") || url.includes("team-priority-credits-review.html#")) {
        return "[" + label + "](" + page + (url.includes("#") ? "#" + url.split("#")[1] : "#proposals") + ")";
      }
      if (asset.startsWith("../") || asset.startsWith("assets/") || !image.test(asset) || !existsSync(target)) return match;
      return "[" + label + "](" + page + "#capture/" + asset.split("/").map(encodeURIComponent).join("/") + ")";
    });
    if (linked !== original) await writeFile(file, linked);
  }
}
if (check && (record || extract)) throw new Error("Verification cannot write sources or baselines.");
if (extract) {
  const existing = await readRecipes(root);
  if ([...existing.values()].some(states => Object.values(states).some(variants =>
    Object.values(variants).some(rects => rects.some(rect => rect.length === 5))))) {
    throw new Error("Independent region recipes already exist. Edit their source assets directly.");
  }
}
await migration({ check, record, extract, groups, workflows, journeys, bookmarks, groupsByPath });
