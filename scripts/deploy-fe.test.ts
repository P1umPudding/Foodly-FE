// scripts/deploy-fe.sh (#484), run for real in a throwaway git repo. `npm run build` and `npx wrangler` are stubs on
// PATH: the build writes a minimal dist/ with the API URL in it, wrangler only records its arguments.
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const API = 'https://api.example.de/api/v1'
let dir: string

const sh = (args: string[], env: Record<string, string> = {}) =>
  spawnSync('bash', args, {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${join(dir, 'stubs')}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GIT_CONFIG_NOSYSTEM: '1',
      ...env,
    },
  })
const git = (...args: string[]) => {
  const result = spawnSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', HOME: dir, GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout.trim()
}
const deploy = (args: string[] = [], env: Record<string, string> = {}) =>
  sh(['scripts/deploy-fe.sh', ...args], { FOODLY_API_URL: API, CF_PAGES_PROJECT: 'foodly', ...env })
const wranglerArgs = () => readFileSync(join(dir, 'npx.log'), 'utf8').trim()

// A minimal dist/ with the API URL in the bundle and the security headers (#498) for its origin.
const fakeBuild = `mkdir -p dist/assets
echo '<script type="module" src="/assets/index-abc.js"></script>' > dist/index.html
echo "const base = \\"$VITE_API_URL\\"" > dist/assets/index-abc.js
origin=$(echo "$VITE_API_URL" | sed -E 's#^(https://[^/]+).*#\\1#')
printf '/*\\n  Content-Security-Policy: img-src '"'self'"' blob: data: %s; connect-src '"'self'"' %s; frame-ancestors '"'none'"'\\n' "$origin" "$origin" > dist/_headers
for h in X-Frame-Options Strict-Transport-Security Permissions-Policy Referrer-Policy X-Content-Type-Options; do
  echo "  $h: x" >> dist/_headers
done`

function stub(name: string, body: string) {
  const path = join(dir, 'stubs', name)
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(path, 0o755)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deploy-fe-'))
  mkdirSync(join(dir, 'scripts'))
  mkdirSync(join(dir, 'stubs'))
  copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'deploy-fe.sh'), join(dir, 'scripts', 'deploy-fe.sh'))
  stub('npm', fakeBuild)
  stub('npx', `echo "$*" > "${join(dir, 'npx.log')}"`)
  writeFileSync(join(dir, '.gitignore'), 'dist/\nstubs/\nnpx.log\n')
  git('init', '-q', '-b', 'main')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'script')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

// Runs under the default jsdom environment: the shared setup file needs DOM globals. Each case spawns bash and git, so
// a generous timeout keeps slow machines from flaking.
describe('deploy-fe.sh', { timeout: 15_000 }, () => {
  it('uploads from production to the Pages production branch with the real commit', () => {
    git('checkout', '-q', '-b', 'production')
    const result = deploy()
    expect(result.status, result.stderr).toBe(0)
    const sha = git('rev-parse', 'HEAD')
    expect(wranglerArgs()).toBe(
      `--yes wrangler@4 pages deploy dist --project-name foodly --branch main --commit-hash ${sha} --commit-dirty=false`,
    )
  })

  it('still uploads from main', () => {
    const result = deploy()
    expect(result.status, result.stderr).toBe(0)
    expect(wranglerArgs()).toContain(`--branch main --commit-hash ${git('rev-parse', 'HEAD')}`)
  })

  it('refuses to upload from a feature branch, naming both allowed branches', () => {
    git('checkout', '-q', '-b', 'agent/issue-484')
    const result = deploy()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('deploy only from main or production')
    expect(() => wranglerArgs()).toThrow()
  })

  it('dry-runs on any branch from the environment alone, without .env.deploy.local', () => {
    git('checkout', '-q', '-b', 'agent/issue-484')
    const result = deploy(['--dry-run'], { CF_PAGES_PROJECT: '' })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('dry run: dist/ is ready, nothing uploaded')
    expect(() => wranglerArgs()).toThrow()
  })

  it('refuses a build without security headers', () => {
    stub('npm', `${fakeBuild}\nrm dist/_headers`)
    const result = deploy(['--dry-run'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('dist/_headers is missing')
  })

  it('refuses security headers that do not allow the API origin', () => {
    stub('npm', `${fakeBuild}\nsed -i 's#api.example.de#other.example.de#' dist/_headers`)
    const result = deploy(['--dry-run'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('does not allow https://api.example.de in img-src')
  })

  it('refuses security headers with a header missing', () => {
    stub('npm', `${fakeBuild}\nsed -i '/X-Frame-Options/d' dist/_headers`)
    const result = deploy(['--dry-run'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('dist/_headers has no X-Frame-Options')
  })

  it('compares the origin the way the build writes it (lower case, no :443)', () => {
    stub('npm', `${fakeBuild}\nsed -i 's#https://API.Example.de:443#https://api.example.de#g' dist/_headers`)
    const result = deploy(['--dry-run'], { FOODLY_API_URL: 'https://API.Example.de:443/api/v1' })
    expect(result.status, result.stderr).toBe(0)
  })
})
