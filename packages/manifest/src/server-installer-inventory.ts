import { gunzipSync, gzipSync } from 'node:zlib';

const compressedPrefix = 'gzip:';
const railwayVariableLimit = 32_768;
const decodedInventoryLimit = 512 * 1024;

export function encodeStagingInstallerInventory(entries: readonly unknown[]) {
  const json = JSON.stringify(entries);
  if (Buffer.byteLength(json) <= railwayVariableLimit) return json;
  const compressed = compressedPrefix + gzipSync(json, { level: 9 }).toString('base64url');
  if (compressed.length > railwayVariableLimit) throw new Error('The compressed Server installer inventory exceeds the Railway variable limit.');
  return compressed;
}

export function parseInstallerInventory(text: string | undefined): unknown[] {
  if (!text) return [];
  return text.startsWith(compressedPrefix) ? parseCompressedInstallerInventory(text) : parseEntries(text);
}

export function parseCompressedInstallerInventory(text: string): unknown[] {
  const encoded = text.slice(compressedPrefix.length);
  if (!text.startsWith(compressedPrefix) || text.length > railwayVariableLimit || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Invalid compressed Server installer inventory.');
  }
  const json = gunzipSync(Buffer.from(encoded, 'base64url'), { maxOutputLength: decodedInventoryLimit }).toString('utf8');
  return parseEntries(json);
}

function parseEntries(json: string): unknown[] {
  const entries: unknown = JSON.parse(json);
  if (!Array.isArray(entries) || entries.length > 100) throw new Error('Configure at most 100 Server installer releases');
  return entries;
}
