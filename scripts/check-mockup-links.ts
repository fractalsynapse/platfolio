import { readFile } from 'node:fs/promises';
import path from 'node:path';

const directory = 'docs/design/mockups/';
const documents = ['docs/design-index.md', directory + 'README.md'];

export async function checkMockupLinks(root: string, tracked: readonly string[], linkPattern: RegExp) {
  // Region artwork is checked against its placement recipes by mockups:verify.
  const assets = tracked.filter((file) => file.startsWith(directory) && !file.startsWith(directory + 'regions/')
    && /\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(file));
  if (!assets.length) return { count: 0, problems: [] };
  const results = await Promise.all(documents.map(async (document) => {
    const markdown = await readFile(path.join(root, document), 'utf8').catch(() => '');
    const targets = new Set(Array.from(markdown.matchAll(linkPattern), (match) => {
      const link = match[1];
      if (!link) return undefined;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(document), link));
      const capture = match[2];
      if (target !== directory + 'viewer.html' || !capture?.startsWith('#capture/')) return target;
      try {
        return path.posix.normalize(directory + decodeURIComponent(capture.slice('#capture/'.length)));
      } catch {
        return undefined;
      }
    }));
    return assets.filter((file) => !targets.has(file)).map((file) => document + ': link to ' + file);
  }));
  return { count: assets.length, problems: results.flat() };
}
