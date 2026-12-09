import { createHash } from 'node:crypto';

export async function readCatalogRecipe(repository: string, sourceCommit: string, path: string, expected: string, request: typeof fetch) {
  const url = `https://raw.githubusercontent.com/${repository}/${sourceCommit}/${path}`;
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) throw new Error('The pinned publication recipe could not be read');
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 131072) throw new Error('The pinned publication recipe is too large');
      hash.update(value);
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel(); }
  if (hash.digest('hex') !== expected) throw new Error('The pinned publication recipe has changed');
  return Buffer.concat(chunks).toString('utf8');
}
