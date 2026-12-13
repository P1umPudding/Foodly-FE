# Eigenes Backend + Hosting (Oracle ARM) — Issue-Plan

> Freigegeben von Daniel am 2026-12-13 (Rahmen „So übernehmen“). Entscheidung: `docs/decisions/0006-backend-fork-oracle.md`,
> Anleitung: `docs/deployment.md`. Die Abschnitte BH0–BH5 sind die Issue-Texte; der Titel ist jeweils die Überschrift
> ohne „BHx —“.

Alle Issues liegen im FE-Repo. Backend-Issues tragen das Label `backend`; ihr PR geht an `Stortox/foodly-backend`
(Branch `agent/issue-<n>` von `main`), das Issue verlinkt ihn. Lokale Checks für Backend-PRs (statt CI):
`cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` gegen ein lokales Postgres
(`DATABASE_URL`). Keine `Co-Authored-By`-Zeile, keine GitHub Actions.

## Reihenfolge

| # | Titel | Repo | Labels | Hängt an |
|---|---|---|---|---|
| BH0 (#466) | Worker-Zugang zum Backend-Fork einrichten | – (Owner) | `setup` | – |
| BH1 (#467) | Backend: Produktions-Stack (Dockerfile arm64, /health, Compose mit Caddy für api.<domain>) | BE | `agent-ready`, `backend` | BH0 |
| BH2 (#468) | Backend: Registrierung nur mit Einladungscode | BE | `agent-ready`, `backend` | BH0 (parallel zu BH1, andere Dateien) |
| BH3 (#469) | Registrieren: Feld „Einladungscode“ | FE | `agent-ready`, `ui` | BH2 |
| BH4 (#470) | Backend: Nächtliches Backup nach Cloudflare R2 mit Restore-Probe | BE | `agent-ready`, `backend` | BH1 |
| BH5 (#471) | Frontend auf Cloudflare Pages ausliefern (Deploy-Skript, native REST-Build) | FE | `agent-ready` | BH1 |

Danach (eigener Breakdown): die Backend-Funktionen aus `docs/backend-questions.md` in dieser Reihenfolge:
#16 Sortierung nach Datum (→ FE #369), #29 Favoriten (→ #289), #11 Bewertungen (→ #49), B19 Rezeptzahl, #12 Teilen,
#13 Gruppen, #28 Import (→ #398), B21–B24.

---

## BH0 — Worker-Zugang zum Backend-Fork einrichten

**Für Kolja/Daniel, kein Worker.** Ohne diese Schritte kann kein Backend-Issue starten.

1. Skaile-GitHub-App: `Stortox/foodly-backend` zur Installation hinzufügen, mit Schreibrecht (Contents, Pull requests).
2. In der Jobbeschreibung der Issue-Worker (und beim Dispatcher) eine Verbindung zum Fork ergänzen, **lesend und
   schreibend**.
3. Im Fork unter Settings → Actions „Disable actions“ wählen (0004 gilt auch hier).
4. Probe: Ein Worker kann im Fork einen Branch `agent/issue-<n>` pushen und einen PR öffnen.

Erledigt, wenn 4. geklappt hat; dann Kommentar im Issue und schließen.

---

## BH1 — Backend: Produktions-Stack (Dockerfile arm64, /health, Compose mit Caddy)

**Context.** Das Backend läuft bisher nur lokal (`cargo run`, `docker-compose.yml` nur mit Postgres). Ziel-Host ist
eine Oracle-ARM-VM (Ubuntu 24.04, arm64, `docs/deployment.md` im FE-Repo). Das FE liegt auf Cloudflare Pages unter
`<domain>`; die API läuft unter `api.<domain>` auf der VM, Caddy macht dort HTTPS (Entscheidung Daniel, 2026-12-13). Relevanter Code: `src/main.rs` (Bind-Adresse aus
`SERVER_ADDRESS`/`SERVER_PORT`, Default `127.0.0.1`), `src/secrets.rs` (erzeugt fehlende Secrets und schreibt sie in
`.env`, im Container nicht gewollt), `src/lib.rs` (`RATE_LIMIT_MODE`, `TRUSTED_PROXIES`, `CORS_ALLOWED_ORIGINS`).

**Goal.** `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build` startet auf
einer arm64- oder x86-Maschine Caddy, Backend und Postgres mit HTTPS für `api.<domain>`.

**Behaviour.**
- `Dockerfile` im Repo-Root, mehrstufig: Build mit dem offiziellen Rust-Image, Laufzeit-Image schlank (z. B.
  `debian:bookworm-slim`, nicht root), enthält `foodly-backend` und `seed`. Baut nativ auf arm64 und x86 (kein
  Cross-Compile nötig, gebaut wird auf dem Host).
- `GET /api/v1/health` ohne Auth: `200 {"status":"ok"}`, wenn die Datenbank erreichbar ist (eine Pool-Verbindung,
  `SELECT 1`), sonst `503 {"status":"db_unavailable"}`. Nicht rate-limitiert. Dokumentiert in `02_API_Design.md`.
- `deploy/docker-compose.prod.yml`:
  - `postgres` (Version wie `docker-compose.yml`), benanntes Volume, **kein** veröffentlichter Port, Healthcheck.
  - `backend` aus dem `Dockerfile`, `SERVER_ADDRESS=0.0.0.0`, `IMAGE_STORAGE_PATH=/data/images` auf benanntem
    Volume, `RATE_LIMIT_MODE=proxy`, `TRUSTED_PROXIES` = das Compose-Netz, startet nach gesundem Postgres,
    Healthcheck auf `/api/v1/health`, kein veröffentlichter Port.
  - `caddy` (offizielles Image) mit Ports 80/443, Volumes für Zertifikate und `deploy/Caddyfile`.
  - `restart: unless-stopped` für alle.
- `deploy/Caddyfile`: Site `{$API_DOMAIN}`, alles → `backend:8080`; gzip/zstd an; Request-Body-Limit passend zum
  Upload-Limit des Backends. Kein FE-Hosting auf der VM.
- `deploy/.env.prod.example`: `API_DOMAIN` (z. B. `api.example.de`), `POSTGRES_*`, `DATABASE_URL` passend zum
  Compose-Dienst, `JWT_SECRET` und `PASSWORD_PEPPER` leer mit Hinweis `openssl rand -hex 32`,
  `CORS_ALLOWED_ORIGINS=https://example.de,capacitor://localhost,https://localhost` (FE auf Pages + native App, B20). In Produktion müssen beide Secrets gesetzt sein: Ist `.env` nicht beschreibbar, bricht der Start
  mit klarer Meldung ab, statt still Secrets zu erzeugen, die beim nächsten Neustart weg wären.
- `.github/workflows/` und Dependabot-Konfiguration für Actions entfernen (0004); in `CONTRIBUTING.md` die drei
  lokalen Checks als Pflicht vor jedem PR.
- `scripts/check.sh` führt die drei Checks nacheinander aus und bricht beim ersten Fehler ab.
- `README.md`: Abschnitt „Produktion“ mit Verweis auf `deploy/` (kurz, die Anleitung steht im FE-Repo).

**Acceptance criteria.**
1. `docker build .` läuft durch; das Image startet mit `DATABASE_URL` auf ein Postgres und antwortet auf `/api/v1/health` mit 200.
2. Ohne erreichbare Datenbank antwortet `/api/v1/health` mit 503 (Integrationstest oder Unit-Test des Handlers).
3. `docker compose -f deploy/docker-compose.prod.yml config` ist gültig; nur Caddy veröffentlicht Ports.
4. Mit `API_DOMAIN=localhost` liefert `curl -k https://localhost/api/v1/health` 200; ein Preflight
   (`OPTIONS` mit `Origin: https://example.de` und `Access-Control-Request-Headers: authorization`) wird erlaubt, einer mit
   fremdem Origin nicht.
5. Rate-Limit sieht hinter Caddy die echte Client-IP (Test für `RATE_LIMIT_MODE=proxy` mit `TRUSTED_PROXIES`
   existiert oder wird ergänzt).
6. Fehlen `JWT_SECRET`/`PASSWORD_PEPPER` und ist `.env` nicht beschreibbar, beendet sich der Prozess mit einer Meldung,
   die die Variable nennt.
7. `scripts/check.sh` läuft grün; kein `.github/workflows/` mehr im Repo.

Falls der Worker Docker nicht ausführen kann: AK 1, 3 und 4 als „nicht lokal prüfbar“ im PR kennzeichnen, die Owner
prüfen sie auf der VM. AK 2, 5, 6, 7 sind Pflicht.

**Non-goals.** Kein Deploy auf die VM, keine Backups (BH4), keine Änderung an Endpunkten außer `/health`, kein S3.

---

## BH2 — Backend: Registrierung nur mit Einladungscode

**Context.** `POST /api/v1/auth/register` (`src/api/rest/auth.rs`) ist offen: Jeder, der die URL kennt, kann ein Konto
anlegen. Die Owner wollen steuern, wer Zugriff bekommt (Daniel, 16.11.). Vor dem öffentlichen Hosting Pflicht.

**Goal.** Konten lassen sich nur mit einem gültigen Einladungscode anlegen; die Owner erzeugen Codes per Kommando.

**Behaviour.**
- Env `REGISTRATION_MODE=invite|open|closed`, Default `invite`; ungültiger Wert → Start bricht ab (wie
  `RATE_LIMIT_MODE`). Tests und `seed` setzen, was sie brauchen.
- Migration `007_invite_codes.sql` (idempotent wie die übrigen): Tabelle `invite_codes` mit `code` (Primärschlüssel,
  Text), `created_at`, `note` (nullable), `used_by` (FK users, nullable), `used_at` (nullable). Ein Code gilt einmal.
- `RegisterPayload` bekommt `inviteCode: string` (optional im JSON, Pflicht bei `invite`).
  - `invite`: fehlender, unbekannter oder benutzter Code → `403 { error: { code: "INVITE_INVALID" } }`. Gültig →
    Konto anlegen und Code in **derselben Transaktion** als benutzt markieren (zwei gleichzeitige Registrierungen mit
    demselben Code: genau eine gewinnt).
  - `open`: Code wird ignoriert. `closed`: immer `403 { code: "REGISTRATION_CLOSED" }`.
- Neues Binary `invite`: `invite create [--count N] [--note TEXT]` gibt N neue Codes aus (zufällig, 10 Zeichen aus
  `A-Z2-9` ohne verwechselbare Zeichen); `invite list` zeigt Codes mit Status. Im Container per
  `docker compose exec backend invite create`.
- Doku in `02_API_Design.md` (Feld, Fehlercodes, Modi) und `README.md` (Codes erzeugen).

**Acceptance criteria.**
1. Mit `invite`: Registrierung ohne Code → 403 `INVITE_INVALID`; mit unbekanntem Code → 403; mit gültigem Code → 201,
   ein zweiter Versuch mit demselben Code → 403.
2. Zwei parallele Registrierungen mit demselben gültigen Code: genau eine 201 (Test).
3. `open` verhält sich wie bisher; `closed` → 403 `REGISTRATION_CLOSED`.
4. `invite create --count 3` legt drei Codes an, `invite list` zeigt sie als unbenutzt, nach Registrierung als benutzt
   mit Nutzer.
5. Bestehende API-Tests laufen weiter (sie setzen `REGISTRATION_MODE=open` oder nutzen Codes); `scripts/check.sh`
   bzw. die drei Checks grün.

**Non-goals.** Keine Admin-Oberfläche, keine E-Mail-Einladungen, kein Ablaufdatum.

---

## BH3 — Registrieren: Feld „Einladungscode“

**Context.** Nach BH2 verlangt das Backend `inviteCode` bei `POST /auth/register` und antwortet sonst mit
403 `INVITE_INVALID`. FE: `src/pages/Register.tsx`, `src/api/auth.ts` (`startSession('/auth/register', …)`), Mock in
`src/mocks`.

**Goal.** Wer einen Code hat, kann sich registrieren; ohne gültigen Code gibt es eine verständliche Meldung.

**Behaviour.**
- Feld „Einladungscode“ (Pflicht) über dem Namen, Hinweis darunter: „Foodly ist noch geschlossen. Den Code bekommst du
  von uns.“ Eingabe wird getrimmt und in Großbuchstaben gesendet. Postxl-Komponenten, Touch-Regeln aus `docs/design.md`.
- Ein Link `/register?code=ABC` füllt das Feld vor.
- 403 `INVITE_INVALID` → Fehlertext am Feld „Dieser Code ist ungültig oder schon benutzt.“;
  403 `REGISTRATION_CLOSED` → Hinweis über dem Formular „Registrieren ist gerade nicht möglich.“ Verzweigung über
  `ApiError.code`, nie über die Nachricht.
- Mock: akzeptiert jeden Code außer `UNGUELTIG` (→ `INVITE_INVALID`).

**Acceptance criteria.**
1. Ohne Code ist „Registrieren“ gesperrt bzw. zeigt den Pflichtfeld-Fehler.
2. `?code=abc12` füllt `ABC12` vor.
3. Die zwei 403-Fälle zeigen die Texte oben (Tests mit gemocktem `ApiError`).
4. Der Request enthält `inviteCode` (Test auf `foodly.auth.register`).
5. Die fünf lokalen Checks grün.

**Non-goals.** Kein Code-Generieren im FE.

---

## BH4 — Backend: Nächtliches Backup nach Cloudflare R2 mit Restore-Probe

**Context.** Datenbank und Bilder liegen nach BH1 in Docker-Volumes auf einer einzelnen VM ohne Garantie. Backups
gehen verschlüsselt nach Cloudflare R2 (S3-kompatibel, 10 GB frei).

**Goal.** Jede Nacht ein verschlüsseltes, versioniertes Backup außerhalb der VM, und ein dokumentierter, geprobter
Restore.

**Behaviour.**
- Dienst `backup` in `deploy/docker-compose.prod.yml` (Profil `backup`, kein Dauerläufer) mit restic, ausgelöst von
  einem systemd-Timer auf dem Host (Unit-Dateien in `deploy/systemd/`, täglich 03:30, mit Zufallsverzögerung).
- Ablauf: `pg_dump --format=custom` aus dem Postgres-Dienst in eine Datei, dann `restic backup` von Dump,
  Bilder-Volume und `.env.prod`; danach `restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune`.
- Konfiguration in `.env.prod`: `RESTIC_REPOSITORY=s3:https://<account>.r2.cloudflarestorage.com/<bucket>`,
  `RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; Beispielzeilen in `.env.prod.example`.
- Fehler: Exit-Code ≠ 0, Log über `journalctl`; optional `BACKUP_NOTIFY_URL` (HTTP-POST bei Fehler, z. B. ntfy).
- `deploy/BACKUP.md`: Einrichtung (R2-Bucket, API-Token, `restic init`), manueller Lauf, **Restore** auf einer leeren
  Maschine (Volumes leer → Dump einspielen → Bilder zurück → Start) und Hinweis, das restic-Passwort außerhalb der VM
  aufzubewahren.

**Acceptance criteria.**
1. `docker compose --profile backup run --rm backup` gegen ein lokales S3 (z. B. MinIO im Test-Compose) erzeugt einen
   Snapshot mit Dump, Bildern und `.env.prod`.
2. Ein Restore nach `BACKUP.md` in eine leere Umgebung stellt Nutzer, Rezepte und ein Bild wieder her (Ablauf im PR
   protokolliert; falls ohne Docker nicht lokal möglich, als Owner-Prüfung markieren).
3. Ein fehlender `RESTIC_PASSWORD` bricht mit klarer Meldung ab, ohne Teil-Upload.
4. Timer- und Service-Unit liegen in `deploy/systemd/` und sind in `BACKUP.md` beschrieben.

**Non-goals.** Kein Point-in-Time-Recovery, kein Monitoring-Dashboard.

---

## BH5 — Frontend auf Cloudflare Pages ausliefern (Deploy-Skript, native REST-Build)

**Context.** Das FE läuft auf Cloudflare Pages (Free) unter der eigenen Domain, die API nach BH1 unter
`https://api.<domain>/api/v1` (Entscheidung Daniel, 2026-12-13). Der Produktions-Build braucht deshalb eine absolute
`VITE_API_URL`; CORS erlaubt das Backend für `https://<domain>`. SPA-Fallback: `public/_redirects` (`/* /index.html 200`)
gilt auch auf Pages. Die native App braucht dieselbe URL (`.env.native.local`, `src/nativeBuild.ts`).

**Goal.** Ein Kommando baut das Web-FE gegen die echte API und veröffentlicht es auf Pages; die native App lässt sich
gegen dieselbe API bauen.

**Behaviour.**
- `scripts/deploy-fe.sh`: liest `FOODLY_API_URL` (z. B. `https://api.example.de/api/v1`) und `CF_PAGES_PROJECT` aus der
  Umgebung oder `.env.deploy.local` (gitignored), prüft sauberen Arbeitsbaum, baut mit `VITE_API_URL=$FOODLY_API_URL`
  und ohne `VITE_MOCK`, dann `npx wrangler pages deploy dist --project-name "$CF_PAGES_PROJECT" --branch main`.
  `wrangler` nur per `npx`, **nicht** in `package.json`. Bricht ab, wenn `FOODLY_API_URL` fehlt, nicht mit `https://`
  beginnt oder `dist/` Mock-Code enthält (Prüfung wie der Entry-Check in `docs/native.md`). `--dry-run` baut und
  prüft, lädt aber nicht hoch.
- Kein Auto-Deploy über die Git-Integration von Pages (ein Push auf `main` deployt weiterhin nichts, CLAUDE.md).
- `.env.deploy.example` mit den zwei Variablen.
- `docs/native.md`: Abschnitt „REST-Build gegen den Server“ mit `.env.native.local` (`VITE_MOCK=`,
  `VITE_API_URL=https://api.<domain>/api/v1`).
- `docs/deployment.md` Abschnitt 3 verweist auf das Skript (einmalig `npx wrangler login`).

**Acceptance criteria.**
1. Ohne `FOODLY_API_URL`, mit `http://…` oder bei unsauberem Arbeitsbaum bricht das Skript mit Meldung ab.
2. Ein Build mit `VITE_MOCK=1` in der Umgebung wird abgelehnt.
3. `--dry-run` erzeugt `dist/`, in dessen JS die API-URL steht, und lädt nichts hoch.
4. `package.json` bleibt ohne `wrangler`; Doku wie oben; die fünf lokalen Checks grün.

**Non-goals.** Kein CI-Deploy, keine Store-Veröffentlichung. PWA-Install (#408) ist eigenes Issue und mit der Domain
entsperrt.
