import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const commitPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^sha256:[a-f0-9]{64}$/;

export type StarterSource = {
  source: string;
  commit: string;
  composePath: string;
  composeDigest: string;
  reviewedAt: string;
};
export type StarterSnapshot = { commit: string; tree: string; compose: string; workflows: string[] };
type Destination = { url: string; branch: string; token?: string };

export function createStarterGit(options: { fixtureFileRemotes?: boolean } = {}) {
  function remote(raw: string) {
    const url = new URL(raw);
    if (options.fixtureFileRemotes && url.protocol === 'file:' && !url.hostname && !url.search && !url.hash) return url.href;
    if (url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash ||
      !/^\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+\.git$/.test(url.pathname)) {
      throw new Error('Choose a GitHub repository');
    }
    return url.href;
  }

  async function git(cwd: string, args: string[], options: { token?: string | undefined; date?: string } = {}) {
    const identity = { GIT_AUTHOR_NAME: 'Platfolio', GIT_AUTHOR_EMAIL: 'platfolio@users.noreply.github.com',
      GIT_COMMITTER_NAME: 'Platfolio', GIT_COMMITTER_EMAIL: 'platfolio@users.noreply.github.com' };
    const auth = options.token ? {
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:' + options.token).toString('base64'),
    } : {};
    try {
      return (await run('git', ['-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', '-c', 'http.followRedirects=false',
        '-c', 'fetch.fsckObjects=true', '-c', 'protocol.ext.allow=never', ...args], {
        cwd, encoding: 'buffer', maxBuffer: 2_097_152, timeout: 60_000,
        env: { PATH: process.env.PATH, LANG: 'C', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
          GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1', ...identity, ...auth,
          ...(options.date ? { GIT_AUTHOR_DATE: options.date, GIT_COMMITTER_DATE: options.date } : {}) },
      })).stdout;
    } catch {
      throw new Error('Git could not verify or update the reviewed repository');
    }
  }

  async function snapshot<T>(input: StarterSource, use: (directory: string, tree: StarterSnapshot) => Promise<T>): Promise<T> {
    if (!commitPattern.test(input.commit) || !digestPattern.test(input.composeDigest) || !Number.isFinite(Date.parse(input.reviewedAt)) ||
      !input.composePath.split('/').every((part) => part && part !== '.' && part !== '..' && /^[a-zA-Z0-9_.-]+$/.test(part))) {
      throw new Error('Choose a pinned starter commit and Compose path');
    }
    const directory = await mkdtemp(join(tmpdir(), 'platfolio-starter-source-'));
    try {
      await git(directory, ['init', '--bare', '-q']);
      await git(directory, ['fetch', '-q', '--depth=1', '--no-tags', '--', remote(input.source), input.commit]);
      const fetched = (await git(directory, ['rev-parse', 'FETCH_HEAD^{commit}'])).toString('utf8').trim();
      if (fetched !== input.commit) throw new Error('GitHub returned a different starter commit');
      const tree = (await git(directory, ['rev-parse', input.commit + '^{tree}'])).toString('utf8').trim();
      const bytes = await git(directory, ['cat-file', 'blob', tree + ':' + input.composePath]);
      const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
      if (digest !== input.composeDigest) throw new Error('The starter Compose file differs from the acquired digest');
      const compose = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      const listing = (await git(directory, ['ls-tree', '-r', '-z', tree])).toString('utf8').split('\u0000');
      if (listing.some((line) => line.startsWith('160000 commit '))) throw new Error('This starter contains a Git submodule');
      const workflows = listing.map((line) => /^100(?:644|755) blob [a-f0-9]{40}\t(\.github\/workflows\/[a-zA-Z0-9_.-]+\.ya?ml)$/.exec(line)?.[1])
        .filter((path): path is string => !!path).sort();
      if (!workflows.length) throw new Error('The selected release has no GitHub Actions workflow');
      const commit = (await git(directory, ['commit-tree', tree, '-m', 'Start from published release ' + input.commit],
        { date: input.reviewedAt })).toString('utf8').trim();
      return await use(directory, { commit, tree, compose, workflows });
    } finally { await rm(directory, { recursive: true, force: true }); }
  }

  return {
    inspect(input: StarterSource) { return snapshot(input, async (_directory, result) => result); },
    publish(input: StarterSource, expected: Pick<StarterSnapshot, 'commit' | 'tree'>, destination: Destination) {
      return snapshot(input, async (directory, prepared) => {
        if (prepared.commit !== expected.commit || prepared.tree !== expected.tree) throw new Error('The starter source changed after review');
        const url = remote(destination.url);
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,159}$/.test(destination.branch)) throw new Error('Choose a valid destination branch');
        const ref = 'refs/heads/' + destination.branch;
        await git(directory, ['check-ref-format', ref]);
        const auth = { token: destination.token };
        const readBack = async () => (await git(directory, ['ls-remote', '--refs', '--', url, ref], auth)).toString('utf8').trim().split('\t')[0];
        const current = await readBack();
        if (current === prepared.commit) return { commit: prepared.commit };
        if (current) throw new Error('The destination branch already has commits');
        try {
          await git(directory, ['push', '--no-follow-tags', '--force-with-lease=' + ref + ':', '--',
            url, prepared.commit + ':' + ref], auth);
        } catch {
          if (await readBack() !== prepared.commit) throw new Error('The reviewed starter commit was not published');
        }
        if (await readBack() !== prepared.commit) throw new Error('The destination does not report the reviewed starter commit');
        return { commit: prepared.commit };
      });
    },
  };
}
