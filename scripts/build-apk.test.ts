// scripts/build-apk.sh (#560), run for real in a throwaway git repo. java, npm, npx, gradlew, zipalign and apksigner
// are stubs: the build writes a minimal REST bundle, gradle an "unsigned APK", apksigner records what it got. The real
// build with a test keystore is in the PR (it needs JDK 21 and the Android SDK).
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const API = 'https://api.example.de/api/v1'
const KEYSTORE = 'the keystore bytes'
const KEYSTORE_BASE64 = Buffer.from(KEYSTORE).toString('base64')
const SECRETS = { ANDROID_KEYSTORE_PASSWORD: 'store-secret-1', ANDROID_KEY_PASSWORD: 'key-secret-2' }
let dir: string

const git = (...args: string[]) => {
  const result = spawnSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', HOME: dir, GIT_CONFIG_NOSYSTEM: '1', TZ: 'UTC0' },
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout.trim()
}
const commit = (message: string) =>
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', message)

const buildEnv = (env: Record<string, string>) => ({
  PATH: `${join(dir, 'stubs')}:${process.env.PATH ?? ''}`,
  HOME: dir,
  GIT_CONFIG_NOSYSTEM: '1',
  TMPDIR: join(dir, 'tmp'),
  ANDROID_HOME: join(dir, 'sdk'),
  FOODLY_API_URL: API,
  FOODLY_APP_URL: 'https://foodly.example.de',
  ANDROID_KEYSTORE_BASE64: KEYSTORE_BASE64,
  ANDROID_KEY_ALIAS: 'foodly',
  ...SECRETS,
  ...env,
})
const buildApk = (env: Record<string, string> = {}) =>
  spawnSync('bash', ['scripts/build-apk.sh', 'out'], { cwd: dir, encoding: 'utf8', env: buildEnv(env) })
const signLog = () => readFileSync(join(dir, 'apksigner.log'), 'utf8')

// Records VITE_MOCK and whether any signing secret reached a build step (they must not).
const secretsSeen = (log: string) =>
  `echo "VITE_MOCK=[\${VITE_MOCK-unset}] secrets=[\${ANDROID_KEYSTORE_BASE64-}\${ANDROID_KEYSTORE_PASSWORD-}\${ANDROID_KEY_PASSWORD-}]" > ${log}`

function script(path: string, body: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(join(dir, path), 0o755)
}

// apksigner sign: records its arguments and whether the keystore and both passwords arrived, then "signs".
const fakeApksigner = `log="${'$'}{0%/sdk/*}/apksigner.log"
if [ "$1" = verify ]; then echo "Signer #1 certificate DN: CN=Test"; exit 0; fi
echo "args: $*" >> "$log"
ks=$(printf '%s\\n' "$@" | sed -n '/^--ks$/{n;p}')
echo "keystore: $ks" >> "$log"
[ "$(cat "$ks")" = "${KEYSTORE}" ] && echo "keystore ok" >> "$log"
[ "$ANDROID_KEYSTORE_PASSWORD" = "${SECRETS.ANDROID_KEYSTORE_PASSWORD}" ] && echo "store password ok" >> "$log"
[ "$ANDROID_KEY_PASSWORD" = "${SECRETS.ANDROID_KEY_PASSWORD}" ] && echo "key password ok" >> "$log"
[ -z "$FAIL_SIGN" ] || exit 1
[ -z "$SLOW_SIGN" ] || { echo "signing" >> "$log"; sleep 30; }
cp "${'$'}{@: -1}" "$(printf '%s\\n' "$@" | sed -n '/^--out$/{n;p}')"`

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'build-apk-'))
  mkdirSync(join(dir, 'tmp'))
  mkdirSync(join(dir, 'scripts'))
  const scripts = dirname(fileURLToPath(import.meta.url))
  for (const file of ['build-apk.sh', 'deploy-env.sh']) copyFileSync(join(scripts, file), join(dir, 'scripts', file))
  script('stubs/java', 'echo "openjdk version \\"${FAKE_JAVA:-21.0.5}\\" 2024-10-15" >&2')
  script(
    'stubs/npm',
    `${secretsSeen('npm.log')}
echo "bundle=[$VITE_BUNDLE_VERSION]" >> npm.log
mkdir -p dist/assets && echo "const api = \\"$VITE_API_URL\\", app = \\"$VITE_APP_URL\\"" > dist/assets/index-abc.js`,
  )
  script('stubs/npx', `echo "$*" >> npx.log`)
  script(
    'android/gradlew',
    `echo "$*" > ../gradle.log
${secretsSeen('../gradle-env.log')}
mkdir -p app/build/outputs/apk/release && printf 'unsigned apk' > app/build/outputs/apk/release/app-release-unsigned.apk`,
  )
  // 9.0.0 sorts after 36.0.0 as text: the script must pick by version number.
  script('sdk/build-tools/9.0.0/zipalign', 'exit 1')
  script('sdk/build-tools/9.0.0/apksigner', 'exit 1')
  script('sdk/build-tools/35.0.0/zipalign', 'exit 1')
  script('sdk/build-tools/35.0.0/apksigner', 'exit 1')
  script('sdk/build-tools/36.0.0/zipalign', 'cp "$4" "$5"')
  script('sdk/build-tools/36.0.0/apksigner', fakeApksigner)
  writeFileSync(join(dir, 'android/shell-version'), '1\n')
  writeFileSync(
    join(dir, 'package.json'),
    '{\n  "version": "0.5.0",\n  "dependencies": {\n    "@capacitor/app": "8.1.2",\n    "react": "^18.3.1"\n  }\n}\n',
  )
  writeFileSync(join(dir, '.gitignore'), 'dist/\nstubs/\nsdk/\ntmp/\nout/\n*.log\nandroid/app/build/\n')
  git('init', '-q', '-b', 'production')
  commit('init')
  git('add', '-A')
  commit('script')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('build-apk.sh', { timeout: 15_000 }, () => {
  it('builds, signs and describes the APK; versionCode is the commit count', () => {
    commit('third')
    const result = buildApk()
    expect(result.status, result.stderr).toBe(0)
    const sha = git('rev-parse', 'HEAD')
    const date = git('log', '-1', '--date=format-local:%Y.%m.%d', '--format=%cd')
    expect(readFileSync(join(dir, 'gradle.log'), 'utf8')).toContain(
      'assembleRelease -PfoodlyVersionCode=3 -PfoodlyVersionName=0.5.0',
    )
    expect(readFileSync(join(dir, 'npx.log'), 'utf8').trim()).toBe('cap sync android')
    const apk = readFileSync(join(dir, 'out/foodly.apk'))
    const bundle = readFileSync(join(dir, 'out/bundle-3.zip'))
    expect(spawnSync('unzip', ['-Z1', join(dir, 'out/bundle-3.zip')], { encoding: 'utf8' }).stdout).toContain(
      'assets/index-abc.js',
    )
    expect(JSON.parse(readFileSync(join(dir, 'out/version.json'), 'utf8'))).toEqual({
      versionName: '0.5.0',
      build: `${date}-${sha.slice(0, 7)}`,
      versionCode: 3,
      shellVersion: 3,
      commit: sha,
      date: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
      sha256: createHash('sha256').update(apk).digest('hex'),
      size: apk.length,
      bundleVersion: 3,
      bundleUrl: 'https://foodly.example.de/app/bundle-3.zip',
      bundleSha256: createHash('sha256').update(bundle).digest('hex'),
      // android/shell-version came with the second commit.
      minShellVersion: 2,
    })
    expect(result.stdout).toContain('Signer #1 certificate DN: CN=Test')
    expect(readFileSync(join(dir, 'npm.log'), 'utf8').trim()).toBe('VITE_MOCK=[] secrets=[]\nbundle=[3]')
    expect(readFileSync(join(dir, 'gradle-env.log'), 'utf8').trim()).toMatch(/secrets=\[\]$/)
  })

  it('hands the signer the keystore and the passwords from the environment, then deletes the keystore', () => {
    const result = buildApk()
    expect(result.status, result.stderr).toBe(0)
    const log = signLog()
    expect(log).toContain('keystore ok')
    expect(log).toContain('store password ok')
    expect(log).toContain('key password ok')
    expect(log).toContain(
      '--ks-key-alias foodly --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD',
    )
    expect(existsSync(log.match(/keystore: (.*)/)![1])).toBe(false)
    const output = result.stdout + result.stderr + log
    for (const secret of [...Object.values(SECRETS), KEYSTORE_BASE64, KEYSTORE]) expect(output).not.toContain(secret)
  })

  it('deletes the keystore when signing fails', () => {
    const result = buildApk({ FAIL_SIGN: '1' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('apksigner sign failed')
    expect(existsSync(signLog().match(/keystore: (.*)/)![1])).toBe(false)
    expect(existsSync(join(dir, 'out/foodly.apk'))).toBe(false)
  })

  it('deletes the keystore when the run is aborted while signing', async () => {
    const child = spawn('bash', ['scripts/build-apk.sh', 'out'], {
      cwd: dir,
      env: buildEnv({ SLOW_SIGN: '1' }),
      detached: true,
      stdio: 'ignore',
    })
    const exited = new Promise((resolve) => child.on('exit', resolve))
    for (let i = 0; i < 100 && !(existsSync(join(dir, 'apksigner.log')) && signLog().includes('signing')); i++)
      await new Promise((resolve) => setTimeout(resolve, 100))
    const keystore = signLog().match(/keystore: (.*)/)![1]
    expect(existsSync(keystore)).toBe(true)
    process.kill(-child.pid!, 'SIGINT') // Ctrl-C: the whole process group
    await exited
    expect(existsSync(keystore)).toBe(false)
    expect(existsSync(dirname(keystore))).toBe(false)
  })

  it('refuses another JDK than 21', () => {
    const result = buildApk({ FAKE_JAVA: '27.0.1' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('JDK 21 needed for Gradle 8.14.3, found 27')
  })

  it('refuses a versionCode of 1 (shallow clone)', () => {
    rmSync(join(dir, '.git'), { recursive: true })
    git('init', '-q', '-b', 'production')
    git('add', '-A')
    commit('only')
    const result = buildApk()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('versionCode 1 from git rev-list is too small')
  })

  it('refuses to run without the keystore password', () => {
    const result = buildApk({ ANDROID_KEYSTORE_PASSWORD: '' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('ANDROID_KEYSTORE_PASSWORD is not set')
  })

  it('refuses to build when the native shell changed without raising android/shell-version', () => {
    for (const [file, content] of [
      ['android/variables.gradle', 'changed'],
      ['capacitor.config.ts', 'changed'],
      [
        'package.json',
        '{\n  "version": "0.5.0",\n  "dependencies": {\n    "@capacitor/app": "8.2.0",\n    "react": "^18.3.1"\n  }\n}\n',
      ],
    ]) {
      writeFileSync(join(dir, file), content)
      git('add', '-A')
      commit(`change ${file}`)
      const result = buildApk()
      expect(result.status, file).not.toBe(0)
      expect(result.stderr).toContain('raise android/shell-version')
      expect(result.stderr).toContain(file === 'package.json' ? 'package.json: @capacitor/app 8.1.2 -> 8.2.0' : file)
      writeFileSync(join(dir, 'android/shell-version'), `${file.length}\n`)
      git('add', '-A')
      commit('raise shell-version')
      expect(buildApk().status).toBe(0)
    }
  })

  it('lets web-only changes in package.json through', () => {
    writeFileSync(
      join(dir, 'package.json'),
      '{\n  "version": "0.5.0",\n  "dependencies": {\n    "@capacitor/app": "8.1.2",\n    "react": "^18.4.0"\n  }\n}\n',
    )
    git('add', '-A')
    commit('react')
    expect(buildApk().status).toBe(0)
  })

  it('lets overrides and @capacitor/cli through, even under @capacitor/cli as a key (#814)', () => {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(
        {
          ...pkg,
          devDependencies: { '@capacitor/cli': '8.0.1' },
          overrides: { '@capacitor/cli': { tar: '^8.1.10' }, '@capacitor/app': { foo: '1.0.0' } },
        },
        null,
        2,
      ) + '\n',
    )
    git('add', '-A')
    commit('overrides')
    const result = buildApk()
    expect(result.status, result.stderr).toBe(0)
  })

  it('names added, removed and devDependencies plugins (#814)', () => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(
        {
          version: '0.5.0',
          dependencies: { '@capacitor/core': '8.0.0', '@capacitor-community/keep-awake': '6.0.0', react: '^18.3.1' },
          devDependencies: { '@capgo/capacitor-updater': '7.0.0' },
        },
        null,
        2,
      ) + '\n',
    )
    git('add', '-A')
    commit('plugins')
    const result = buildApk()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('package.json: @capacitor/app 8.1.2 -> (removed)')
    expect(result.stderr).toContain('package.json: @capacitor/core (new) -> 8.0.0')
    expect(result.stderr).toContain('package.json: @capacitor-community/keep-awake (new) -> 6.0.0')
    expect(result.stderr).toContain('package.json: @capgo/capacitor-updater (new) -> 7.0.0 (devDependencies)')
  })

  it('takes minShellVersion from the first release commit with the shell change, not from main', () => {
    // main gets the shell change; production has had more release merges than main has commits since.
    git('checkout', '-q', '-b', 'main')
    writeFileSync(join(dir, 'android/shell-version'), '2\n')
    git('add', '-A')
    commit('shell change on main') // count 3
    git('checkout', '-q', 'production')
    for (let i = 0; i < 3; i++) commit(`hotfix ${i}`) // counts 3..5 on production, without the shell change
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-ff', '-m', 'release', 'main')
    commit('later')
    const result = buildApk()
    expect(result.status, result.stderr).toBe(0)
    const json = JSON.parse(readFileSync(join(dir, 'out/version.json'), 'utf8'))
    expect(json.minShellVersion).toBe(Number(git('rev-list', '--count', 'HEAD~1')))
    expect(json.minShellVersion).toBeGreaterThan(5)
  })

  it('refuses a version in package.json that is not X.Y.Z', () => {
    for (const version of ['0.5', '1.0.0-beta.1', '']) {
      // Only the version changes: dropping the plugin lines would count as a shell change.
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, version }, null, 2) + '\n')
      git('add', '-A')
      commit(`version ${version}`)
      const result = buildApk()
      expect(result.status, version).not.toBe(0)
      expect(result.stderr).toContain(`version "${version}" in package.json is not X.Y.Z`)
    }
  })

  it('refuses a mock bundle', () => {
    script('stubs/npm', 'mkdir -p dist/assets && echo \'"recipes.list"\' > dist/assets/index-abc.js')
    const result = buildApk()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('dist/ contains mock code')
  })
})
