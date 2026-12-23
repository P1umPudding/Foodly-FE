#!/usr/bin/env bash
# Builds the web frontend against the production API and publishes it to Cloudflare Pages, with the Android APK under
# /app/ (#560).
#
#   scripts/deploy-fe.sh            build, check, upload
#   scripts/deploy-fe.sh --dry-run  build and check only
#
# Uploads only from main or production (the release branch, decision 0007); --dry-run works on any branch.
# Config from the environment or .env.deploy.local (gitignored, see .env.deploy.example):
#   FOODLY_API_URL    e.g. https://api.example.de/api/v1
#   FOODLY_APP_URL    the live web app, e.g. https://foodly.example.de
#   CF_PAGES_PROJECT  Cloudflare Pages project name
#   FOODLY_BUILD_APK  1 = build a new signed APK (scripts/build-apk.sh, needs its keystore variables); otherwise the
#                     APK live under $FOODLY_APP_URL/app/ goes into the upload again
# Pages replaces the whole site with every upload, so the APK must be part of each one: a web deploy never deletes it.
# The same goes for the live-update bundle beside it (#563); only the current one is uploaded, older ones disappear.
# wrangler login: once per machine with `npx wrangler login`, or not at all when CLOUDFLARE_API_TOKEN (and
# CLOUDFLARE_ACCOUNT_ID) are set, as in the deploy workflow on push to production. Guide: docs/deployment.md, section 3.
set -euo pipefail
cd "$(dirname "$0")/.."
prog=deploy-fe
# shellcheck source=scripts/deploy-env.sh
. scripts/deploy-env.sh

dry_run=false
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=true ;;
  *) die "unknown argument $1 (only --dry-run)" ;;
esac

require_https_url FOODLY_API_URL
require_https_url FOODLY_APP_URL
$dry_run || [ -n "$CF_PAGES_PROJECT" ] || die "CF_PAGES_PROJECT is not set (environment or .env.deploy.local)"

[ "${VITE_MOCK:-}" = "1" ] && die "VITE_MOCK=1 is set in the environment; a production build must not use mock data"

require_clean_tree
# Everything goes to Pages' production environment (--branch main below), so only the two branches that are meant to
# be live may upload; a feature branch would replace the live site.
if ! $dry_run; then
  branch=$(git rev-parse --abbrev-ref HEAD) || die "git rev-parse failed"
  case "$branch" in
    main | production) ;;
    *) die "deploy only from main or production (on $branch); --dry-run works on any branch" ;;
  esac
fi

apk_dir=$(mktemp -d)
trap 'rm -rf "$apk_dir"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# The live APK, its live-update bundle (#563, if version.json names one) and version.json, checked against each other. The SPA fallback (public/_redirects) answers a
# missing file with index.html, so HTML instead of JSON means there is no APK online yet.
carry_over_apk() {
  local url=$FOODLY_APP_URL/app code fields apk_sha256 apk_size bundle bundle_sha256
  code=$(curl -sS --retry 2 -o "$apk_dir/version.json" -D "$apk_dir/headers" -w '%{http_code}' "$url/version.json") ||
    die "could not fetch $url/version.json; not deploying (a web deploy must not delete the APK)"
  if [ "$code" != 200 ]; then
    grep -qi '^cf-mitigated:' "$apk_dir/headers" &&
      die "$url/version.json answered with a Cloudflare challenge (HTTP $code); allow /app/* for scripts or deploy with FOODLY_BUILD_APK=1"
    die "$url/version.json answered HTTP $code; not deploying (a web deploy must not delete the APK)"
  fi
  fields=$(node -e '
    let json
    try { json = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")) } catch { process.exit(2) }
    if (!/^[0-9a-f]{64}$/.test(json?.sha256) || !Number.isInteger(json?.size)) process.exit(3)
    if (json.bundleUrl === undefined) {
      console.log(json.sha256, json.size)
    } else {
      const bundle = /\/(bundle-[0-9]+\.zip)$/.exec(json.bundleUrl)?.[1]
      if (!bundle || !/^[0-9a-f]{64}$/.test(json.bundleSha256)) process.exit(4)
      console.log(json.sha256, json.size, bundle, json.bundleSha256)
    }
  ' "$apk_dir/version.json") || case $? in
    2)
      grep -qi '<html' "$apk_dir/version.json" || die "$url/version.json is neither JSON nor the SPA fallback"
      echo "    no APK online yet ($url/version.json is the SPA fallback); deploying without /app/"
      rm -f "$apk_dir/version.json"
      return 0
      ;;
    4) die "$url/version.json has no valid bundleUrl and bundleSha256" ;;
    *) die "$url/version.json has no valid sha256 and size" ;;
  esac
  read -r apk_sha256 apk_size bundle bundle_sha256 <<<"$fields"
  fields="$apk_sha256 $apk_size"
  curl -fsS --retry 2 -o "$apk_dir/foodly.apk" "$url/foodly.apk" || die "could not fetch $url/foodly.apk; not deploying"
  [ "$(sha256_of "$apk_dir/foodly.apk")" = "${fields% *}" ] || die "$url/foodly.apk does not match the sha256 in version.json"
  [ "$(size_of "$apk_dir/foodly.apk")" = "${fields#* }" ] || die "$url/foodly.apk does not match the size in version.json"
  echo "    live APK checked (sha256 ${fields% *})"
  [ -n "$bundle" ] || return 0
  curl -fsS --retry 2 -o "$apk_dir/$bundle" "$url/$bundle" || die "could not fetch $url/$bundle; not deploying"
  [ "$(sha256_of "$apk_dir/$bundle")" = "$bundle_sha256" ] || die "$url/$bundle does not match the bundleSha256 in version.json"
  echo "    live bundle $bundle checked"
}

# First, because build:native overwrites dist/.
if [ "${FOODLY_BUILD_APK:-}" = 1 ]; then
  echo "==> build the APK"
  scripts/build-apk.sh "$apk_dir"
else
  echo "==> take over the live APK from $FOODLY_APP_URL/app/"
  carry_over_apk
fi

echo "==> build against $FOODLY_API_URL"
# An empty VITE_MOCK in the environment beats any .env*.local file (shell variables win in Vite).
# SKAILE_PREVIEW_BASE would serve the app under a sub-path and default to mock data (vite.config.ts).
env -u SKAILE_PREVIEW_BASE VITE_MOCK= VITE_API_URL="$FOODLY_API_URL" npm run build

if [ -f "$apk_dir/version.json" ]; then
  mkdir -p dist/app
  cp "$apk_dir/foodly.apk" "$apk_dir/version.json" dist/app/
  for zip in "$apk_dir"/bundle-*.zip; do
    [ ! -f "$zip" ] || cp "$zip" dist/app/
  done
fi

echo "==> check dist/"
check_rest_bundle
# Security headers (#498): written by the build (vite.config.ts) with the API origin from VITE_API_URL.
# The origin as the build writes it (new URL().origin): lower-case host, no default port.
api_origin=$(printf '%s' "$FOODLY_API_URL" | sed -E 's#^(https://[^/]+).*#\1#; s#:443$##' | tr '[:upper:]' '[:lower:]')
[ -f dist/_headers ] || die "dist/_headers is missing (security headers, #498)"
grep -qF "img-src 'self' blob: data: $api_origin;" dist/_headers || die "dist/_headers does not allow $api_origin in img-src"
grep -qF "connect-src 'self' $api_origin;" dist/_headers || die "dist/_headers does not allow $api_origin in connect-src"
for header in Content-Security-Policy X-Frame-Options Strict-Transport-Security Permissions-Policy \
  Referrer-Policy X-Content-Type-Options; do
  grep -qE "^[[:space:]]+$header: " dist/_headers || die "dist/_headers has no $header"
done
# The APK rules (#560): the right type for the download, and version.json fresh and readable from the app's origin.
for rule in '/app/foodly.apk' '  Content-Type: application/vnd.android.package-archive' '/app/version.json' \
  '  Cache-Control: no-cache' '  Access-Control-Allow-Origin: *'; do
  grep -qxF -- "$rule" dist/_headers || die "dist/_headers has no line '$rule'"
done
if [ -f dist/app/version.json ]; then
  for file in dist/app/foodly.apk dist/app/bundle-*.zip; do
    [ ! -f "$file" ] || [ "$(size_of "$file")" -le "$pages_max_bytes" ] || die "$file is over the Pages limit of 25 MiB"
  done
else
  echo "    no APK in dist/app/"
fi
# Missing files under /assets/ must be a 404, never index.html (#860); a 404.html at the top would end the SPA fallback.
[ -f dist/assets/404.html ] || die "dist/assets/404.html is missing (404 for missing assets, #860)"
[ ! -e dist/404.html ] || die "dist/404.html would switch off the SPA fallback of Cloudflare Pages"
entry=$(grep -oE 'src="/assets/index-[^"]+\.js"' dist/index.html | sed 's/^src="\///; s/"$//')
[ -n "$entry" ] || die "no entry chunk in dist/index.html"
if grep -qE '@capacitor|registerPlugin' "dist/$entry"; then
  die "entry chunk contains Capacitor code (docs/native.md, Entry-Check)"
fi

if $dry_run; then
  echo "==> dry run: dist/ is ready, nothing uploaded"
  exit 0
fi

commit=$(git rev-parse HEAD) || die "git rev-parse failed"
echo "==> upload to Cloudflare Pages ($CF_PAGES_PROJECT)"
echo "    commit $commit"
# Major version pinned so a new wrangler release can't change the command under us. The tree is clean (checked
# above), so the Pages overview can show this exact commit.
npx --yes wrangler@4 pages deploy dist --project-name "$CF_PAGES_PROJECT" --branch main \
  --commit-hash "$commit" --commit-dirty=false
