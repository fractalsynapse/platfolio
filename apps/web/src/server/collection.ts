export async function readProductCollection<T extends { id: string }>(
  load: (cursor: string | undefined) => Promise<{ data?: { items: T[]; nextCursor?: string } } | null>,
) {
  const seen = new Set<string>();
  const items = new Map<string, T>();
  let cursor: string | undefined;
  do {
    const reply = await load(cursor).catch(() => null);
    if (!reply?.data) return;
    for (const item of reply.data.items) items.set(item.id, item);
    cursor = reply.data.nextCursor;
    if (cursor && seen.has(cursor)) return;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return [...items.values()];
}
