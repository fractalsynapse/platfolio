import { createHash } from 'node:crypto';

export class InvalidCursor extends Error {}

export function paginateById<T extends { id: string }>(items: T[], limit: number, cursor: string | undefined, scope: unknown) {
  const context = createHash('sha256').update(JSON.stringify(scope)).digest('base64url');
  let offset = 0;
  if (cursor) {
    let fields: unknown;
    try {
      fields = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
      throw new InvalidCursor();
    }
    if (!Array.isArray(fields) || fields[0] !== context || typeof fields[1] !== 'string') throw new InvalidCursor();
    const index = items.findIndex(({ id }) => id === fields[1]);
    if (index < 0) throw new InvalidCursor();
    offset = index + 1;
  }
  const page = items.slice(offset, offset + limit);
  const last = page.at(-1);
  return { items: page, ...(last && offset + page.length < items.length ? {
    nextCursor: Buffer.from(JSON.stringify([context, last.id])).toString('base64url'),
  } : {}) };
}
