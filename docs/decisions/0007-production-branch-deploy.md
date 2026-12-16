# 0007 — Deploy über den Branch `production`

Status: angenommen (Kolja, 2026-12-14). Ergänzt 0004 und 0006.

## Kontext

Seit 0006 deployen die Owner FE und Backend von Hand (`scripts/deploy-fe.sh` auf einem Rechner mit `wrangler login`,
`git pull && docker compose … up -d --build` auf der VM). Das ist umständlich, und beim Merge sieht man nicht, ob das
Backend schon den passenden Stand hat. Das Pages-Projekt wurde per Upload angelegt und lässt sich nicht nachträglich mit
Git verbinden; die Git-Anbindung von Pages würde außerdem die Prüfungen von `deploy-fe.sh` umgehen.

## Entscheidung

- In beiden Repos gibt es einen Branch **`production`** = „das, was live ist“. `main` bleibt der Entwicklungsstand.
  Deployen heißt: PR `main` → `production` und mergen (Merge-Commit, kein Squash). Das machen nur Kolja oder Daniel.
- **Frontend:** Ein einziger GitHub-Workflow `.github/workflows/deploy-fe.yml` läuft bei Push auf `production` und
  ruft `scripts/deploy-fe.sh` auf. Das ist die **einzige Ausnahme von 0004**: weiterhin keine CI, keine Checks auf
  GitHub, kein weiterer Workflow. Die Datei committet Kolja (Claude auf dem Laptop), nicht die Agenten-Pipeline.
  Secret im FE-Repo: `CLOUDFLARE_API_TOKEN` (nur „Cloudflare Pages: Edit“), dazu `CLOUDFLARE_ACCOUNT_ID`.
- **Backend:** keine Action. Ein systemd-Timer auf der VM prüft alle 5 Minuten `production` im Fork und baut bei einem
  neuen Commit neu (`deploy/auto-update.sh`). Schlägt der Build fehl, läuft der alte Stand weiter.
- **`GET /api/v1/health`** nennt den laufenden Backend-Commit (`commit`). Vor dem FE-Merge nach `production` prüft
  man dort, dass das Backend schon neu ist (Reihenfolge erst Backend, dann FE bleibt bewusst manuell).

## Konsequenzen

- Agenten legen weiterhin keine Workflows an und ändern `deploy-fe.yml` nicht; Issues fordern keine CI an.
- Der Cloudflare-Token liegt bei GitHub. Er darf nur Pages bearbeiten; bei Verdacht im Cloudflare-Dashboard sperren.
- `scripts/deploy-fe.sh` deployt von `main` (Handbetrieb, Notfall) und von `production`.
- Umsetzung: `docs/superpowers/plans/2026-12-14-production-deploy.md`.

## Nachtrag 15.12.2026

Umgesetzt: `.github/workflows/deploy-fe.yml` reagiert auf Push nach `production` und zusätzlich auf `workflow_dispatch`, für einen Redeploy von Hand. Dafür wurden GitHub Actions im FE-Repo wieder eingeschaltet. Erlaubt sind nur Actions von GitHub selbst. Weitere Workflows bleiben nach 0004 verboten.

## Nachtrag 16.12.2026 (#560)

Derselbe Workflow baut jetzt auch die signierte Android-APK und lädt sie mit dem Web-FE hoch (`/app/foodly.apk`,
`/app/version.json`). Kein neuer Workflow: Die Logik steckt in `scripts/build-apk.sh` und `scripts/deploy-fe.sh`
(`FOODLY_BUILD_APK=1`), `deploy-fe.yml` braucht nur `fetch-depth: 0`, `actions/setup-java` (Temurin 21) und die
Android-Secrets/Variablen als `env`. Den Ausschnitt trägt Kolja ein (`docs/deployment.md`, Abschnitt 7).
