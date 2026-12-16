# shellcheck shell=bash disable=SC2034,SC2154  # sourced: prog comes from the caller, pages_max_bytes is used there
# Shared config for scripts/deploy-fe.sh and scripts/build-apk.sh (sourced, not run). The caller sets `prog` first.
# Values come from the environment or .env.deploy.local (gitignored, see .env.deploy.example); the environment wins,
# like Vite's own env handling. Passwords and the keystore never go into that file: environment only.

die() {
  echo "$prog: $*" >&2
  exit 1
}

# KEY=value from .env.deploy.local, tolerating `export `, quotes, spaces around `=` and CRLF.
read_var() {
  sed -n -E "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*//p" .env.deploy.local |
    tail -n1 | tr -d '\r' | sed -E "s/[[:space:]]+$//; s/^\"(.*)\"$/\1/; s/^'(.*)'$/\1/"
}

if [ -f .env.deploy.local ]; then
  FOODLY_API_URL=${FOODLY_API_URL:-$(read_var FOODLY_API_URL)}
  FOODLY_APP_URL=${FOODLY_APP_URL:-$(read_var FOODLY_APP_URL)}
  CF_PAGES_PROJECT=${CF_PAGES_PROJECT:-$(read_var CF_PAGES_PROJECT)}
fi
FOODLY_API_URL=${FOODLY_API_URL:-}
FOODLY_APP_URL=${FOODLY_APP_URL:-}
CF_PAGES_PROJECT=${CF_PAGES_PROJECT:-}

# require_https_url NAME: the variable is set, https://, no whitespace, no trailing / (paths are appended to it).
require_https_url() {
  local value=${!1}
  [ -n "$value" ] || die "$1 is not set (environment or .env.deploy.local)"
  case "$value" in
    *[[:space:]]*) die "$1 contains whitespace" ;;
    */) die "$1 must not end with / (paths are appended to it)" ;;
    https://?*) ;;
    *) die "$1 must start with https:// (got $value)" ;;
  esac
}

require_clean_tree() {
  local tree_status
  tree_status=$(git status --porcelain) || die "git status failed"
  [ -z "$tree_status" ] || die "working tree is not clean; commit or stash first (the build must match a commit)"
}

# Second line of defence after the build's own env handling: the mock transport's request types ("recipes.list", …)
# only survive in a mock build, and a REST build has the API URL in its bundle.
check_rest_bundle() {
  if grep -qE '"(recipes|categories)\.list"' dist/assets/*.js; then
    die "dist/ contains mock code (VITE_MOCK=1 from a .env file?); not deploying"
  fi
  grep -qF "$FOODLY_API_URL" dist/assets/*.js || die "dist/ does not contain $FOODLY_API_URL (VITE_API_URL overridden?)"
}

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

size_of() {
  wc -c <"$1" | tr -d ' '
}

# Cloudflare Pages refuses files over 25 MiB.
pages_max_bytes=$((25 * 1024 * 1024))
