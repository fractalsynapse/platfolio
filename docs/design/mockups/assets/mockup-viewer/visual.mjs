import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import sharp from "sharp";

export async function pixels(input) {
  const { data, info } = await sharp(input).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function canvas(width, height) {
  return { data: Buffer.alloc(width * height * 4), width, height };
}

function paste(target, source, x, y) {
  for (let row = 0; row < source.height; row++) {
    source.data.copy(target.data, ((row + y) * target.width + x) * 4, row * source.width * 4, (row + 1) * source.width * 4);
  }
}

function png(image) {
  return sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toBuffer();
}

export function pixelDiff(before, after, { highlight = false } = {}) {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const expected = canvas(width, height);
  const actual = canvas(width, height);
  paste(expected, before, 0, 0);
  paste(actual, after, 0, 0);
  const overlay = highlight ? canvas(width, height) : null;
  let count = 0;
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const changed = expected.data.readUInt32LE(i) !== actual.data.readUInt32LE(i);
      if (changed) {
        count++;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      }
      if (overlay) {
        overlay.data[i] = changed ? 204 : Math.round((actual.data[i] + 335) / 3);
        overlay.data[i + 1] = changed ? 36 : Math.round((actual.data[i + 1] + 335) / 3);
        overlay.data[i + 2] = changed ? 82 : Math.round((actual.data[i + 2] + 335) / 3);
        overlay.data[i + 3] = 255;
      }
    }
  }
  return { count, bounds: count ? [left, top, right, bottom] : null, overlay };
}

const html = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

export async function comparisonImages(before, after, overlay) {
  const pictures = [];
  for (const [title, image] of [["Reference", before], ["Current render", after], ["Changed pixels", overlay]]) {
    pictures.push('<figure><figcaption>' + title + '</figcaption><img alt="' + title + '" loading="lazy" src="data:image/png;base64,' +
      (await png(image)).toString("base64") + '"></figure>');
  }
  return '<div class="images">' + pictures.join("") + "</div>";
}

export async function writeReport(path, title, message, sections, failures) {
  await mkdir(dirname(path), { recursive: true });
  const issues = failures.length ? "<ul>" + failures.map(item => "<li>" + html(item) + "</li>").join("") + "</ul>" : "";
  await writeFile(path, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${html(title)}</title><style>body{margin:32px auto;padding:0 18px;max-width:1420px;background:#f4f6fb;color:#172238;font:16px/1.5 system-ui}
    details{margin:7px 0;background:white;border:1px solid #d5ddeb;border-radius:8px;padding:9px 13px}
    summary{cursor:pointer;font-weight:630}.images{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:12px}
    figure{margin:0;overflow:auto;max-height:520px}figcaption{position:sticky;top:0;background:white}img{display:block;width:100%;height:auto}
    body:has(#actual-size:checked) img{width:auto;max-width:none}</style>
    <h1>${html(title)}</h1><p><strong>${failures.length ? "Check failed" : "Check passed"}</strong> · ${html(message)}</p>
    <label><input id="actual-size" type="checkbox"> Show images at actual size</label>${issues}${sections.join("")}</html>`);
  console.log(message + " Report at " + path);
  if (failures.length) throw new Error(failures.join("\n"));
}

export async function launchVisualBrowser() {
  try {
    return await chromium.launch();
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("Executable doesn't exist at")) throw error;
    return chromium.launch({ channel: "chrome" });
  }
}
