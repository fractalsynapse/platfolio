import { z } from 'zod';
import { GithubTagNameSchema } from './github-connection.ts';

const target = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/), type: z.enum(['commit', 'tag']) });
const reference = z.object({ ref: z.string(), object: target });
const annotation = z.object({ object: target });

/** Dereference only an exact tag under the authenticated repository, including annotated tags. */
export async function githubTagCommit(tag: string, request: (path: string) => Promise<Response>) {
  if (!GithubTagNameSchema.safeParse(tag).success) return;
  const path = '/git/ref/tags/' + tag.split('/').map(encodeURIComponent).join('/');
  const reply = await request(path);
  if (!reply.ok) return;
  const result = reference.safeParse(await reply.json());
  if (!result.success || result.data.ref !== 'refs/tags/' + tag) return;
  let object = result.data.object;
  for (let depth = 0; object.type === 'tag' && depth < 5; depth++) {
    const response = await request('/git/tags/' + object.sha);
    if (!response.ok) return;
    const parsed = annotation.safeParse(await response.json());
    if (!parsed.success) return;
    object = parsed.data.object;
  }
  return object.type === 'commit' ? object.sha : undefined;
}
