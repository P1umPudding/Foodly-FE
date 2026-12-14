#!/usr/bin/env bash
# Builds the web frontend against the production API and publishes it to Cloudflare Pages.
#
#   scripts/deploy-fe.sh            build, check, upload
#   scripts/deploy-fe.sh --dry-run  build and check only
#
# Uploads only from main or production (the release branch, decision 0007); --dry-run works on any branch.
# Config from the environment or .env.deploy.local (gitignored, see .env.deploy.example):
#   FOODLY_API_URL    e.g. https://api.example.de/api/v1
#   CF_PAGES_PROJECT  Cloudflare Pages project name
# wrangler login: once per machine with `npx wrangler login`, or not at all when CLOUDFLARE_API_TOKEN (and
# CLOUDFLARE_ACCOUNT_ID) are set, as in the deploy workflow on push to production. Guide: docs/deployment.md, section 3.
set -euo pipefail
cd "$(dirname "$0")/.."

die() {
  echo "deploy-fe: $*" >&2
  exit 1
}

dry_run=false
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=true ;;
  *) die "unknown argument $1 (only --dry-run)" ;;
esac

# KEY=value from .env.deploy.local, tolerating `export `, quotes, spaces around `=` and CRLF.
read_var() {
  sed -n -E "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*//p" .env.deploy.local |
    tail -n1 | tr -d '\r' | sed -E "s/[[:space:]]+$//; s/^\"(.*)\"$/\1/; s/^'(.*)'$/\1/"
}

# The environment wins over the file, like Vite's own env handling.
if [ -f .env.deploy.local ]; then
  FOODLY_API_URL=${FOODLY_API_URL:-$(read_var FOODLY_API_URL)}
  CF_PAGES_PROJECT=${CF_PAGES_PROJECT:-$(read_var CF_PAGES_PROJECT)}
fi
FOODLY_API_URL=${FOODLY_API_URL:-}
CF_PAGES_PROJECT=${CF_PAGES_PROJECT:-}

[ -n "$FOODLY_API_URL" ] || die "FOODLY_API_URL is not set (environment or .env.deploy.local)"
case "$FOODLY_API_URL" in
  *[[:space:]]*) die "FOODLY_API_URL contains whitespace" ;;
  */) die "FOODLY_API_URL must not end with / (paths are appended to it)" ;;
  https://?*) ;;
  *) die "FOODLY_API_URL must start with https:// (got $FOODLY_API_URL)" ;;
esac
$dry_run || [ -n "$CF_PAGES_PROJECT" ] || die "CF_PAGES_PROJECT is not set (environment or .env.deploy.local)"

[ "${VITE_MOCK:-}" = "1" ] && die "VITE_MOCK=1 is set in the environment; a production build must not use mock data"

tree_status=$(git status --porcelain) || die "git status failed"
[ -z "$tree_status" ] || die "working tree is not clean; commit or stash first (the deploy must match a commit)"
# Everything goes to Pages' production environment (--branch main below), so only the two branches that are meant to
# be live may upload; a feature branch would replace the live site.
if ! $dry_run; then
  branch=$(git rev-parse --abbrev-ref HEAD) || die "git rev-parse failed"
  case "$branch" in
    main | production) ;;
    *) die "deploy only from main or production (on $branch); --dry-run works on any branch" ;;
  esac
fi

echo "==> build against $FOODLY_API_URL"
# An empty VITE_MOCK in the environment beats any .env*.local file (shell variables win in Vite).
# SKAILE_PREVIEW_BASE would serve the app under a sub-path and default to mock data (vite.config.ts).
env -u SKAILE_PREVIEW_BASE VITE_MOCK= VITE_API_URL="$FOODLY_API_URL" npm run build

echo "==> check dist/"
# Second line of defence: the mock transport's request types ("recipes.list", …) only survive in a
# mock build; the REST build drops that branch.
if grep -qE '"(recipes|categories)\.list"' dist/assets/*.js; then
  die "dist/ contains mock code (VITE_MOCK=1 from a .env file?); not deploying"
fi
grep -qF "$FOODLY_API_URL" dist/assets/*.js || die "dist/ does not contain $FOODLY_API_URL (VITE_API_URL overridden?)"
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
