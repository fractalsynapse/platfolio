import { createHash } from 'node:crypto';
import { strToU8, unzipSync, zipSync } from 'fflate';

const requiredFiles = ['.env.example', 'README.md', 'backup.json', 'compose.pinned.yaml', 'compose.yaml',
  'dns.json', 'hosting.json', 'inputs.json', 'release.json'] as const;
const manifestName = 'SHA256SUMS';
const allowedFiles = new Set<string>([...requiredFiles, 'publisher-hosting.yaml', manifestName]);
const archiveTime = new Date(1980, 0, 1);
type HandoverFiles = Record<typeof requiredFiles[number], string> & { 'publisher-hosting.yaml'?: string };

export const handoverSha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function checksumManifest(files: Record<string, Uint8Array>, names: string[]) {
  return strToU8(names.map((name) => `${handoverSha256(files[name]!)}  ${name}\n`).join(''));
}

export function createAppHandoverArchive(contents: HandoverFiles) {
  const entries = Object.entries(contents).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const encoded = Object.fromEntries(entries.map(([name, text]) => [name, strToU8(text)]));
  const files = Object.keys(encoded);
  const archive = zipSync({ ...encoded, [manifestName]: checksumManifest(encoded, files) }, { level: 1, mtime: archiveTime });
  return { archive, digest: 'sha256:' + handoverSha256(archive), files };
}

export function verifyAppHandoverArchive(archive: Uint8Array, approvedDigest: string) {
  if ('sha256:' + handoverSha256(archive) !== approvedDigest) {
    throw new Error('The ZIP does not match the approved package digest. Download the exact reviewed package again.');
  }
  const names = new Set<string>();
  const files = unzipSync(archive, { filter: ({ name }) => {
    if (!allowedFiles.has(name) || names.has(name)) throw new Error('The handover ZIP includes an unexpected or repeated file.');
    names.add(name);
    return true;
  } });
  const manifest = files[manifestName];
  if (!manifest || requiredFiles.some((name) => !Object.hasOwn(files, name))) {
    throw new Error('The handover ZIP is missing required files.');
  }
  const listed = [...names].filter((name) => name !== manifestName).sort();
  if (!Buffer.from(manifest).equals(checksumManifest(files, listed))) {
    throw new Error('The handover file checksums do not match. Request a new package from the workspace owner.');
  }
  return files;
}
