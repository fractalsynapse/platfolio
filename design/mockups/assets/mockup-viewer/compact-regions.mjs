import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { readRecipes, recipeText } from "./region-sources.mjs";

if (!process.argv.includes("--apply")) throw new Error("Pass --apply to replace the region artwork and update its placements.");
const root = fileURLToPath(new URL("../..", import.meta.url));
const output = resolve(root, "../../../test-results");
const artKinds = new Set(["header", "footer", "sidebar"]);
const largeKinds = new Set(["page", "dock", "scope"]);
const sidebarRoutes = new Set(["sidebar/team-proposals", "sidebar/team-proposal-priorities"]);
const hash = value => createHash("sha256").update(value).digest("hex").slice(0, 20);
await mkdir(output, { recursive: true });
const staging = await mkdtemp(resolve(output, "compact-mockups-"));
const staged = new Set();

async function save(path, bytes) {
  const target = resolve(staging, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
  staged.add(path);
}

function bytes(path) {
  return readFile(resolve(staged.has(path) ? staging : root, path));
}

async function batch(values, operation) {
  for (let start = 0; start < values.length; start += 8) {
    await Promise.all(values.slice(start, start + 8).map(operation));
  }
}

function inventory(recipes) {
  const files = new Map();
  for (const [key, states] of recipes) {
    const kind = key.split("/")[0];
    for (const variants of Object.values(states)) for (const [variant, rects] of Object.entries(variants)) {
      for (const [, , width, height, path] of rects) {
        const item = files.get(path) ?? { kind, width, height, uses: 0, variants: new Set() };
        item.uses++;
        item.variants.add(variant);
        files.set(path, item);
      }
    }
  }
  return files;
}

async function separateTeamMenus(recipes) {
  const replacements = new Map();
  for (const [key, states] of recipes) {
    if (!sidebarRoutes.has(key)) continue;
    for (const variants of Object.values(states)) for (const [variant, rects] of Object.entries(variants)) {
      if (rects.length !== 1) continue;
      variants[variant] = (await Promise.all(rects.map(async rect => {
        const [x, y, width, height, path] = rect;
        if (width !== 356 || height <= 450) return [rect];
        if (!replacements.has(path)) {
          const source = sharp(await bytes(path));
          // Keep the changing page-side edge and rail height out of the menu artwork.
          const boxes = [[0, 0, 356, 10], [0, 10, 108, 216], [108, 10, 224, 216],
            [332, 10, 24, 216], [0, 226, 356, height - 226]];
          const layers = await Promise.all(boxes.map(async ([left, top, width, height], part) => {
            const layer = path.slice(0, -extname(path).length) + "-part-" + (part + 1) + ".webp";
            await save(layer, await source.clone().extract({ left, top, width, height })
              .webp({ lossless: true, effort: 3 }).toBuffer());
            return [left, top, width, height, layer];
          }));
          replacements.set(path, layers);
        }
        return replacements.get(path).map(([left, top, width, height, layer]) => [x + left, y + top, width, height, layer]);
      }))).flat();
    }
  }
  return replacements.size;
}

async function rgba(input) {
  return sharp(input).toColourspace("srgb").ensureAlpha().raw().toBuffer();
}

function measure(before, after, { max, average, strong }) {
  if (before.length !== after.length) return;
  let sum = 0;
  let count = 0;
  let peak = 0;
  const limit = before.length * strong;
  for (let index = 0; index < before.length; index++) {
    const delta = Math.abs(before[index] - after[index]);
    if (delta > max || (index % 4 === 3 && delta)) return;
    if (delta > 8 && ++count > limit) return;
    sum += delta;
    peak = Math.max(peak, delta);
  }
  const mean = sum / before.length;
  if (mean <= average) return { mean, peak, strong: count / before.length };
}

function signature(pixels, width, height) {
  const samples = Buffer.alloc(16 * 8 * 3);
  let next = 0;
  for (let row = 0; row < 8; row++) for (let column = 0; column < 16; column++) {
    const x = Math.floor((column + .5) * width / 16);
    const y = Math.floor((row + .5) * height / 8);
    const start = (y * width + x) * 4;
    for (let channel = 0; channel < 3; channel++) samples[next++] = pixels[start + channel];
  }
  return samples;
}

function similarSignatures(left, right) {
  let distance = 0;
  for (let index = 0; index < left.length; index++) distance += Math.abs(left[index] - right[index]);
  return distance <= left.length * 1.6;
}

function priority(path) {
  return path.includes("/all/") && !path.includes("/all/shared/") ? 2 : path.includes("/all/") ? 1 : 0;
}

async function shareChrome(files, replacements) {
  const primary = [...files].filter(([, art]) => artKinds.has(art.kind));
  const families = Map.groupBy(primary, ([, art]) => [art.kind, art.width, art.height].join("/"));
  const merged = { header: 0, footer: 0, sidebar: 0 };
  for (const family of families.values()) {
    if (family.length < 2) continue;
    family.sort(([a, av], [b, bv]) => priority(b) - priority(a) || bv.uses - av.uses || a.localeCompare(b));
    const groups = [];
    for (const [path, item] of family) {
      const pixels = await rgba(await bytes(path));
      const samples = signature(pixels, item.width, item.height);
      const group = groups.find(candidate =>
        [...item.variants].some(variant => candidate.variants.has(variant))
        && similarSignatures(samples, candidate.samples)
        && measure(candidate.pixels, pixels, { max: 24, average: .32, strong: .0015 }));
      if (group) group.paths.push(path);
      else groups.push({ ...item, pixels, samples, paths: [path] });
    }
    for (const group of groups) {
      if (group.paths.length === 1) continue;
      const [first] = group.paths;
      const canonical = first.includes("/all/") ? first : `regions/${group.kind}/all/consolidated/${hash(first)}${extname(first)}`;
      if (canonical !== first) await save(canonical, await bytes(first));
      for (const path of group.paths) if (path !== canonical) replacements.set(path, canonical);
      merged[group.kind] += group.paths.length - 1;
    }
  }
  return merged;
}

async function encodePanels(files, replacements) {
  const candidates = [...files].filter(([path, art]) => largeKinds.has(art.kind) && path.endsWith(".webp"));
  const stats = { reencoded: 0, mean: 0, peak: 0 };
  await batch(candidates, async ([path]) => {
    const input = await bytes(path);
    if (input.length < 4096) return;
    const before = await rgba(input);
    for (const quality of [90, 94]) {
      const output = await sharp(input).avif({ quality, effort: 1, chromaSubsampling: "4:4:4" }).toBuffer();
      if (output.length >= input.length * .84) continue;
      const error = measure(before, await rgba(output), { max: 48, average: .65, strong: .008 });
      if (!error) continue;
      const target = path.replace(/\.webp$/, ".avif");
      await save(target, output);
      replacements.set(path, target);
      stats.reencoded++;
      stats.mean = Math.max(stats.mean, error.mean);
      stats.peak = Math.max(stats.peak, error.peak);
      return;
    }
  });
  return stats;
}

async function totalBytes(paths) {
  let total = 0;
  await batch([...paths], async path => {
    const { size } = await stat(resolve(staged.has(path) ? staging : root, path));
    total += size;
  });
  return total;
}

try {
  const recipes = await readRecipes(root);
  const original = inventory(recipes);
  const beforeBytes = await totalBytes(original.keys());
  const splitSidebars = await separateTeamMenus(recipes);
  const files = inventory(recipes);
  const replacements = new Map();
  const consolidated = await shareChrome(files, replacements);
  const encoding = await encodePanels(files, replacements);

  for (const states of recipes.values()) for (const variants of Object.values(states)) {
    for (const rects of Object.values(variants)) for (const rect of rects) {
      rect[4] = replacements.get(rect[4]) ?? rect[4];
    }
  }
  const final = inventory(recipes);
  const afterBytes = await totalBytes(final.keys());
  if (afterBytes >= beforeBytes) throw new Error("No storage savings. Existing assets were left in place.");
  for (const path of staged) {
    if (!final.has(path)) continue;
    const destination = resolve(root, path);
    await mkdir(dirname(destination), { recursive: true });
    await rename(resolve(staging, path), destination);
  }
  for (const [key, states] of recipes) {
    const path = "regions/" + key + "/reviewed.js";
    await save(path, recipeText(key, states));
    await rename(resolve(staging, path), resolve(root, path));
  }
  for (const path of original.keys()) if (!final.has(path)) await unlink(resolve(root, path));
  console.log(JSON.stringify({ beforeBytes, afterBytes, splitSidebars, consolidated, encoding }, null, 2));
} finally {
  await rm(staging, { recursive: true, force: true });
}
