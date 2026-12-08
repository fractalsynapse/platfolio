import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { components } from '@platfolio/api-contract/product-types';
import { SpokeRecoveryPolicyEntrySchema, spokeRecoveryPolicySchema, type SpokeRecoveryPolicyEntry }
  from '../../contracts/src/spoke-recovery-policy.ts';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const revisionFile = (revision: number) => String(revision).padStart(12, '0') + '.json';
type Policy = components['schemas']['BackupPolicy'];

export function spokeRecoveryPolicies(directory: string, workspace: string) {
  async function read(name: string) {
    const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 8192) throw new Error('Invalid recovery policy record');
      const row = SpokeRecoveryPolicyEntrySchema.parse(JSON.parse(await file.readFile('utf8')));
      if (row.workspace !== workspace || revisionFile(row.revision) !== name) throw new Error('Recovery policy scope does not match');
      return row;
    } finally { await file.close(); }
  }

  async function records() {
    const custody = await lstat(directory);
    if (!custody.isDirectory() || custody.mode & 0o002) throw new Error('Use a dedicated policy directory with restricted writes');
    return (await readdir(directory)).filter((name) => /^\d{12}\.json$/.test(name)).sort().reverse();
  }
  const etag = (row?: SpokeRecoveryPolicyEntry) => `"recovery-policy-${row?.revision ?? 0}"`;

  return {
    etag,
    async current() {
      const [latest] = await records();
      return latest ? read(latest) : undefined;
    },
    async read(id: string) {
      for (const name of await records()) {
        const row = await read(name);
        if (row.id === id) return row;
      }
    },
    async save(actorId: string, input: Policy, requestKey: string, expected: string, beforeSave: () => Promise<boolean>) {
      const parsed = spokeRecoveryPolicySchema.safeParse(input);
      if (!parsed.success) return { status: 422, reason: 'Choose owner recovery storage, supported cadence and retention, and manage application backups separately.' } as const;
      const names = await records();
      const requestKeyDigest = digest([actorId, requestKey]);
      const requestDigest = digest([parsed.data, expected]);
      for (const name of names) {
        const row = await read(name);
        if (row.requestKeyDigest === requestKeyDigest) return row.requestDigest === requestDigest ? { row }
          : { status: 409, reason: 'This request key was used for a different backup policy.' } as const;
      }
      const current = names[0] ? await read(names[0]) : undefined;
      if (etag(current) !== expected) return { status: 412, reason: 'The backup policy changed. Reload the settings and try again.' } as const;
      if (parsed.data.enabled && !await beforeSave()) {
        return { status: 422, reason: 'Verify the owner recovery storage before enabling the schedule.' } as const;
      }
      const row = SpokeRecoveryPolicyEntrySchema.parse({ workspace, actorId, id: randomUUID(), revision: (current?.revision ?? 0) + 1,
        requestKeyDigest, requestDigest, policy: parsed.data, savedAt: new Date().toISOString() });
      const partial = join(directory, '.policy-' + row.id);
      const filename = revisionFile(row.revision);
      try {
        const file = await open(partial, 'wx', 0o640);
        try { await file.writeFile(JSON.stringify(row) + '\n'); await file.sync(); } finally { await file.close(); }
        try { await link(partial, join(directory, filename)); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
          const applied = await read(filename);
          if (applied.requestKeyDigest === requestKeyDigest) return applied.requestDigest === requestDigest ? { row: applied }
            : { status: 409, reason: 'This request key was used for a different backup policy.' } as const;
          return { status: 412, reason: 'The backup policy changed. Reload the settings and try again.' } as const;
        }
        return { row: await read(filename) };
      } finally { await rm(partial, { force: true }); }
    },
  };
}
