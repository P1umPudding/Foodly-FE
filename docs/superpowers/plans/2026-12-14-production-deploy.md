# Deploy über `production` — Issue-Plan (BD1, BD2)

> Entscheidung: `docs/decisions/0007-production-branch-deploy.md` (Kolja, 2026-12-14). Anleitung: `docs/deployment.md`.
> BD1 und BD2 sind Issue-Texte (angelegt als #483, #484; Docs-PR #482); der Titel ist jeweils die Überschrift ohne „BDx —“. BD1 und BD2 sind unabhängig und
> können parallel laufen. Abschnitt „Für Kolja“ ist kein Issue.

| # | Titel | Repo | Labels | Hängt an |
|---|---|---|---|---|
| BD1 (#483) | Backend: Commit in /health und Auto-Update der VM aus `production` | BE | `agent-ready`, `backend` | – (bei Konflikt in `health.rs`/`02_API_Design.md` nach Kette A rebasen) |
| BD2 (#484) | deploy-fe.sh: Deploy auch von `production`, für den Workflow vorbereitet | FE | `agent-ready` | – |

---

## BD1 (#483) — Backend: Commit in /health und Auto-Update der VM aus `production`

> Aus dem Plan `docs/superpowers/plans/2026-12-14-production-deploy.md`, Entscheidung 0007.
> Backend-PR an `Stortox/foodly-backend` (Branch `agent/issue-<n>` von `main`), Issue verlinkt ihn. Lokale Checks: `scripts/check.sh`. Keine GitHub Actions.

**Context.** Auf der VM läuft das Backend per `deploy/docker-compose.prod.yml` (BH1). Updates sind heute Handarbeit.
Künftig ist der Branch `production` im Fork der Live-Stand, die VM zieht ihn selbst. Vor dem FE-Deploy soll man sehen,
welcher Commit läuft. Relevanter Code: `src/api/rest/health.rs`, `Dockerfile`, `deploy/`.

**Behaviour.**
1. **Commit im Build:** `Dockerfile` nimmt `ARG FOODLY_COMMIT=unknown` und setzt ihn als Umgebungsvariable im
   Laufzeit-Image. `deploy/docker-compose.prod.yml` reicht `FOODLY_COMMIT` als Build-Arg durch (Wert aus der Umgebung,
   Standard `unknown`).
2. **`GET /api/v1/health`** antwortet `200 {"status":"ok","commit":"<sha>"}` bzw. `503 {"status":"db_unavailable",
   "commit":"<sha>"}`. `commit` ist der volle SHA oder `unknown` (z. B. bei `cargo run`). Doku in `02_API_Design.md`.
3. **`deploy/auto-update.sh`** (Bash, `set -euo pipefail`, läuft im geklonten Repo auf der VM):
   - `git fetch origin production`; ist `origin/production` gleich dem laufenden Stand (Datei
     `deploy/.deployed-commit`, gitignored), Ende ohne Ausgabe.
   - Sonst: `git checkout --detach origin/production`, dann `FOODLY_COMMIT=<sha> docker compose -f
     docker-compose.prod.yml --env-file .env.prod build`. Schlägt der Build fehl: Meldung, Exit ≠ 0, der alte
     Container läuft weiter, `.deployed-commit` bleibt alt (nächster Lauf versucht es erneut).
   - Nach erfolgreichem Build `up -d`, dann bis zu 3 Minuten `/api/v1/health` über das Compose-Netz abfragen (z. B.
     `docker compose exec backend` oder `curl` gegen Caddy mit `--resolve`), bis `commit` = neuer SHA und `status` =
     `ok`. Erst dann `.deployed-commit` schreiben. Sonst Meldung und Exit ≠ 0.
   - Sperre gegen Doppellauf (`flock`).
   - Ausgaben gehen ins Journal (systemd).
4. **`deploy/systemd/foodly-update.service`** (oneshot, User `ubuntu`, ruft das Skript) und
   **`foodly-update.timer`** (alle 5 Minuten, `Persistent=true`).
5. `deploy/README.md` oder `README.md` (Abschnitt Produktion): Einrichtung in drei Befehlen (Units kopieren,
   `systemctl enable --now foodly-update.timer`, Log mit `journalctl -u foodly-update`), Hinweis „Release = PR main →
   production mergen“.

**Acceptance criteria.**
1. Test für den Handler: `commit` steht in der 200- und in der 503-Antwort; ohne Variable `unknown`.
2. `docker build --build-arg FOODLY_COMMIT=abc .` → das laufende Image liefert `"commit":"abc"`. (Falls Docker im
   Worker nicht läuft: als „nicht lokal prüfbar“ im PR kennzeichnen.)
3. `shellcheck deploy/auto-update.sh` ohne Befund (falls shellcheck verfügbar; sonst `bash -n`).
4. Trockentest des Skripts ist möglich: `DRY_RUN=1` zeigt nur, was es tun würde (fetch-Vergleich, kein build/up).
5. `scripts/check.sh` grün; kein `.github/workflows/`.

**Non-goals.** Keine GitHub Action, kein automatisches Zurückrollen auf den alten Commit, kein Deploy von `main`.

---

## BD2 (#484) — deploy-fe.sh: Deploy auch von `production`, für den Workflow vorbereitet

> Aus dem Plan `docs/superpowers/plans/2026-12-14-production-deploy.md`, Entscheidung 0007.
> **Keine Workflow-Datei anlegen** (`.github/workflows/` bleibt für Agenten tabu, die Datei committet Kolja).

**Context.** `scripts/deploy-fe.sh` erlaubt den Upload nur vom Branch `main`. Künftig ruft ein GitHub-Workflow das
Skript bei Push auf `production` auf (dort gibt es keine `.env.deploy.local`; Werte kommen aus der Umgebung,
`wrangler` meldet sich über `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` an).

**Behaviour.**
- Upload erlaubt von `main` und `production`; andere Branches weiter abgelehnt (Meldung nennt beide). `--dry-run`
  wie bisher auf jedem Branch.
- Pages-Ziel bleibt `--branch main` (Production-Umgebung des Pages-Projekts), egal von welchem Git-Branch.
- `wrangler pages deploy` bekommt `--commit-hash "$(git rev-parse HEAD)"` und `--commit-dirty=false`, damit die
  Pages-Übersicht den echten Commit zeigt.
- Ist `CLOUDFLARE_API_TOKEN` gesetzt, braucht es kein `wrangler login` (Kommentar im Skriptkopf ergänzen).
- `docs/deployment.md` Abschnitt 3 ist schon auf den neuen Ablauf umgestellt (Lead); nur falls etwas nicht stimmt,
  anpassen.

**Acceptance criteria.**
1. Auf `production` läuft das Skript bis zum Upload (mit `--dry-run` geprüft; zusätzlich ein kleiner Test oder ein
   im PR beschriebener Lauf mit einem Stub-`npx`, der zeigt, dass `--branch main --commit-hash <sha>` übergeben wird).
2. Auf einem Feature-Branch bricht der Upload mit „deploy only from main or production“ ab.
3. Ohne `.env.deploy.local`, nur mit `FOODLY_API_URL`/`CF_PAGES_PROJECT` in der Umgebung, läuft `--dry-run` durch.
4. Lokale Checks grün (`npm ci`, `npm run build`, `npm test -- --passWithNoTests`, `npm run format:check`,
   `npm run lint`).

**Non-goals.** Keine Workflow-Datei, keine Änderung am Build selbst.

---

## Für Kolja (kein Issue)

1. **Cloudflare-Token:** Dashboard → My Profile → API Tokens → Create Token → „Custom token“: Permission
   *Account → Cloudflare Pages → Edit*, Account Resources: nur euer Konto. Account-ID steht auf der Übersichtsseite
   (rechts unten bei Workers & Pages).
2. **GitHub-Secrets** im FE-Repo (Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN`,
   `CLOUDFLARE_ACCOUNT_ID`. Als **Variables** (nicht geheim): `FOODLY_API_URL=https://foodly-api.kolja-kempe.com/api/v1`,
   `CF_PAGES_PROJECT=<Projektname>`.
3. **Branches anlegen:** in beiden Repos `production` auf dem aktuellen `main` (GitHub → Branches → New branch).
   Optional Branch-Schutz: nur per PR.
4. **Workflow-Datei** (nach dem Merge von BD2 #484) mit Claude auf dem Laptop auf `main` committen, Inhalt:

```yaml
# Only exception to decision 0004 (see 0007): deploys the frontend on push to production. No CI here.
name: deploy-fe
on:
  push:
    branches: [production]
concurrency:
  group: deploy-fe
  cancel-in-progress: false
permissions:
  contents: read
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - run: scripts/deploy-fe.sh
        env:
          FOODLY_API_URL: ${{ vars.FOODLY_API_URL }}
          CF_PAGES_PROJECT: ${{ vars.CF_PAGES_PROJECT }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
```

   Danach `main` nach `production`
   mergen, damit die Datei auch dort liegt (der Workflow läuft aus dem `production`-Stand).
5. **VM:** nach dem Merge von BD1 #483 einmal `deploy/README.md` folgen (Timer einschalten).
