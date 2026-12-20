#!/usr/bin/env bash
# Builds the signed release APK of the native app against the production API (#560).
#
#   scripts/build-apk.sh <out-dir>   writes <out-dir>/foodly.apk, <out-dir>/bundle-<versionCode>.zip (the web part, for
#                                    live updates, #563) and <out-dir>/version.json
#
# Runs the same on a laptop and in the deploy workflow; scripts/deploy-fe.sh calls it with FOODLY_BUILD_APK=1.
# Needs JDK 21 (Gradle 8.14.3 does not run on newer JDKs), the Android SDK in ANDROID_HOME (platform 36, build-tools)
# and the full git history (versionCode = commit count). Overwrites dist/ (build:native). Config:
#   FOODLY_API_URL, FOODLY_APP_URL   environment or .env.deploy.local
#   ANDROID_KEYSTORE_BASE64          the release keystore, base64 (environment only)
#   ANDROID_KEYSTORE_PASSWORD        environment only
#   ANDROID_KEY_PASSWORD             environment only
#   ANDROID_KEY_ALIAS                default foodly
# Every release must be signed with the same key, or Android refuses the update. Guide: docs/deployment.md, section 7.
# minShellVersion (#563): android/shell-version is raised by hand with every change to the native shell (android/,
# capacitor.config.ts, a Capacitor plugin in package.json); the build refuses to run when it was forgotten.
set -euo pipefail
cd "$(dirname "$0")/.."
prog=build-apk
# shellcheck source=scripts/deploy-env.sh
. scripts/deploy-env.sh

[ $# -eq 1 ] && [ -n "$1" ] || die "usage: scripts/build-apk.sh <out-dir>"
mkdir -p "$1"
out=$(cd "$1" && pwd)

require_https_url FOODLY_API_URL
require_https_url FOODLY_APP_URL
ANDROID_KEY_ALIAS=${ANDROID_KEY_ALIAS:-foodly}
for name in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD; do
  [ -n "${!name:-}" ] || die "$name is not set (environment only, never in a file)"
done
# apksigner reads the passwords from the environment (env:NAME), so they never appear in an argument list. Everything
# else (npm, Capacitor, Gradle and their plugins) runs without the signing secrets.
export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD
without_secrets() {
  env -u ANDROID_KEYSTORE_BASE64 -u ANDROID_KEYSTORE_PASSWORD -u ANDROID_KEY_PASSWORD "$@"
}

java_bin=${JAVA_HOME:+$JAVA_HOME/bin/}java
java_version=$("$java_bin" -version 2>&1 | sed -n -E 's/.*version "([0-9]+)[^"]*".*/\1/p' | head -n1) ||
  die "no java found (JDK 21 needed; set JAVA_HOME)"
[ "$java_version" = 21 ] ||
  die "JDK 21 needed for Gradle 8.14.3, found ${java_version:-none} ($java_bin); set JAVA_HOME to a JDK 21"

android_home=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
[ -n "$android_home" ] && [ -d "$android_home" ] || die "ANDROID_HOME is not set or missing (Android SDK)"
export ANDROID_HOME=$android_home
# Newest by version number (36.0.0 after 9.0.0); no sort -V, which older macOS lacks.
build_tools=$(cd "$android_home/build-tools" 2>/dev/null && for d in */; do echo "${d%/}"; done |
  awk -F. '{ printf "%05d%05d%05d %s\n", $1, $2, $3, $0 }' | sort | tail -n1 | cut -d' ' -f2-) || true
build_tools=$android_home/build-tools/$build_tools
[ -x "$build_tools/apksigner" ] && [ -x "$build_tools/zipalign" ] ||
  die "no build-tools with apksigner and zipalign in $android_home/build-tools"

require_clean_tree
# Grows with every merge into production. A shallow clone (actions/checkout without fetch-depth: 0) counts 1, and a
# versionCode that does not grow makes Android refuse the update.
version_code=$(git rev-list --count HEAD) || die "git rev-list failed"
[ "$version_code" -gt 1 ] || die "versionCode $version_code from git rev-list is too small (shallow clone? fetch-depth: 0)"
commit=$(git rev-parse HEAD) || die "git rev-parse failed"

# The native shell must not have changed since android/shell-version was last raised: a bundle that needs a newer shell
# would otherwise be sent to apps whose shell lacks it.
shell_bump=$(git log -1 --format=%H -- android/shell-version) || die "git log failed"
[ -n "$shell_bump" ] || die "android/shell-version is not committed"
shell_changes=$(git diff --name-only "$shell_bump" HEAD -- android capacitor.config.ts ':!android/shell-version') ||
  die "git diff failed"
# Only the plugins the APK ships (dependencies and devDependencies), not overrides and not @capacitor/cli, a build tool
# that never lands in the APK (#814).
plugin_changes=$(node -e '
  const { execFileSync } = require("node:child_process")
  const plugins = (rev) => {
    const pkg = JSON.parse(execFileSync("git", ["show", `${rev}:package.json`], { encoding: "utf8" }))
    const found = new Map()
    for (const field of ["dependencies", "devDependencies"])
      for (const [name, version] of Object.entries(pkg[field] ?? {}))
        if (/^@(capacitor|capacitor-community|capgo)\//.test(name) && name !== "@capacitor/cli")
          found.set(name, field === "dependencies" ? version : `${version} (devDependencies)`)
    return found
  }
  const [before, after] = [plugins(process.argv[1]), plugins("HEAD")]
  for (const name of [...new Set([...before.keys(), ...after.keys()])].sort())
    if (before.get(name) !== after.get(name))
      console.log(`package.json: ${name} ${before.get(name) ?? "(new)"} -> ${after.get(name) ?? "(removed)"}`)
' "$shell_bump") || die "could not compare the Capacitor plugins in package.json"
if [ -n "$shell_changes$plugin_changes" ]; then
  echo "$prog: changed since android/shell-version was last raised:" >&2
  printf '%s\n%s\n' "$shell_changes" "$plugin_changes" | sed '/^$/d; s/^/    /' >&2
  die "the native shell changed; raise android/shell-version in the same commit (docs/native.md, Live-Updates)"
fi
# minShellVersion = the versionCode of the first build on this branch that has the last shell change: the oldest
# first-parent commit that contains it. Releases are built on production's first-parent line (merge commits), and the
# commit count grows along it, so every shell from before the change has a smaller versionCode.
min_shell_commit=
for c in $(git rev-list --first-parent HEAD); do
  git merge-base --is-ancestor "$shell_bump" "$c" || break
  min_shell_commit=$c
done
min_shell_version=$(git rev-list --count "$min_shell_commit") || die "git rev-list failed"
commit_date=$(TZ=UTC0 git log -1 --date=format-local:%Y-%m-%dT%H:%M:%SZ --format=%cd) || die "git log failed"
# versionName is the release version from package.json (decision 0009, #736); date and commit stay as the build id.
version_name=$(node -p 'require("./package.json").version ?? ""') || die "could not read the version from package.json"
[[ $version_name =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
  die "version \"$version_name\" in package.json is not X.Y.Z (docs/decisions/0009-releases.md)"
build_id=$(TZ=UTC0 git log -1 --date=format-local:%Y.%m.%d --format=%cd)-${commit:0:7}

work=$(mktemp -d)
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

echo "==> native build against $FOODLY_API_URL ($version_name, build $build_id, versionCode $version_code, minShellVersion $min_shell_version)"
# Shell variables beat .env.native(.local), so this is always a REST build. VITE_BUNDLE_VERSION turns live updates on.
without_secrets env -u SKAILE_PREVIEW_BASE VITE_MOCK= VITE_API_URL="$FOODLY_API_URL" VITE_APP_URL="$FOODLY_APP_URL" \
  VITE_BUNDLE_VERSION="$version_code" npm run build:native
check_rest_bundle
# The same web part as inside the APK, as the live update for older shells (index.html at the top of the zip).
bundle=bundle-$version_code.zip
command -v zip >/dev/null || die "zip is not installed"
(cd dist && zip -q -r -X "$work/$bundle" .) || die "zip failed"
without_secrets npx cap sync android

echo "==> gradle assembleRelease"
(cd android && without_secrets ./gradlew --no-daemon --console=plain assembleRelease \
  -PfoodlyVersionCode="$version_code" -PfoodlyVersionName="$version_name")
unsigned=android/app/build/outputs/apk/release/app-release-unsigned.apk
[ -f "$unsigned" ] || die "gradle produced no $unsigned"

echo "==> sign with key $ANDROID_KEY_ALIAS"
"$build_tools/zipalign" -p -f 4 "$unsigned" "$work/aligned.apk"
# Decoded only for the signing step, readable only by us, deleted right after and by the trap on any exit.
keystore=$work/release.jks
(
  umask 077
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode >"$keystore" 2>/dev/null
) || die "ANDROID_KEYSTORE_BASE64 is not valid base64"
"$build_tools/apksigner" sign --ks "$keystore" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --out "$work/foodly.apk" "$work/aligned.apk" || die "apksigner sign failed (keystore, alias or password wrong?)"
rm -f "$keystore"
"$build_tools/apksigner" verify --print-certs "$work/foodly.apk" || die "apksigner verify failed"

size=$(size_of "$work/foodly.apk")
[ "$size" -le "$pages_max_bytes" ] || die "foodly.apk is $size bytes, Cloudflare Pages allows at most $pages_max_bytes"
sha256=$(sha256_of "$work/foodly.apk")
[ "$(size_of "$work/$bundle")" -le "$pages_max_bytes" ] || die "$bundle is over the Pages limit of 25 MiB"
bundle_sha256=$(sha256_of "$work/$bundle")

cp "$work/foodly.apk" "$out/foodly.apk"
cp "$work/$bundle" "$out/$bundle"
# shellVersion is the native shell's version; the bundle fields describe the live update (#563, src/api/appRelease.ts).
node -e '
  const [versionName, build, versionCode, commit, date, sha256, size, bundleUrl, bundleSha256, minShellVersion, file] =
    process.argv.slice(1)
  const json = {
    versionName, build, versionCode: +versionCode, shellVersion: +versionCode, commit, date, sha256, size: +size,
    bundleVersion: +versionCode, bundleUrl, bundleSha256, minShellVersion: +minShellVersion,
  }
  require("node:fs").writeFileSync(file, JSON.stringify(json, null, 2) + "\n")
' "$version_name" "$build_id" "$version_code" "$commit" "$commit_date" "$sha256" "$size" "$FOODLY_APP_URL/app/$bundle" \
  "$bundle_sha256" "$min_shell_version" "$out/version.json"
echo "==> $out/foodly.apk ($size bytes, sha256 $sha256)"
echo "==> $out/$bundle (sha256 $bundle_sha256, minShellVersion $min_shell_version)"
