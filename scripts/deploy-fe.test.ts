// scripts/deploy-fe.sh (#484, #560), run for real in a throwaway git repo. `npm run build`, `npx wrangler` and `curl`
// are stubs on PATH: the build writes a minimal dist/ with the API URL in it, wrangler only records its arguments, curl
// serves the live site from live/ (the SPA fallback for anything missing). scripts/build-apk.sh is a stub, too
// (its own test: build-apk.test.ts).
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const API = 'https://api.example.de/api/v1'
const APP = 'https://foodly.example.de'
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
  sh(['scripts/deploy-fe.sh', ...args], {
    FOODLY_API_URL: API,
    FOODLY_APP_URL: APP,
    CF_PAGES_PROJECT: 'foodly',
    ...env,
  })
const wranglerArgs = () => readFileSync(join(dir, 'npx.log'), 'utf8').trim()

// A minimal dist/ with the API URL in the bundle and the security headers (#498) for its origin.
const fakeBuild = `mkdir -p dist/assets
echo '<script type="module" src="/assets/index-abc.js"></script>' > dist/index.html
echo "const base = \\"$VITE_API_URL\\"" > dist/assets/index-abc.js
touch dist/assets/404.html
origin=$(echo "$VITE_API_URL" | sed -E 's#^(https://[^/]+).*#\\1#')
printf '/*\\n  Content-Security-Policy: img-src '"'self'"' blob: data: %s; connect-src '"'self'"' %s; frame-ancestors '"'none'"'\\n' "$origin" "$origin" > dist/_headers
for h in X-Frame-Options Strict-Transport-Security Permissions-Policy Referrer-Policy X-Content-Type-Options; do
  echo "  $h: x" >> dist/_headers
done
printf '/app/foodly.apk\n  Content-Type: application/vnd.android.package-archive\n' >> dist/_headers
printf '/app/version.json\n  Cache-Control: no-cache\n  Access-Control-Allow-Origin: *\n' >> dist/_headers`

// Serves $FOODLY_APP_URL from live/: a file if it exists, else the SPA fallback (index.html with 200), or a Cloudflare
// challenge for everything while live/challenge exists.
const fakeCurl = (live: string) => `out=/dev/null hdr=/dev/null fmt= fail=false url=
while [ $# -gt 0 ]; do
  case $1 in
    -o) out=$2; shift ;;
    -D) hdr=$2; shift ;;
    -w) fmt=$2; shift ;;
    --retry) shift ;;
    -*f*) fail=true ;;
    -*) ;;
    *) url=$1 ;;
  esac
  shift
done
file="${live}/\${url#https://*/}"
if [ -f "${live}/challenge" ]; then
  code=403; printf 'HTTP/2 403\r\ncf-mitigated: challenge\r\n\r\n' > "$hdr"; echo '<html>Just a moment</html>' > "$out"
elif [ -f "$file" ]; then
  code=200; printf 'HTTP/2 200\r\n\r\n' > "$hdr"; cp "$file" "$out"
else
  code=200; printf 'HTTP/2 200\r\n\r\n' > "$hdr"; echo '<!doctype html><html lang="de"></html>' > "$out"
fi
[ -z "$fmt" ] || printf '%s' "$code"
! $fail || [ "$code" = 200 ]`

// What a real build-apk.sh leaves in its output folder.
const fakeBuildApk = `printf 'signed apk' > "$1/foodly.apk"
printf 'bundle zip' > "$1/bundle-42.zip"
echo '${JSON.stringify({ versionCode: 42, sha256: createHash('sha256').update('signed apk').digest('hex'), size: 10 })}' > "$1/version.json"`

function liveApk(content: string, versionJson?: string) {
  const live = join(dir, 'live', 'app')
  mkdirSync(live, { recursive: true })
  writeFileSync(join(live, 'foodly.apk'), content)
  const sha256 = createHash('sha256').update(content).digest('hex')
  const json = versionJson ?? JSON.stringify({ versionCode: 7, sha256, size: Buffer.byteLength(content) })
  writeFileSync(join(live, 'version.json'), json)
  return json
}

function stub(name: string, body: string) {
  const path = join(dir, 'stubs', name)
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(path, 0o755)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deploy-fe-'))
  mkdirSync(join(dir, 'scripts'))
  mkdirSync(join(dir, 'stubs'))
  const scripts = dirname(fileURLToPath(import.meta.url))
  for (const file of ['deploy-fe.sh', 'deploy-env.sh']) copyFileSync(join(scripts, file), join(dir, 'scripts', file))
  writeFileSync(join(dir, 'scripts', 'build-apk.sh'), `#!/usr/bin/env bash\n${fakeBuildApk}\n`)
  chmodSync(join(dir, 'scripts', 'build-apk.sh'), 0o755)
  stub('npm', fakeBuild)
  stub('npx', `echo "$*" > "${join(dir, 'npx.log')}"`)
  stub('curl', fakeCurl(join(dir, 'live')))
  writeFileSync(join(dir, '.gitignore'), 'dist/\nstubs/\nnpx.log\nlive/\n')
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

  it('refuses security headers without the APK rules', () => {
    stub('npm', `${fakeBuild}\nsed -i '/Access-Control-Allow-Origin/d' dist/_headers`)
    const result = deploy(['--dry-run'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain("dist/_headers has no line '  Access-Control-Allow-Origin: *'")
  })

  it.each([
    ['rm dist/assets/404.html', 'dist/assets/404.html is missing'],
    ['touch dist/404.html', 'dist/404.html would switch off the SPA fallback'],
  ])('keeps missing assets a 404 and deep links working: %s (#860)', (change, message) => {
    stub('npm', `${fakeBuild}\n${change}`)
    const result = deploy(['--dry-run'], { FOODLY_BUILD_APK: '1' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(message)
  })

  it('refuses a deploy without FOODLY_APP_URL (it could not keep the APK)', () => {
    const result = deploy(['--dry-run'], { FOODLY_APP_URL: '' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('FOODLY_APP_URL is not set')
  })

  describe('APK under /app/ (#560)', () => {
    it('with FOODLY_BUILD_APK=1 puts the newly built APK into dist/app/', () => {
      const result = deploy(['--dry-run'], { FOODLY_BUILD_APK: '1' })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(join(dir, 'dist/app/foodly.apk'), 'utf8')).toBe('signed apk')
      expect(JSON.parse(readFileSync(join(dir, 'dist/app/version.json'), 'utf8'))).toMatchObject({ versionCode: 42 })
      expect(readFileSync(join(dir, 'dist/app/bundle-42.zip'), 'utf8')).toBe('bundle zip')
    })

    it('takes over the live-update bundle that version.json names, checked by its sha256 (#563)', () => {
      const sha = (text: string) => createHash('sha256').update(text).digest('hex')
      const live = (bundleSha256: string) => {
        liveApk(
          'live apk',
          JSON.stringify({
            sha256: sha('live apk'),
            size: 8,
            bundleUrl: `${APP}/app/bundle-7.zip`,
            bundleSha256,
          }),
        )
        writeFileSync(join(dir, 'live/app/bundle-7.zip'), 'live bundle')
      }
      live(sha('live bundle'))
      let result = deploy(['--dry-run'])
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('live bundle bundle-7.zip checked')
      expect(readFileSync(join(dir, 'dist/app/bundle-7.zip'), 'utf8')).toBe('live bundle')

      live(sha('other'))
      result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('bundle-7.zip does not match the bundleSha256 in version.json')

      liveApk('live apk', JSON.stringify({ sha256: sha('live apk'), size: 8, bundleUrl: `${APP}/app/x.zip` }))
      result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('has no valid bundleUrl and bundleSha256')
    })

    it('without it takes over the live APK and its version.json unchanged', () => {
      const json = liveApk('live apk')
      const result = deploy(['--dry-run'])
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('live APK checked')
      expect(readFileSync(join(dir, 'dist/app/foodly.apk'), 'utf8')).toBe('live apk')
      expect(readFileSync(join(dir, 'dist/app/version.json'), 'utf8')).toBe(json)
    })

    it('goes on with a note when there is no APK online yet (SPA fallback)', () => {
      const result = deploy(['--dry-run'])
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('no APK online yet')
      expect(existsSync(join(dir, 'dist/app'))).toBe(false)
    })

    it('refuses a live APK that does not match its sha256', () => {
      liveApk('live apk', JSON.stringify({ sha256: 'a'.repeat(64), size: 8 }))
      const result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('does not match the sha256 in version.json')
    })

    it('refuses a live APK that does not match its size', () => {
      const sha256 = createHash('sha256').update('live apk').digest('hex')
      liveApk('live apk', JSON.stringify({ sha256, size: 9 }))
      const result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('does not match the size in version.json')
    })

    it('refuses a live APK over the Pages limit of 25 MiB', () => {
      liveApk('x'.repeat(25 * 1024 * 1024 + 1))
      const result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('over the Pages limit of 25 MiB')
    })

    it('refuses to deploy when version.json answers with an error status', () => {
      stub('curl', fakeCurl(join(dir, 'live')).replaceAll('code=200', 'code=503'))
      const result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('answered HTTP 503; not deploying')
    })

    it('refuses a version.json without sha256 and size', () => {
      liveApk('live apk', '{"versionCode": 7}')
      const result = deploy(['--dry-run'])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('has no valid sha256 and size')
    })

    it('refuses to deploy when Cloudflare answers with a challenge instead of the file', () => {
      mkdirSync(join(dir, 'live'))
      writeFileSync(join(dir, 'live', 'challenge'), '')
      const result = deploy()
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('answered with a Cloudflare challenge (HTTP 403)')
      expect(() => wranglerArgs()).toThrow()
    })

    it('uploads the APK with the site', () => {
      liveApk('live apk')
      const result = deploy()
      expect(result.status, result.stderr).toBe(0)
      expect(wranglerArgs()).toContain('pages deploy dist')
      expect(existsSync(join(dir, 'dist/app/foodly.apk'))).toBe(true)
    })
  })
})
