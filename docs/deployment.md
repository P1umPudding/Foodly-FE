# Deployment — Foodly auf Oracle Cloud Free (ARM)

Entscheidung: `docs/decisions/0006-backend-fork-oracle.md`. Dieses Dokument ist die Anleitung für Kolja und Daniel.
Schritt 1–3 macht ihr einmal von Hand. Die Dateien für Schritt 4 (Compose, Caddy, Backup) entstehen in den
Issues aus `docs/superpowers/plans/2026-12-13-backend-hosting.md`.

> Preise und Free-Tier-Grenzen: Stand Dezember 2026 nach Wissen des Leads, vor der Anmeldung auf
> oracle.com/cloud/free prüfen.

## Aufbau

```
Browser ── https://foodly.kolja-kempe.com ──▶ Cloudflare Pages (FE, statisch, Free)
   │
   └─ https://foodly-api.kolja-kempe.com/api/v1 ─┐   (auch die native App)
                                                 ▼
┌──────────── Oracle ARM-VM (Ubuntu 24.04, arm64) ────────────┐
│  caddy  :80/:443  foodly-api.kolja-kempe.com → backend:8080  │
│  backend    Rust/Axum, Volume: Bilder                       │
│  postgres   Volume: Daten                                    │
│  Backup-Timer (nachts) → Cloudflare R2 (verschlüsselt)      │
└──────────────────────────────────────────────────────────────┘
```

## 1. Oracle-Konto

1. Auf oracle.com/cloud/free ein Konto anlegen. **Home-Region wählen, sie lässt sich danach nicht mehr ändern.**
   Eine EU-Region, möglichst nicht Frankfurt oder Amsterdam (dort ist ARM-Kapazität oft knapp), z. B. Stockholm,
   Mailand oder Madrid.
2. Konto auf **Pay As You Go** umstellen (Billing → Upgrade). Die Always-Free-Kontingente bleiben kostenlos, ihr
   bekommt eher ARM-Kapazität, und ungenutzte VMs werden nicht mehr zurückgefordert.
3. **Budget-Alarm** anlegen: Billing → Budgets, Betrag 1 €, Benachrichtigung an beide.

## 2. VM

Ausführliche Schritt-für-Schritt-Anleitung mit Härtung (SSH, fail2ban, Firewall, Updates, Backend, Timer):
[`docs/vm-setup.md`](vm-setup.md). Kurzfassung:

1. Compute → Instances → Create: Image **Ubuntu 24.04 (aarch64)**, Shape **VM.Standard.A1.Flex**, 2 OCPU, 12 GB RAM,
   Boot-Volume 100 GB. SSH-Schlüssel hinterlegen. Der Rest des Kontingents (2 OCPU, 12 GB) bleibt frei.
2. Netzwerk: In der Security List des Subnetzes eingehend TCP 80 und 443 erlauben (22 ist schon offen).
   Auf der VM zusätzlich die iptables-Regeln von Ubuntu öffnen:
   ```bash
   sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
3. Docker installieren (`curl -fsSL https://get.docker.com | sh`, dann `sudo usermod -aG docker ubuntu`).
4. Automatische Sicherheitsupdates: `sudo apt install unattended-upgrades`.

## 3. Domain und Cloudflare Pages

Domain `kolja-kempe.com` (DNS bei Cloudflare). Festgelegt von Kolja am 2026-12-13:

| Was | Adresse |
|---|---|
| Frontend (Cloudflare Pages) | `https://foodly.kolja-kempe.com` |
| API (VM, Caddy) | `https://foodly-api.kolja-kempe.com/api/v1` |


- DNS: `foodly-api` als **A-Record auf die öffentliche IP der VM**. Liegt das DNS bei Cloudflare, den Eintrag auf
  „DNS only“ (graue Wolke) stellen, damit Caddy das Zertifikat selbst holen kann und Uploads nicht durch den
  Cloudflare-Proxy laufen.
- Cloudflare Pages: Projekt für das FE mit `foodly.kolja-kempe.com` als Custom Domain (eine Ebene, damit das
  kostenlose Cloudflare-Zertifikat greift). SPA-Fallback liefert schon
  `public/_redirects`. Die Git-Integration von Pages bleibt aus: Ein Push auf `main` deployt nichts.
- Security-Header (#498): Der Web-Build schreibt `dist/_headers` (Plugin in `vite.config.ts`, Inhalt aus
  `src/securityHeaders.ts`): CSP, `X-Frame-Options: DENY`, HSTS, Permissions-Policy, Referrer-Policy, `nosniff`. Der
  API-Origin für `img-src`/`connect-src` kommt aus `VITE_API_URL` (relativ: nur `'self'`), der `sha256`-Hash des
  Theme-Inline-Scripts aus der gebauten `index.html`. `deploy-fe.sh` bricht ab, wenn die Datei, ein Header oder der
  API-Origin fehlt. Der native Build bekommt keine Datei. Eine neue Fremd-Quelle (Fonts, Bilder, Requests an einen
  anderen Host) muss in `src/securityHeaders.ts` freigegeben werden, sonst blockiert der Browser sie.
- **Normalfall:** Release über den Branch `production` (Abschnitt 6, Entscheidung 0007).
- Von Hand (Notfall, oder bevor der Workflow steht) mit `scripts/deploy-fe.sh` (BH5, #471):
  ```bash
  npx wrangler login                          # einmal pro Rechner (entfällt mit CLOUDFLARE_API_TOKEN + _ACCOUNT_ID)
  cp .env.deploy.example .env.deploy.local    # FOODLY_API_URL=https://foodly-api.kolja-kempe.com/api/v1, CF_PAGES_PROJECT
  scripts/deploy-fe.sh --dry-run              # baut und prüft nur (kein Mock-Code, API-URL im Bundle)
  scripts/deploy-fe.sh                        # baut, prüft, lädt per wrangler pages deploy hoch
  ```
  Das Skript verlangt einen sauberen Arbeitsbaum und eine `https://`-URL und lädt nur von `main` oder `production`
  hoch (immer in die Pages-Production-Umgebung, mit dem Commit-Hash). Vorher `git pull`: Das Skript prüft nicht, ob
  der lokale Branch dem Remote entspricht. Ein Lauf von `main` ist nur für den Notfall: Er ersetzt die Live-Seite
  durch den Entwicklungsstand, `production` bleibt dahinter. Danach `production` per PR nachziehen. `wrangler` läuft nur über `npx` und steht
  nicht in `package.json`. Die native App gegen denselben Server: `docs/native.md`, „REST-Build gegen den Server“.

## 4. Backend starten (nach BH1)

```bash
git clone https://github.com/Stortox/foodly-backend.git && cd foodly-backend/deploy
cp .env.prod.example .env.prod   # Postgres-Passwort und Secrets eintragen (siehe Datei), dazu:
#   API_DOMAIN=foodly-api.kolja-kempe.com
#   CORS_ALLOWED_ORIGINS=https://foodly.kolja-kempe.com,capacitor://localhost,https://localhost
FOODLY_COMMIT=$(git rev-parse HEAD) docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
curl https://foodly-api.kolja-kempe.com/api/v1/health   # {"status":"ok","commit":"<sha>"}
```

Secrets (`JWT_SECRET`, `PASSWORD_PEPPER`) einmal mit `openssl rand -hex 32` erzeugen und in `.env.prod` eintragen.
**Den Pepper nie ändern**, sonst passen alle Passwort-Hashes nicht mehr. `.env.prod` gehört ins Backup.

Update: automatisch aus `production` per Timer (Abschnitt 6, nach BD1; Einrichtung im Backend-README, „Releases“).
Der Timer lässt den Klon auf einem losgelösten `production`-Commit stehen, `git pull` geht dann nicht mehr. Von Hand
(Notfall): `git fetch origin && git checkout --detach origin/production && FOODLY_COMMIT=$(git rev-parse HEAD) docker
compose -f docker-compose.prod.yml --env-file .env.prod up -d --build`. Ohne `FOODLY_COMMIT` meldet `/health`
`"commit":"unknown"`.

## 5. Backups (nach BH4)

Nächtlich `pg_dump` plus Bilder-Volume plus `.env.prod`, verschlüsselt mit restic nach Cloudflare R2 (10 GB frei).
Einrichtung und **Restore-Probe** stehen in `deploy/BACKUP.md` im Backend-Repo. Ohne erfolgreiche Restore-Probe gilt
das Backup als nicht vorhanden.

## 6. Release über `production` (Entscheidung 0007)

`main` ist der Entwicklungsstand, `production` ist live. Einrichtung (Token, Secrets, Branches, Workflow, VM-Timer):
`docs/superpowers/plans/2026-12-14-production-deploy.md`, Abschnitt „Für Kolja“.

1. **Backend:** im Fork PR `main` → `production` mergen (Merge-Commit). Der Timer auf der VM baut innerhalb von
   ~5 Minuten neu (`journalctl -u foodly-update`).
2. **Prüfen:** `curl https://foodly-api.kolja-kempe.com/api/v1/health` zeigt `"commit"` = neuer SHA aus `production`.
3. **Frontend:** im FE-Repo PR `main` → `production` mergen. Der Workflow `deploy-fe` baut und lädt hoch
   (GitHub → Actions; Pages zeigt den Commit).

Hat sich nur das FE geändert, entfallen 1 und 2.

## Umzug

Neue Maschine (beliebiger Anbieter, arm64 oder x86) → Schritt 2–4 → Restore aus R2 → DNS umstellen.
