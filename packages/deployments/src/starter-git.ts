import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { marketplaceSourceFilePath, marketplaceSourceWorkflowPath, type MarketplaceSourceMaterials } from '../../contracts/src/marketplace-source.ts';

const run = promisify(execFile);
const commitPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const digestFile = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

export type StarterSource = {
  source: string;
  commit: string;
  composePath: string;
  composeDigest: string;
  reviewedAt: string;
  materials?: MarketplaceSourceMaterials | undefined;
};
export type StarterSnapshot = { commit: string; tree: string; compose: string; workflows: string[];
  overrides?: { filename: string; text: string; digest: string }[] };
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

  async function withPinnedTree<T>(input: Pick<StarterSource, 'source' | 'commit'>,
    use: (directory: string, tree: string, listFiles: () => Promise<Map<string, string>>) => Promise<T>): Promise<T> {
    if (!commitPattern.test(input.commit)) throw new Error('Choose a pinned starter commit');
    const directory = await mkdtemp(join(tmpdir(), 'platfolio-starter-source-'));
    try {
      await git(directory, ['init', '--bare', '-q']);
      await git(directory, ['fetch', '-q', '--depth=1', '--no-tags', '--', remote(input.source), input.commit]);
      const fetched = (await git(directory, ['rev-parse', 'FETCH_HEAD^{commit}'])).toString('utf8').trim();
      if (fetched !== input.commit) throw new Error('GitHub returned a different starter commit');
      const tree = (await git(directory, ['rev-parse', input.commit + '^{tree}'])).toString('utf8').trim();
      const listFiles = async () => {
        const listing = (await git(directory, ['ls-tree', '-r', '-z', tree])).toString('utf8').split('\u0000');
        if (listing.some((line) => line.startsWith('160000 commit '))) throw new Error('This starter contains a Git submodule');
        const files = new Map<string, string>();
        for (const line of listing) {
          const item = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/s.exec(line);
          if (!item) continue;
          const path = item[2]!;
          if (files.has(path)) throw new Error('The starter contains duplicate file paths');
          files.set(path, item[1]!);
        }
        return files;
      };
      return await use(directory, tree, listFiles);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }

  async function snapshot<T>(input: StarterSource, use: (directory: string, tree: StarterSnapshot) => Promise<T>): Promise<T> {
    if (!digestPattern.test(input.composeDigest) || !Number.isFinite(Date.parse(input.reviewedAt)) || !marketplaceSourceFilePath.test(input.composePath)) {
      throw new Error('Choose a pinned starter commit and Compose path');
    }
    return withPinnedTree(input, async (directory, tree, listFiles) => {
      const files = await listFiles();
      const blob = files.get(input.composePath);
      if (!blob) throw new Error('The starter Compose file is not a regular file');
      const bytes = await git(directory, ['cat-file', 'blob', blob]);
      if (digestFile(bytes) !== input.composeDigest) throw new Error('The starter Compose file differs from the acquired digest');
      const compose = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      const workflows = [...files.keys()].filter((path) => marketplaceSourceWorkflowPath.test(path)).sort();
      if (!workflows.length) throw new Error('The selected release has no GitHub Actions workflow');
      const materials = input.materials;
      const overrides: NonNullable<StarterSnapshot['overrides']> = [];
      if (materials) {
        if (materials.commit !== input.commit || materials.compose.path !== input.composePath || materials.compose.digest !== input.composeDigest ||
            materials.workflows.length !== workflows.length ||
            materials.workflows.some(({ path }, index) => path !== workflows[index])) throw new Error('The starter workflow files changed');
        const selected = new Set(materials.overrides.map(({ path }) => path));
        let composeSize = bytes.length;
        for (const { path, digest } of [...materials.overrides, ...(materials.inventory ? [materials.inventory] : []), ...materials.workflows]) {
          const artifact = files.get(path);
          const contents = artifact && await git(directory, ['cat-file', 'blob', artifact]);
          if (!contents || digestFile(contents) !== digest) throw new Error('A reviewed starter file differs from the acquired digest');
          if (selected.has(path)) {
            composeSize += contents.length;
            if (composeSize > 1_048_576) throw new Error('Choose Compose files with at most 1 MiB of combined content');
            overrides.push({ filename: path, digest, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(contents) });
          }
        }
      }
      const commit = (await git(directory, ['commit-tree', tree, '-m', 'Start from published release ' + input.commit],
        { date: input.reviewedAt })).toString('utf8').trim();
      return await use(directory, { commit, tree, compose, workflows, ...(overrides.length ? { overrides } : {}) });
    });
  }

  return {
    async readMaterials(input: Pick<StarterSource, 'source' | 'commit' | 'composePath'> & {
      overrides: string[]; inventory?: string;
    }) {
      const chosen = [input.composePath, ...input.overrides, ...(input.inventory ? [input.inventory] : [])];
      if (input.overrides.length > 8 || new Set(chosen).size !== chosen.length ||
          chosen.some((path) => path.length > 300 || !marketplaceSourceFilePath.test(path))) throw new Error('Choose distinct starter file paths');
      return withPinnedTree(input, async (directory, _tree, listFiles) => {
        const files = await listFiles();
        const inventory = input.composePath.slice(0, input.composePath.lastIndexOf('/') + 1) + 'environment.yaml';
        const paths = !input.inventory && !chosen.includes(inventory) && files.has(inventory) ? [...chosen, inventory] : chosen;
        const workflows = [...files.keys()].filter((path) => marketplaceSourceWorkflowPath.test(path)).sort();
        if (!workflows.length || workflows.length > 50) throw new Error('Choose a starter with up to fifty workflow files');
        if (paths.some((path) => !files.has(path)) || workflows.some((path) => path.length > 300 || paths.includes(path))) {
          throw new Error('The reviewed starter paths must identify distinct regular files');
        }
        const materials = [];
        for (const path of [...paths, ...workflows]) {
          const bytes = await git(directory, ['cat-file', 'blob', files.get(path)!]);
          materials.push({ path, digest: digestFile(bytes), bytes });
        }
        return { inputs: materials.slice(0, paths.length), workflows: materials.slice(paths.length) };
      });
    },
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
