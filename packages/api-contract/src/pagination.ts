import { createHash } from 'node:crypto';

export class InvalidCursor extends Error {}

export function scopedCursor(scope: unknown) {
  const context = createHash('sha256').update(JSON.stringify(scope)).digest('base64url');
  return {
    encode(value: string) {
      return Buffer.from(JSON.stringify([context, value])).toString('base64url');
    },
    decode(cursor: string): string {
      try {
        const fields: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (Array.isArray(fields) && fields.length === 2 && fields[0] === context && typeof fields[1] === 'string') return fields[1];
      } catch { /* Invalid encodings and scope mismatches share the same error. */ }
      throw new InvalidCursor();
    },
  };
}

export function paginateById<T extends { id: string }>(items: T[], limit: number, cursor: string | undefined, scope: unknown) {
  const pageCursor = scopedCursor(scope);
  let offset = 0;
  if (cursor) {
    const id = pageCursor.decode(cursor);
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) throw new InvalidCursor();
    offset = index + 1;
  }
  const page = items.slice(offset, offset + limit);
  const last = page.at(-1);
  return { items: page, ...(last && offset + page.length < items.length ? {
    nextCursor: pageCursor.encode(last.id),
  } : {}) };
}
