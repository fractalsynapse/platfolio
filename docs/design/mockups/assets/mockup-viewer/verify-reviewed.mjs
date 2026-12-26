import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { chromium } from "@playwright/test";
import { comparisonImages, pixelDiff, pixels, writeReport } from "./visual.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fingerprintPath = resolve(here, "reviewed-visual-diffs.json");
const record = process.argv.includes("--record-compaction");
const add = process.argv.includes("--record-additional-frames");
assert.ok(!(record && add), "Choose either a compaction review or additional frames");
const expected = record ? {} : JSON.parse(await readFile(fingerprintPath, "utf8"));
const observed = {};
const context = {};
runInNewContext(await readFile(resolve(here, "reviewed-index.js"), "utf8"), context);
const { screens, journeys, bookmarks } = context.reviewedMockupIndex;
const samples = [
  "light.webp", "dashboard/light.webp", "dashboard/teams/fractalsynapse/light.webp",
  "dashboard/first-sign-in/light.webp", "dashboard/invited/light.webp",
  "dashboard/private-workspace/light.webp", "dashboard/workspace-switcher/light.webp",
  "marketplace/light.webp", "proposals/light.webp", "proposals/guided-custom-domains/light.webp",
  "dashboard/changes/promote-field-notes-022/light.webp", "dashboard/operations/promote-field-notes-022/light.webp",
  "dashboard/teams/fractalsynapse/feedback/spoke/closed/light.webp",
  "dashboard/teams/fractalsynapse/feedback/spoke/screenshot/light.webp",
  "dashboard/operations/export-workbench-staging/registry-handover/light.png",
  "dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/ready/light.webp",
  "dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects/light.webp",
  "embed/support/platfolio/submit/light.webp",
  "embed/support/platfolio/submit/team-credits-draft/light.webp",
  "embed/support/starter-web/submit/team-credits-draft/light.webp",
  "dashboard/teams/harbor-studio/projects/platfolio/proposals/team-credits-draft/light.webp",
  "dashboard/teams/harbor-studio/projects/platfolio/priorities/team-credits-draft/light.webp",
  "dashboard/teams/harbor-studio/development/team-credits-draft/light.webp",
];
const selected = samples.map(asset => {
  const match = Object.entries(screens).find(([, entry]) => Object.values(entry[3]).some(([path]) => path === asset));
  assert.ok(match, "Unindexed visual sample " + asset);
  return match;
});
const browser = await chromium.launch();
const failures = [];
const sections = [];
const summaries = [];
let count = 0;

const fingerprint = ({ data, width, height }) => createHash("sha256").update(width + "x" + height + ":").update(data).digest("hex");
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function compactionError(reference, actual) {
  if (reference.width !== actual.width || reference.height !== actual.height) return "Changed dimensions";
  let error = 0;
  let strong = 0;
  for (let index = 0; index < reference.data.length; index++) {
    const delta = Math.abs(reference.data[index] - actual.data[index]);
    if (delta > 52 || (index % 4 === 3 && delta)) return "Color or alpha change exceeds compaction tolerance";
    error += delta;
    if (delta > 8) strong++;
  }
  if (error / reference.data.length > .7 || strong / reference.data.length > .01) return "Aggregate color change exceeds compaction tolerance";
}

async function compareFrame(frame, source, label) {
  const composed = await pixels(await frame.screenshot({ animations: "disabled", scale: "css" }));
  await frame.evaluate(async (canvas, src) => {
    const original = new Image(canvas.width, canvas.height);
    original.src = src;
    await original.decode();
    original.className = canvas.className;
    original.toggleAttribute("data-native", canvas.hasAttribute("data-native"));
    canvas.replaceWith(original);
  }, source);
  const original = await pixels(await frame.screenshot({ animations: "disabled", scale: "css" }));
  const result = pixelDiff(original, composed, { highlight: true });
  const asset = decodeURIComponent(source.slice(new URL("../../", import.meta.url).href.length));
  const key = asset + " @ " + original.width;
  const current = { original: fingerprint(original), rendered: fingerprint(composed), pixels: result.count };
  const previous = expected[key];
  if (result.count) observed[key] = current;
  const problem = previous ? JSON.stringify(previous) !== JSON.stringify(current) && "Render or original differs from the recorded visual comparison"
    : record || add ? compactionError(original, composed)
      : result.count && "Unrecorded visual difference";
  if (problem) failures.push(label + " — " + problem + " (" + result.count + " changed pixels)");
  summaries.push("<li>" + escape(label) + " · " + result.count.toLocaleString("en-US") + " pixels differ from the original</li>");
  if (problem || (result.count && sections.length < 4)) {
    sections.push("<details><summary>" + escape(label) + "</summary>"
      + await comparisonImages(original, composed, result.overlay) + "</details>");
  }
  count++;
}

try {
  for (const [id, [, title, , variants]] of selected) {
    for (const [variant, [asset, width, height]] of Object.entries(variants)) {
      const dark = variant.endsWith("dark");
      const url = new URL("../../viewer.html", import.meta.url);
      url.searchParams.set("capture", "1");
      url.searchParams.set("native", "1");
      url.searchParams.set("variant", variant);
      url.searchParams.set("theme", dark ? "dark" : "light");
      url.hash = "reviewed/" + id;
      const page = await browser.newPage({ viewport: { width, height: Math.min(height, 1050) },
        colorScheme: dark ? "dark" : "light", deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        await page.goto(url.href);
        const frame = page.locator("#product[data-capture-variant=" + variant + "] .reviewed-frame");
        await frame.waitFor();
        const label = title + " · " + variant;
        await compareFrame(frame, new URL(asset, url).href, label);
        assert.deepEqual(errors, [], label);
      } finally {
        await page.close();
      }
    }
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = new URL("../../viewer.html", import.meta.url);
  url.hash = "capture/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/light.webp";
  await page.goto(url.href);
  const review = page.locator("#review-controls");
  const scope = review.getByLabel("Workflow", { exact: true });
  const expand = page.getByRole("button", { name: "Expand", exact: true });
  const expandReview = async () => {
    if (await expand.isVisible()) await expand.click();
  };
  await page.locator(".reviewed-frame").waitFor();
  assert.equal(await scope.inputValue(), "reviewed-workflow/91-submit-clarify-and-follow-feedback");
  assert.ok(await expand.isVisible(), "Direct screen links should open collapsed");
  await expandReview();
  assert.equal(await review.getByLabel("Region", { exact: true }).count(), 0);
  const auditPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const auditUrl = new URL(url);
  auditUrl.searchParams.set("capture", "1");
  auditUrl.searchParams.set("region", "dock");
  await auditPage.goto(auditUrl.href);
  const canvas = auditPage.locator('.reviewed-frame[data-region="dock"]');
  const isolated = await pixels(await canvas.screenshot({ scale: "css" }));
  const chrome = await auditPage.locator("body").evaluate(node => getComputedStyle(node).backgroundColor.match(/\d+/g).map(Number));
  const interior = (isolated.width * 20 + 8) * 4;
  assert.deepEqual([...isolated.data.subarray(interior, interior + 3)], chrome);
  await review.getByLabel("Theme", { exact: true }).selectOption("dark");
  await review.getByLabel("Viewport", { exact: true }).selectOption("compact");
  await page.locator("#product[data-capture-variant=compact-dark]").waitFor();
  assert.deepEqual(await scope.locator("option").evaluateAll(options =>
    options.map(option => option.value)), Object.keys(journeys).map(anchor => "reviewed-workflow/" + anchor));
  const workflowNumbers = (await scope.locator("option").allTextContents()).map(title =>
    title.split(" ")[0].split(".").map(Number));
  assert.deepEqual(workflowNumbers, workflowNumbers.toSorted(([major, minor], [nextMajor, nextMinor]) =>
    major - nextMajor || minor - nextMinor));
  const picker = review.getByLabel("Screen", { exact: true });
  auditUrl.searchParams.set("region", "header");
  for (const [source, expectedRegion] of [
    ["embed/support/platfolio/submit/team-credits-draft/compact-dark.webp", "header"],
    ["embed/support/platfolio/submit/compact-light.webp", ""],
  ]) {
    auditUrl.hash = "capture/" + source;
    await auditPage.goto(auditUrl.href);
    const auditFrame = auditPage.locator('#product[data-capture-source="' + source + '"] canvas');
    assert.equal(await auditFrame.getAttribute("data-region"), expectedRegion);
  }
  await auditPage.close();
  await expandReview();
  await review.getByLabel("Theme", { exact: true }).selectOption("dark");
  const promotion = "reviewed-workflow/65-promote-the-verified-candidate-to-production";
  await scope.selectOption(promotion);
  await picker.locator("option[value^='" + promotion + "/']").first().waitFor({ state: "attached" });
  const labels = await picker.locator("option").allTextContents();
  assert.ok(labels.includes("Review exact-image production promotion"));
  assert.ok(!labels.includes("Review refund before handing off to Stripe"));
  assert.ok(!labels.includes("Resume the authorized production environment"));
  await review.getByRole("link", { name: "Workspace home", exact: true }).click();
  await page.locator('#product[data-capture-source="dashboard/compact-dark.webp"]').waitFor();
  assert.equal(await scope.inputValue(), "reviewed-workflow/14-create-join-and-switch-teams");
  assert.equal(await picker.locator('option:checked').textContent(), "Returning to the hub");
  await expandReview();
  await picker.selectOption({ label: "First sign-in with a pending invitation" });
  await page.locator('#product[data-capture-source="dashboard/invited/compact-dark.webp"]').waitFor();
  await page.reload();
  await page.locator('#product[data-capture-source="dashboard/invited/compact-dark.webp"]').waitFor();
  assert.equal(await scope.inputValue(), "reviewed-workflow/14-create-join-and-switch-teams");
  await expandReview();
  await review.getByLabel("Theme", { exact: true }).selectOption("light");
  await review.getByLabel("Viewport", { exact: true }).selectOption("auto");
  await review.getByRole("link", { name: "Public home", exact: true }).click();
  await page.locator('#product[data-capture-source="light.webp"]').waitFor();
  url.hash = "reviewed/assets-marketplace-identity-ffc46265";
  await page.goto(url.href);
  await page.locator('#product[data-capture-source="light.webp"]').waitFor();
  assert.equal(new URL(page.url()).hash, "#public-home");
  await review.getByLabel("Viewport", { exact: true }).selectOption("auto");
  await page.setViewportSize({ width: 768, height: 900 });
  url.hash = "capture/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/compact-dark.webp";
  await page.goto(url.href);
  await page.waitForSelector("#product[data-capture-variant=compact-dark]");
  const bounds = await page.locator(".reviewed-frame").boundingBox();
  assert.ok(Math.abs(bounds.x + bounds.width / 2 - 384) < 1, "Compact reviewed sources are centered");
  assert.equal(await review.getByLabel("Theme", { exact: true }).inputValue(), "dark");
  assert.equal(await review.getByLabel("Viewport", { exact: true }).inputValue(), "compact");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expandReview();
  await review.getByLabel("Viewport", { exact: true }).selectOption("auto");
  await review.getByLabel("Theme", { exact: true }).selectOption("light");
  await review.getByRole("link", { name: "Workspace home", exact: true }).click();
  const workspace = page.locator('#product[data-capture-source="dashboard/light.webp"] .reviewed-frame');
  assert.ok(Math.abs((await workspace.boundingBox()).width - 1280) < 1);
  await expandReview();
  await compareFrame(workspace, new URL("dashboard/light.webp", url).href, "Workspace home · 1280px viewer");
  const workspaceLink = page.url();
  for (const [anchor, [, ids]] of Object.entries(journeys)) {
    const path = "reviewed-workflow/" + anchor;
    await scope.selectOption(path);
    await picker.locator('option[value="' + path + "/" + ids[0] + '"]').waitFor({ state: "attached" });
    assert.deepEqual(await picker.locator("option:not([disabled])").evaluateAll(options => options.map(option => option.value)),
      Array.from(ids, id => path + "/" + id), anchor);
    assert.equal(page.url(), workspaceLink, anchor);
    assert.ok(await workspace.isVisible(), anchor);
  }
  for (const [name, journey] of [
    ["submit", "91-submit-clarify-and-follow-feedback"],
    ["ballot", "94-reserve-feedback-credits-and-vote-on-proposals"],
    ["billing-due", "93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition"],
  ]) {
    const path = "reviewed-workflow/" + journey;
    await expandReview();
    await scope.selectOption(path);
    await picker.selectOption(path + "/" + bookmarks[name]);
    await page.locator('#product[data-state="reviewed/' + bookmarks[name] + '"] canvas').waitFor();
  }
  const legacy = new URL("../../team-priority-credits-review.html#submit", import.meta.url);
  await page.goto(legacy.href);
  await page.locator('#product[data-state="reviewed/' + bookmarks.submit + '"] canvas').waitFor();
  assert.equal(new URL(page.url()).pathname, url.pathname);
  await page.close();
} finally {
  await browser.close();
}
const differences = Object.keys(observed);
if (!record) for (const key of Object.keys(expected)) {
  if (!Object.hasOwn(observed, key)) failures.push("Recorded visual difference is missing for " + key);
}
if ((record || add) && !failures.length) await writeFile(fingerprintPath, JSON.stringify(observed, null, 2) + "\n");
await writeReport(resolve("test-results/mockup-viewer/reviewed.html"), "Platfolio reviewed mockup comparison",
  count + " frames compared with their original files, including " + differences.length + " recorded compaction differences.",
  ["<details><summary>All comparison results</summary><ul>" + summaries.join("") + "</ul></details>", ...sections], failures);
