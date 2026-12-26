import { z } from 'zod';
import { createInstallationAccessToken, revokeInstallationAccessToken } from './scm-github.ts';
import type { SupportProposalTextSchema } from './support.ts';

export const GitHubSupportIssuesConfigSchema = z.object({
  appId: z.number().int().positive(),
  installationId: z.number().int().positive(),
  repositoryId: z.number().int().positive(),
  repository: z.string().regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/),
}).strict();

export interface SupportIssue {
  number: number;
  title: string;
  body: string;
  open: boolean;
  updatedAt?: string;
}

export interface SupportIssueRepository {
  readonly id: number;
  readonly repository?: string;
  use<T>(action: (issues: {
    list(): Promise<SupportIssue[]>;
    get(number: number): Promise<SupportIssue | undefined>;
    create(text: z.infer<typeof SupportProposalTextSchema>, marker: string): Promise<SupportIssue>;
  }) => Promise<T>): Promise<T>;
}

export class SupportIssueRequestError extends Error {
  readonly definitelyRejected: boolean;

  constructor(definitelyRejected = false) {
    super('GitHub could not complete the support issue request');
    this.definitelyRejected = definitelyRejected;
  }
}

const issueSchema = z.object({
  number: z.number().int().positive(), title: z.string(), body: z.string().nullable(),
  state: z.enum(['open', 'closed']), pull_request: z.unknown().optional(), updated_at: z.string().optional(),
});

function issue(value: z.infer<typeof issueSchema>): SupportIssue | undefined {
  if (value.pull_request) return;
  return { number: value.number, title: value.title, body: value.body ?? '', open: value.state === 'open',
    ...(value.updated_at ? { updatedAt: value.updated_at } : {}) };
}

export function githubSupportIssues(
  config: z.infer<typeof GitHubSupportIssuesConfigSchema> & { privateKeyPem: string },
  request: typeof fetch = fetch,
): SupportIssueRepository {
  const github: typeof fetch = (url, init) => request(url, {
    ...init, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  const repository = 'https://api.github.com/repos/' + config.repository;
  return {
    id: config.repositoryId,
    repository: config.repository,
    async use(action) {
      const { token } = await createInstallationAccessToken({
        ...config, repositoryIds: [config.repositoryId], permissions: { issues: 'write' }, fetch: github,
      });
      const call = (path: string, init?: RequestInit) => github(repository + path, {
        ...init, headers: {
          authorization: 'Bearer ' + token, accept: 'application/vnd.github+json',
          'content-type': 'application/json', 'user-agent': 'platfolio',
        },
      });
      try {
        const registered = await call('');
        const scope = registered.ok && await registered.json() as { id?: number; full_name?: string; has_issues?: boolean } | false;
        if (!scope || scope.id !== config.repositoryId || scope.full_name?.toLowerCase() !== config.repository.toLowerCase() || !scope.has_issues) {
          throw new SupportIssueRequestError();
        }
        return await action({
          async list() {
            const issues: SupportIssue[] = [];
            for (let page = 1; page <= 30; page++) {
              const response = await call('/issues?state=all&per_page=100&page=' + page);
              if (!response.ok) throw new SupportIssueRequestError();
              const entries = z.array(issueSchema).parse(await response.json());
              for (const entry of entries) {
                const item = issue(entry);
                if (item) issues.push(item);
              }
              if (!response.headers.get('link')?.includes('rel="next"')) return issues;
            }
            throw new SupportIssueRequestError();
          },
          async get(number) {
            const response = await call('/issues/' + number);
            if (response.status === 404) return;
            if (!response.ok) throw new SupportIssueRequestError();
            return issue(issueSchema.parse(await response.json()));
          },
          async create(text, marker) {
            const response = await call('/issues', {
              method: 'POST', body: JSON.stringify({ title: text.title, body: text.summary + '\n\n' + marker }),
            });
            if (response.status !== 201) {
              throw new SupportIssueRequestError([400, 401, 403, 404, 410, 422, 429].includes(response.status));
            }
            const created = issue(issueSchema.parse(await response.json()));
            if (!created) throw new SupportIssueRequestError();
            return created;
          },
        });
      } finally {
        // Failure to revoke cannot undo a verified create. The installation token expires on GitHub.
        await revokeInstallationAccessToken({ token, fetch: github }).catch(() => undefined);
      }
    },
  };
}
