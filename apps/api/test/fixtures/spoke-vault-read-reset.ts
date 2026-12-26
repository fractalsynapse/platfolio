import { writeFile } from 'node:fs/promises';

const request = globalThis.fetch;
const origin = process.env.PLATFOLIO_OPENBAO_URL;
const receipt = process.env.PLATFOLIO_TEST_VAULT_READ_INTERRUPTION;

if (origin && receipt) {
  const mounts = new URL('/v1/sys/mounts', origin).href;
  let interrupted = false;
  globalThis.fetch = async (input, init) => {
    if (!interrupted && String(input) === mounts && (init?.method ?? 'GET') === 'GET') {
      interrupted = true;
      await writeFile(receipt, 'interrupted', { mode: 0o600 });
      throw new TypeError('Fixture interrupted an OpenBao read', { cause: { code: 'ECONNRESET' } });
    }
    return request(input, init);
  };
}
