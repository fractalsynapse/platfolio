import { z } from 'zod';
import type { ComposeIssue } from './compose.ts';

const longMount = z.strictObject({
  type: z.literal('volume'),
  source: z.string(),
  target: z.string(),
  read_only: z.literal(false).optional(),
  volume: z.strictObject({ nocopy: z.literal(false).optional() }).optional(),
});
const volumeName = /^[A-Za-z0-9_.-]{1,128}$/;

/** Read the writable, whole-volume mount forms the hosting plan can represent. */
export function composeVolumeMounts(value: unknown, path: string, issues: ComposeIssue[]) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push({ path, code: 'compose-unsupported', message: 'Declare service mounts as a list of named volumes.' });
    return [];
  }
  return value.flatMap((entry: unknown, index) => {
    const field = path + '.' + index;
    const parts = typeof entry === 'string' ? entry.split(':') : undefined;
    const explicitBind = entry && typeof entry === 'object' && 'type' in entry && entry.type === 'bind';
    if (explicitBind || parts && parts.length > 1 && /^[./~]/.test(parts[0]!)) {
      issues.push({ path: field, code: 'compose-bind-mount',
        message: 'Bind mounts have no hosted equivalent. Use a named volume for persistent data.' });
      return [];
    }
    const long = longMount.safeParse(entry);
    const short = parts && (parts.length === 2 || parts.length === 3 && parts[2] === 'rw');
    const name = long.success ? long.data.source : short ? parts[0] : undefined;
    const mountPath = long.success ? long.data.target : short ? parts[1] : undefined;
    if (!name || !volumeName.test(name) || /^[./~]/.test(name) || !mountPath?.startsWith('/') || mountPath.includes('$')) {
      issues.push({ path: field, code: 'compose-unsupported',
        message: 'Use a read-write named volume with an absolute container path. Read-only, anonymous, and custom mount options are unsupported.' });
      return [];
    }
    return [{ name, mountPath }];
  });
}

/**
 * An explicit `x-platfolio.resources.volumes` entry and a Compose mount describe the same disk, so they must
 * become one plan entry. The earlier code concatenated both, and the duplicate built from the mount string
 * carries no `retention` — so a volume declared to survive also appeared as a plain entry that teardown was
 * free to delete, with whichever matched first deciding whether a tenant's state lived. That is a data-loss
 * bug shaped like a merge, and the template test found it by declaring both, which is exactly what an author
 * writing Compose would naturally do.
 */
export function mergeVolumes(
  declared: { volumes?: Record<string, unknown>[] },
  derived: { name: string; service: string; mountPath: string }[],
): Record<string, unknown>[] {
  const explicit = (declared.volumes ?? []).map((v) => ({ ...v }));
  const byMount = new Map<string, number>();
  explicit.forEach((v, index) => { if (typeof v.mountPath === 'string') byMount.set(v.mountPath, index); });
  for (const mount of derived) {
    const at = byMount.get(mount.mountPath);
    if (at !== undefined) {
      // The declaration wins every field it states; the mount only supplies what is absent.
      const existing = explicit[at]!;
      if (typeof existing.service !== 'string') existing.service = mount.service;
      if (typeof existing.name !== 'string') existing.name = mount.name;
      continue;
    }
    explicit.push({ ...mount });
  }
  return explicit;
}
