import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

export const kinds = ["page", "header", "scope", "sidebar", "footer", "dock"];

const sharedExamples = {
  "": { header: "public-home", footer: "public-home" },
  "marketplace": { header: "public-marketplace", footer: "public-marketplace" },
  "proposals": { header: "public-proposals", footer: "public-proposals" },
  "dashboard": { header: "hub-home", footer: "hub-home" },
  "dashboard/teams/fractalsynapse": { header: "hub-team", sidebar: "hub-team", footer: "hub-team" },
  "dashboard/teams/product-engineering": { header: "workspace-team", sidebar: "workspace-team", footer: "workspace-team" },
  "dashboard/teams/product-engineering/deployments": { header: "workspace-deployments", footer: "workspace-deployments" },
  "dashboard/teams/fractalsynapse/feedback/spoke/closed": { header: "spoke-feedback-host", sidebar: "spoke-feedback-host", footer: "spoke-feedback-host" },
  "dashboard/teams/harbor-studio/projects/platfolio/proposals/team-credits-draft": { header: "team-credits", sidebar: "team-proposals", footer: "team-credits" },
  "dashboard/teams/harbor-studio/projects/platfolio/priorities/team-credits-draft": { sidebar: "proposal-priorities" },
};

const hash = () => createHash("sha256");
const prelude = key => 'globalThis.reviewedMockupRegions ??= {};\n'
  + 'globalThis.reviewedMockupRegions[' + JSON.stringify(key) + '] = ';

export function recipeText(key, entries) {
  const lines = Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)).map(([id, variants]) =>
    "  " + JSON.stringify(id) + ": " + JSON.stringify(variants));
  return prelude(key) + "{\n" + lines.join(",\n") + "\n};\n";
}

function rgba(bytes) {
  return sharp(bytes, { failOn: "error" }).rotate().toColourspace("srgb").ensureAlpha();
}

function crop(image, [left, top, width, height]) {
  return image.clone().extract({ left, top, width, height });
}

function fingerprint(kind, [x, y, width, height], pixels, stride) {
  const digest = hash().update(kind + ":" + width + "x" + height + ":");
  for (let line = y; line < y + height; line++) {
    const start = (line * stride + x) * 4;
    digest.update(pixels.subarray(start, start + width * 4));
  }
  return digest.digest("hex");
}

export async function readRecipes(root) {
  const recipes = new Map();
  const files = await readdir(resolve(root, "regions"), { recursive: true });
  for (const file of files.filter(path => path.endsWith("/reviewed.js")).sort()) {
    const key = file.slice(0, -"/reviewed.js".length);
    const prefix = prelude(key);
    const text = await readFile(resolve(root, "regions", file), "utf8");
    if (!text.startsWith(prefix) || !text.endsWith(";\n")) throw new Error("Invalid region recipe " + file);
    recipes.set(key, JSON.parse(text.slice(prefix.length, -2)));
  }
  return recipes;
}

function regionName(group, id) {
  const { kind, variant, route, state, part } = group[0];
  for (const item of group) {
    const directory = dirname(item.path);
    const base = directory === "." ? "" : directory;
    const name = sharedExamples[base]?.[kind];
    if (name) return `regions/${kind}/all/${name}/${item.variant}.webp`;
  }
  if (group.length > 1) {
    const scope = group.every(item => item.route === route) ? route : "all";
    return `regions/${kind}/${scope}/shared/${id.slice(0, 20)}.webp`;
  }
  const stateName = state.length <= 90 ? state : state.slice(0, 73) + "-" + state.slice(-8);
  const name = part ? variant + "-" + (part + 1) : variant;
  return `regions/${kind}/${route}/${stateName}/${name}.webp`;
}

async function batches(items, operation) {
  for (let index = 0; index < items.length; index += 12) {
    await Promise.all(items.slice(index, index + 12).map(operation));
  }
}

export async function importRegionSources(root, captures) {
  const fingerprints = new Map();
  await batches(captures, async capture => {
    const { data, info } = await rgba(await readFile(resolve(root, capture.path))).raw().toBuffer({ resolveWithObject: true });
    for (const [kind, rects] of Object.entries(capture.crops)) {
      for (const [part, rect] of rects.entries()) {
        const id = fingerprint(kind, rect, data, info.width);
        const entries = fingerprints.get(id) ?? [];
        entries.push({ ...capture, kind, part, rect });
        fingerprints.set(id, entries);
      }
    }
  });

  const recipes = new Map();
  const assets = new Map();
  const groups = [...fingerprints].sort(([a], [b]) => a.localeCompare(b));
  for (const [id, entries] of groups) {
    entries.sort((a, b) => a.path.localeCompare(b.path));
    const file = regionName(entries, id);
    if (assets.has(file)) throw new Error("Conflicting component name " + file);
    assets.set(file, { ...entries[0], fingerprint: id });
    for (const { kind, route, state, variant, part, rect } of entries) {
      const key = kind + "/" + route;
      const states = recipes.get(key) ?? {};
      const variants = states[state] ??= {};
      (variants[variant] ??= [])[part] = [...rect, file];
      recipes.set(key, states);
    }
  }

  const sources = Map.groupBy(assets, ([, entry]) => entry.path);
  await batches([...sources], async ([path, entries]) => {
    const { data, info } = await rgba(await readFile(resolve(root, path))).raw().toBuffer({ resolveWithObject: true });
    const image = sharp(data, { raw: info });
    for (const [file, entry] of entries) {
      const target = resolve(root, file);
      await mkdir(dirname(target), { recursive: true });
      try {
        const existing = await readFile(target);
        const { data, info } = await rgba(existing).raw().toBuffer({ resolveWithObject: true });
        if (fingerprint(entry.kind, [0, 0, info.width, info.height], data, info.width) !== entry.fingerprint) {
          throw new Error("An existing region asset differs from the unfinished import: " + file);
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const pixels = await crop(image, entry.rect).webp({ lossless: true, effort: 0 }).toBuffer();
        await writeFile(target, pixels, { flag: "wx" });
      }
    }
  });

  for (const [key, entries] of recipes) {
    const target = resolve(root, "regions", key, "reviewed.js");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, recipeText(key, entries));
  }
  console.log(assets.size + " independent region assets · " + groups.filter(([, entries]) => entries.length > 1).length + " reused components");
  return recipes;
}

export async function validateRegionAssets(root, placements) {
  const sizes = new Map();
  for (const [kind, [, , width, height, path]] of placements) {
    const segments = typeof path === "string" ? path.split("/") : [];
    if (segments[0] !== "regions" || segments[1] !== kind || segments.length < 4
      || segments.some(segment => !/^[a-z0-9-]+(?:\.(?:avif|webp|png))?$/.test(segment))) {
      throw new Error("Expected an independent " + kind + " asset, found " + path);
    }
    const expected = sizes.get(path);
    if (expected && (expected.width !== width || expected.height !== height)) throw new Error("Inconsistent placement for " + path);
    sizes.set(path, { width, height });
  }
  await batches([...sizes], async ([path, expected]) => {
    const { width, height } = await sharp(resolve(root, path)).metadata();
    if (width !== expected.width || height !== expected.height) throw new Error("Wrong region asset dimensions: " + path);
  });
  for (const file of await readdir(resolve(root, "regions"), { recursive: true })) {
    if (/\.(?:avif|webp|png)$/.test(file) && !sizes.has("regions/" + file)) throw new Error("Unreferenced region asset: " + file);
  }
  return sizes.size;
}
