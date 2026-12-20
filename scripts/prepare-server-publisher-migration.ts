import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderNativePublisherMigration } from '../integrations/server/runner/packaging/render-native-publisher-migration.ts';

const [release, version, issuer, previousPublisher, output] = process.argv.slice(2);
if (!release || !version || !issuer || !previousPublisher || !output) {
  throw new Error('Pass the signed native release directory, release version, issuer API, previous public key file, and output path');
}
const [descriptor, previous, replacement] = await Promise.all([
  readFile(join(release, 'server-native-distribution.json'), 'utf8'),
  readFile(previousPublisher, 'utf8'),
  readFile(join(release, 'server-native-publisher.txt'), 'utf8'),
]);
await writeFile(output, await renderNativePublisherMigration(JSON.parse(descriptor), version, issuer, previous.trim(), replacement.trim()),
  { flag: 'wx', mode: 0o644 });
