import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { FREE_STARTER_RELEASE, templateCatalogEntry } from '../packages/manifest/src/template-catalog.ts';

const [, , project, schema = 'platfolio'] = process.argv;
assert.ok(project && /^[a-z0-9][a-z0-9_-]+$/.test(project), 'pass the local Compose project name');
assert.match(schema, /^[a-z_][a-z0-9_]{0,62}$/, 'pass the local application schema');
const dockerHost = spawnSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' });
assert.equal(dockerHost.status, 0);
assert.match(dockerHost.stdout.trim(), /^unix:\/\//, 'use a local Docker context');

const starter = FREE_STARTER_RELEASE;
const template = templateCatalogEntry(starter.template);
const source = await fetch(`https://raw.githubusercontent.com/${template.repo}/${starter.revision}/${template.composePath}`);
assert.equal(source.status, 200, 'read Compose bytes from the exact public starter commit');
const composeDigest = 'sha256:' + createHash('sha256').update(new Uint8Array(await source.arrayBuffer())).digest('hex');
const descriptor = {
  platformId: starter.template,
  version: starter.version,
  source: { repo: template.repo, revision: starter.revision },
  images: [],
  installer: 'starter-web@1',
};
const presentation = {
  topics: ['web-development'],
  technologies: ['javascript', 'docker-compose'],
  readmeMarkdown: '# Build on Starter Web\n\nUse this starter to build a web service in a repository you own.\n\n## Start developing\n\nRun the project with Docker Compose from its repository root. Review the deployment plan in your private workspace before publishing an endpoint.',
};

const sql = `
BEGIN;
SET LOCAL search_path TO :"schema";
INSERT INTO teams (id, name) VALUES ('fixture-catalog-publisher', 'platfolio') ON CONFLICT (id) DO NOTHING;
INSERT INTO marketplace_platforms (id, variant, publisher_team_id, slug, title)
VALUES ('starter-web', 'starter-template', 'fixture-catalog-publisher', 'starter-web', 'Starter Web') ON CONFLICT (id) DO NOTHING;
INSERT INTO marketplace_platform_releases (platform_id, version, descriptor)
VALUES ('starter-web', :'version', :'descriptor'::jsonb) ON CONFLICT (platform_id, version) DO NOTHING;
INSERT INTO marketplace_listing_metadata (platform_id, visibility, summary, presentation, published_at)
VALUES ('starter-web', 'published', 'Start a web frontend and API with CI/CD already set up.', :'presentation'::jsonb, now())
ON CONFLICT (platform_id) DO NOTHING;
INSERT INTO marketplace_release_metadata (id, platform_id, version, published_at, delivery, compose_digest, changes)
VALUES (:'version', 'starter-web', :'version', now(), 'source', :'digest', 'Initial Starter Web release with a Compose project and CI/CD.')
ON CONFLICT (id) DO NOTHING;
COMMIT;
`;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('DOCKER_HOST') && !name.startsWith('COMPOSE_')));
const seed = spawnSync('docker', ['compose', '-p', project, '--env-file', '/dev/null', '-f', 'compose.yaml', '-f', 'compose.dev.yaml',
  'exec', '-T', 'main', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'platfolio', '-v', 'schema=' + schema,
  '-v', 'version=' + starter.version, '-v', 'descriptor=' + JSON.stringify(descriptor), '-v', 'presentation=' + JSON.stringify(presentation),
  '-v', 'digest=' + composeDigest], { input: sql, env, stdio: ['pipe', 'inherit', 'inherit'] });
assert.equal(seed.status, 0, 'seed the approved Starter Web source on the named local project');
console.log(`Seeded Starter Web ${starter.version} at ${starter.revision} into ${project}/${schema}`);
