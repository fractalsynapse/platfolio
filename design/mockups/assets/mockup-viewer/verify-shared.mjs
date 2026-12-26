import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { readRecipes } from "./region-sources.mjs";
import { comparisonImages, pixelDiff, pixels, writeReport } from "./visual.mjs";

const entry = new URL("../../viewer.html", import.meta.url);
const root = fileURLToPath(new URL(".", entry));
const { reviewedMockupIndex: { screens } } = runInNewContext(
  await readFile(new URL("./reviewed-index.js", import.meta.url), "utf8") + "\nglobalThis",
);
const recipes = await readRecipes(root);
const byKind = new Map();
for (const [key, states] of recipes) {
  const [kind, route] = key.split("/");
  const occurrences = byKind.get(kind) ?? new Map();
  byKind.set(kind, occurrences);
  for (const [id, variants] of Object.entries(states)) {
    for (const [variant, regions] of Object.entries(variants)) {
      for (const [x, y, width, height, path] of regions) {
        const matches = occurrences.get(path) ?? [];
        matches.push({ route, id, variant, x, y, width, height });
        occurrences.set(path, matches);
      }
    }
  }
}

async function alteredRegion(path) {
  const { data, info } = await sharp(resolve(root, path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (info.width * 2 + 2) * 4;
  data.set([255, 0, 220, 255], pixel);
  return sharp(data, { raw: info }).webp({ lossless: true }).toBuffer();
}

async function capture(browser, { id, variant }, proof) {
  const [, , , variants] = screens[id];
  const [, width, height] = variants[variant];
  const page = await browser.newPage({ viewport: { width, height: Math.min(height, 900) } });
  try {
    if (proof) await page.route(new URL(proof.path, entry).href, route =>
      route.fulfill({ body: proof.bytes, contentType: "image/webp" }));
    const imageRequests = [];
    page.on("request", request => {
      if (request.resourceType() === "image") imageRequests.push(request.url());
    });
    const url = new URL(entry);
    url.search = new URLSearchParams({ capture: "1", native: "1", variant }).toString();
    url.hash = "reviewed/" + id;
    await page.goto(url.href);
    const frame = page.locator('#product[data-state="reviewed/' + id + '"] canvas');
    const image = await pixels(await frame.screenshot({ scale: "css" }));
    assert.ok(imageRequests.length, "Expected independent image requests");
    assert.ok(imageRequests.every(path => path.startsWith(new URL("regions/", entry).href)),
      "The viewer requested a full-page baseline");
    return image;
  } finally {
    await page.close();
  }
}

function example(kind) {
  const entries = [...byKind.get(kind)];
  const choices = entries.filter(([, matches]) => new Set(matches.map(match => match.id)).size > 1
    && (kind !== "sidebar" || matches[0].width === 224 && matches[0].height === 216));
  choices.sort(([, a], [, b]) => new Set(b.map(match => match.route)).size - new Set(a.map(match => match.route)).size
    || b.length - a.length);
  assert.ok(choices.length, "No reused " + kind + " assets");
  const [path, matches] = choices[0];
  const [first] = matches;
  const second = matches.find(match => match.route !== first.route) ?? matches.find(match => match.id !== first.id);
  const control = entries.filter(([other]) => other !== path).flatMap(([, matches]) => matches)
    .find(match => match.variant === first.variant && !matches.some(use => use.id === match.id && use.variant === match.variant));
  assert.ok(control, "Expected a " + kind + " control screen");
  return { path, uses: [first, second], control };
}

const browser = await chromium.launch();
const sections = [];
const failures = [];
try {
  for (const kind of ["header", "footer", "sidebar"]) {
    const { path, uses, control } = example(kind);
    const bytes = await alteredRegion(path);
    let rows = "";
    for (const view of [...uses, control]) {
      const before = await capture(browser, view);
      const after = await capture(browser, view, { path, bytes });
      const result = pixelDiff(before, after, { highlight: true });
      const expected = view === control ? null : [view.x + 2, view.y + 2, view.x + 3, view.y + 3];
      const label = screens[view.id][1] + " · " + view.variant;
      if (JSON.stringify(result.bounds) !== JSON.stringify(expected) || result.count !== (expected ? 1 : 0)) {
        failures.push(kind + " · " + label + " had " + result.count + " changed pixels at " + result.bounds);
      }
      rows += "<details><summary>" + label.replaceAll("&", "&amp;").replaceAll("<", "&lt;") + " · "
        + result.count + " changed pixels</summary>"
        + (result.count ? await comparisonImages(before, after, result.overlay) : "") + "</details>";
    }
    sections.push("<section><h2>" + kind + "</h2><p>" + path + "</p>" + rows + "</section>");
  }
} finally {
  await browser.close();
}
await writeReport(resolve("test-results/mockup-viewer/shared-regions.html"), "Platfolio shared region comparison",
  "One-pixel changes to shared header, footer and sidebar assets across six dependent frames and three controls.", sections, failures);
