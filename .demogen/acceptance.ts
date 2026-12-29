import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { readFileSync, writeFileSync, cpSync, mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { FREE_STARTER_RELEASE } from '../packages/manifest/src/template-catalog.ts'

const release = {
  package: '@fractalsynapse/demogen',
  version: '0.1.5',
  integrity: 'sha512-DR/zjdSEFAFCwY7KL2yOF3PhIiPVNPnj/b9y0W+6/KBjw89CohlpgQuIKCCCnfhzRW5r/IiUR/7QERJzddylbg==',
  image: 'ghcr.io/fractalsynapse/demogen@sha256:c9d375443d6228b4c073cc4e27c68d82ebbd929da11b599eaba80de2be9524f6',
}
const editDir = process.env.DEMOGEN_EDIT_DIR
const output = resolve(process.env.DEMOGEN_OUTPUT ?? '.demogen/output')
const candidate = process.env.DEMOGEN_TARBALL
const candidateImage = process.env.DEMOGEN_IMAGE
if (Boolean(candidate) !== Boolean(candidateImage))
  throw Error('Set both DEMOGEN_TARBALL and DEMOGEN_IMAGE to test a local candidate.')
const image = candidateImage || release.image
const home = mkdtempSync(join(tmpdir(), 'platfolio-demo-'))
const root = join(home, '.demogen')
const env = { PATH: process.env.PATH, HOME: process.env.HOME, DEMOGEN_IMAGE: image, CI: 'true' }
const bin = join(home, 'node_modules/.bin/demogen')
const signal = new AbortController()
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => signal.abort())
async function run(command: string, args: string[], extra: Record<string, string> = {}, cleanup = false) {
  if (!cleanup) signal.signal.throwIfAborted()
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...env, ...extra },
    signal: cleanup ? undefined : signal.signal,
  })
  const [code] = await once(child, 'close')
  if (code !== 0) throw Error(command + ' ' + args[0] + ' failed')
}
async function ports() {
  const sockets = Array.from({ length: 6 }, () => createServer())
  try {
    return await Promise.all(
      sockets.map(async (server) => {
        server.listen(0, '127.0.0.1')
        await once(server, 'listening')
        return (server.address() as { port: number }).port
      }),
    )
  } finally {
    for (const s of sockets) s.close()
  }
}
const scenes = ['marketplace-discovery', 'submit-feedback']
const hubPorts = await ports()
const hubOrigin = 'http://127.0.0.1:' + hubPorts[0]
const hubApiOrigin = 'http://127.0.0.1:' + hubPorts[1]
const demo = (...args: string[]) =>
  run(bin, [...args, '--project', home, '--output', output], {
    DEMO_REPORTER: 'hire',
    DEMO_PASSWORD: 'platfolio-dev-only',
  })
let recording = Promise.resolve()
const gaps: Record<string, number> = {}
async function capture(role: 'hub' | 'spoke', name: string) {
  const project = 'demogen-' + randomUUID()
  const override = join(home, role + '.yaml')
  const [web, api, kc, db, mail, smtp] = role === 'hub' ? hubPorts : await ports()
  const site = 'http://127.0.0.1:' + web,
    origin = 'http://127.0.0.1:' + api,
    issuer = 'http://127.0.0.1:' + kc
  const realm = issuer + '/realms/platfolio'
  const support =
    role === 'spoke'
      ? {
          PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({
            id: 'platfolio',
            title: 'Platfolio',
            team: 'platfolio',
            intakeOrigin: site,
            hubOrigin,
            hubApiOrigin,
            allowedOrigins: [site, hubOrigin],
          }),
          PLATFOLIO_SUPPORT_PUBLISHER: randomBytes(32).toString('base64url'),
        }
      : {}
  const bind = (port: number, target: number) => '127.0.0.1:' + port + ':' + target
  const check = { interval: '4s', retries: 35, timeout: '4s' }
  const overlay = {
    main: { ports: [bind(db, 5432)] },
    mailpit: { ports: [bind(mail, 8025), bind(smtp, 1025)] },
    identity: {
      image: 'platfolio-demogen-identity:' + project,
      ports: [bind(kc, 8080)],
      environment: { KC_HOSTNAME: issuer, PLATFOLIO_SITE_ORIGIN: site },
    },
    api: {
      healthcheck: check,
      ports: [bind(api, 8080)],
      environment: {
        PLATFOLIO_ALLOWED_ORIGINS: site,
        PLATFOLIO_IDENTITY_ISSUER: realm,
        PLATFOLIO_API_ORIGIN: origin,
        ...support,
      },
    },
    site: {
      // The development service bind-mounts this checkout. Astro must leave
      // generated cache files writable by subsequent local checks.
      user: process.getuid!() + ':' + process.getgid!(),
      healthcheck: check,
      ports: [bind(web, 4321)],
      environment: { PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_URL: origin, PLATFOLIO_IDENTITY_ISSUER: realm },
    },
  }
  writeFileSync(
    override,
    'services:\n' +
      Object.entries(overlay)
        .map(
          ([service, { ports, ...rest }]) =>
            '  ' +
            service +
            ':\n    ports: !override ' +
            JSON.stringify(ports) +
            '\n' +
            Object.entries(rest)
              .map(([k, v]) => '    ' + k + ': ' + JSON.stringify(v) + '\n')
              .join(''),
        )
        .join(''),
    { mode: 0o600 },
  )
  writeFileSync(
    join(root, 'environments', role + '.yaml'),
    JSON.stringify({
      version: 1,
      url: site,
      readiness: [site + '/status', origin + '/readyz'],
      network: 'host',
    }),
  )
  const compose = (...args: string[]) =>
    run(
      'docker',
      [
        'compose',
        '--env-file',
        '/dev/null',
        '-p',
        project,
        '-f',
        'compose.yaml',
        '-f',
        'compose.dev.yaml',
        '-f',
        override,
        ...args,
      ],
      { PLATFOLIO_DEPLOY_PROFILE: role },
      args[0] === 'down',
    )
  console.log('Preparing', project, role)
  try {
    await compose('up', '--build', '--wait', '--wait-timeout', '200', 'main', 'identity', 'mailpit')
    const settings = { KC_BASE: issuer, PLATFOLIO_API_ORIGIN: origin, PLATFOLIO_ALLOWED_ORIGINS: site }
    await run('pnpm', ['run', 'identity:seed'], settings)
    await run(
      'pnpm',
      ['run', 'identity:theme', '--enable-self-service', '--enable-account-profile', '--local-mailpit'],
      settings,
    )
    await compose('up', '--wait', 'api', 'site')
    if (role === 'hub') await run('pnpm', ['exec', 'tsx', 'scripts/seed-local-catalog.ts', project])
    const turn = recording.then(() => demo('scene', 'capture', name))
    recording = turn.catch(() => {})
    await turn
    const source = readFileSync(join(root, '.cache', name, 'current'), 'utf8')
    const timing = JSON.parse(readFileSync(join(source, 'timing.json'), 'utf8'))
    const times: number[] = timing.times
    if (times.length < 2) throw Error('Missing source frame times')
    gaps[name] = times.slice(1).reduce((gap, t, i) => Math.max(gap, t - times[i]), 0)
    console.log(name, 'maximum frame gap in ms', gaps[name])
    if (gaps[name] > 100) throw Error(name + ' exceeded the 100 ms source timing gate')
    await demo('composition', 'build', name, '--format', 'standalone')
  } finally {
    await compose('down', '--volumes')
    for (const resource of ['container', 'network', 'volume']) {
      const resources = execFileSync(
        'docker',
        [
          resource,
          'ls',
          ...(resource === 'container' ? ['-a'] : []),
          '-q',
          '--filter',
          'label=com.docker.compose.project=' + project,
        ],
        { encoding: 'utf8' },
      )
      if (resources.trim()) throw Error('Retained project resources ' + project)
    }
    await run('docker', ['image', 'rm', overlay.identity.image], {}, true).catch(() =>
      console.warn('Check local identity tag', project),
    )
  }
}
try {
  const pkg = candidate ? resolve(candidate) : join(home, 'fractalsynapse-demogen-' + release.version + '.tgz')
  if (!candidate) {
    await run('npm', [
      'pack',
      release.package + '@' + release.version,
      '--registry=https://registry.npmjs.org/',
      '--pack-destination',
      home,
      '--ignore-scripts',
    ])
  }
  const tarball = readFileSync(pkg)
  if (!candidate) {
    const integrity = 'sha512-' + createHash('sha512').update(tarball).digest('base64')
    if (integrity !== release.integrity) throw Error('Published Demogen tarball integrity check failed')
    await run('docker', ['pull', image])
  }
  const digest = execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', image], {
    encoding: 'utf8',
  }).trim()
  env.DEMOGEN_IMAGE = digest
  cpSync('.demogen', root, {
    recursive: true,
    filter: (src) => !['.demogen/output', '.demogen/.cache'].includes(src),
  })
  mkdirSync(output, { recursive: true, mode: 0o700 })
  const path = join(root, 'scenes', scenes[0] + '.yaml')
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll('0.1.0', FREE_STARTER_RELEASE.version))
  await run('npm', [
    'install',
    '--offline',
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    '--prefix',
    home,
    pkg,
  ])
  const installed = JSON.parse(
    readFileSync(join(home, 'node_modules', release.package, 'package.json'), 'utf8'),
  )
  if (!candidate && installed.version !== release.version)
    throw Error('Installed Demogen version does not match the pinned release')
  await demo('project', 'validate')
  await demo('runtime', 'inspect')
  const subset = process.argv.includes('--feedback-only')
  await Promise.allSettled(
    subset ? [capture('spoke', scenes[1])] : [capture('hub', scenes[0]), capture('spoke', scenes[1])],
  ).then((results) => {
    const failures = results.filter((r) => r.status === 'rejected')
    if (failures.length)
      throw new AggregateError(
        failures.map((f) => f.reason),
        'Capture failed',
      )
  })
  if (!subset && !process.argv.includes('--capture-only')) {
    // Both projects have been removed. Change only the presentation in the scratch copy.
    const mark = join(root, 'assets/mark.svg')
    writeFileSync(mark, readFileSync(mark, 'utf8').replace('#162442', '#19465c'))
    const reports = []
    for (const scene of scenes) {
      const dir = join(output, scene)
      const archive = () => JSON.parse(readFileSync(join(dir, scene + '.demogen'), 'utf8'))
      const before = archive()
      const yaml = join(root, 'scenes', scene + '.yaml')
      writeFileSync(
        yaml,
        readFileSync(yaml, 'utf8')
          .replace('Send an idea to the team', 'Share an idea with the team')
          .replace('Narrow the results by technology', 'Filter templates by technology')
          .replace(/fadeIn: (250|300)ms/g, 'fadeIn: 400ms'),
      )
      await demo('composition', 'build', scene, '--format', 'web')
      await demo('export', 'standalone', scene)
      const after = archive()
      const layer = (data: typeof before, kind: string) =>
        data.layers.find((l: { kind: string }) => l.kind === kind)
      if (
        after.source !== before.source ||
        layer(before, 'image').asset === layer(after, 'image').asset ||
        layer(before, 'caption').text === layer(after, 'caption').text ||
        layer(before, 'caption').fadeIn === layer(after, 'caption').fadeIn
      )
        throw Error('Offline edit failed')
      for (const asset of [before, after]) {
        const metadata = JSON.stringify({ ...asset, assets: null })
        if (metadata.includes('platfolio-dev-only') || metadata.includes('DEMO_PASSWORD'))
          throw Error('Unexpected authentication metadata')
      }
      await run('docker', [
        'run',
        '--rm',
        '--init',
        '--shm-size=1g',
        '--network',
        'none',
        '-v',
        dir + ':/samples/' + scene + ':ro',
        '--entrypoint',
        'node',
        digest,
        '/app/check-player.mjs',
        '/samples/' + scene,
      ])
      const renders = await Promise.allSettled(
        [
          ['.js', 'mp4'],
          ['.demogen', 'webm'],
        ].map(([input, format]) =>
          run(bin, ['video', 'render', join(dir, scene + input), '--format', format]),
        ),
      )
      for (const result of renders) if (result.status === 'rejected') throw result.reason
      const sizes = Object.fromEntries(
        ['.demogen', '.mp4', '.webm', '.js'].map((suffix) => [
          suffix,
          statSync(join(dir, scene + suffix)).size,
        ]),
      )
      if (Object.values(sizes).includes(0)) throw Error('Empty export')
      reports.push({ scene, source: after.source, duration: after.duration, sizes })
    }
    if (editDir) {
      mkdirSync(editDir, { mode: 0o700 })
      const saved = resolve(editDir, '.demogen')
      cpSync(root, saved, { recursive: true })
      for (const name of scenes) {
        const pointer = join(saved, '.cache', name, 'current')
        writeFileSync(pointer, readFileSync(pointer, 'utf8').replace(root, saved))
      }
    }
    const sha = createHash('sha256').update(tarball).digest('hex')
    writeFileSync(
      join(output, 'acceptance-report.json'),
      JSON.stringify(
        {
          scenes: reports,
          maxSourceGapMs: gaps,
          demogenVersion: installed.version,
          image: candidate ? digest : image,
          digest,
          tarballSha256: sha,
          revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          humanReview: 'pending',
        },
        null,
        2,
      ),
    )
  }
} finally {
  rmSync(home, { recursive: true, force: true })
}
