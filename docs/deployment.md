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
  kostenlose Cloudflare-Zertifikat greift). Den SPA-Fallback liefert Pages von selbst, solange es oben in `dist/` keine
  `404.html` gibt; die Regel in `public/_redirects` verwirft Pages als Endlosschleife (Hinweis von wrangler).
  Die Git-Integration von Pages bleibt aus: Ein Push auf `main` deployt nichts.
- Fehlende Dateien unter `/assets/` beantwortet Pages wegen `public/assets/404.html` mit `404` und
  `Cache-Control: no-store` statt mit `index.html`, `200` und `immutable` (#860,
  [Pages-Doku](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering)).
  `deploy-fe.sh` bricht ab, wenn die Datei fehlt oder oben eine `404.html` liegt. Nach einem Deploy prüfen:
  `curl -I https://foodly.kolja-kempe.com/assets/gibt-es-nicht.css` → `404`, `/recipes/12` → `200`
  (im Browser, `curl` bekommt dort eine Challenge). Nie eine noch nicht deployte `/assets/`-Adresse abrufen, solange
  der alte Stand live ist: Der Edge-Cache behält das HTML. Einmal nach dem ersten Deploy mit #860 und immer, wenn ein
  Asset als `text/html` kommt: im Cloudflare-Dashboard den Cache der Zone leeren (Caching → Purge Everything).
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
  cp .env.deploy.example .env.deploy.local    # FOODLY_API_URL=https://foodly-api.kolja-kempe.com/api/v1, FOODLY_APP_URL, CF_PAGES_PROJECT
  scripts/deploy-fe.sh --dry-run              # baut und prüft nur (kein Mock-Code, API-URL im Bundle)
  scripts/deploy-fe.sh                        # baut, prüft, lädt per wrangler pages deploy hoch
  ```
  Das Skript verlangt einen sauberen Arbeitsbaum und eine `https://`-URL und lädt nur von `main` oder `production`
  hoch (immer in die Pages-Production-Umgebung, mit dem Commit-Hash). Vorher `git pull`: Das Skript prüft nicht, ob
  der lokale Branch dem Remote entspricht. Ohne `FOODLY_BUILD_APK=1` übernimmt es die live liegende APK (Abschnitt 7). Ein Lauf von `main` ist nur für den Notfall: Er ersetzt die Live-Seite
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

## 6. Release über `production` (Entscheidungen 0007, 0009)

`main` ist der Entwicklungsstand, `production` ist live.

**Versionen und Ablauf (0009):** Schema `0.MINOR.PATCH`, Quelle FE `package.json`, Backend `Cargo.toml`, Notizen in
`CHANGELOG.md`. Der Lead entscheidet den Zeitpunkt und öffnet die PRs: erst `lead/release-vX.Y.Z` → `main` (Version
und Changelog), dann `main` → `production` mit Titel „release to prod vX.Y.Z“, Zusammenfassung und Testcheckliste.
Gemergt wird nur von Kolja oder Daniel, wie unten beschrieben. Immer ganz `main`, keine Cherry-Picks.

Die Owner mergen so: Einrichtung (Token, Secrets, Branches, Workflow, VM-Timer):
`docs/superpowers/plans/2026-12-14-production-deploy.md`, Abschnitt „Für Kolja“.

1. **Backend:** im Fork PR `main` → `production` mergen (Merge-Commit). Der Timer auf der VM baut innerhalb von
   ~5 Minuten neu (`journalctl -u foodly-update`).
2. **Prüfen:** `curl https://foodly-api.kolja-kempe.com/api/v1/health` zeigt `"commit"` = neuer SHA aus `production`.
3. **Frontend:** im FE-Repo PR `main` → `production` mergen. Der Workflow `deploy-fe` baut und lädt hoch
   (GitHub → Actions; Pages zeigt den Commit).

Hat sich nur das FE geändert, entfallen 1 und 2.

## 7. Android-APK bei jedem Release (#560)

Jeder Deploy legt die signierte Android-App neben das Web-FE: `https://foodly.kolja-kempe.com/app/foodly.apk` und
`/app/version.json`. Die APK ist öffentlich, die Registrierung braucht weiter einen Einladungscode.

- **`scripts/build-apk.sh <ordner>`** baut sie: `build:native` als REST-Build (`FOODLY_API_URL`, `FOODLY_APP_URL`;
  dieselben Prüfungen wie der Web-Build: kein Mock-Code, API-URL im Bundle), `npx cap sync android`,
  `./gradlew assembleRelease`, dann `zipalign` und `apksigner` aus den neuesten `$ANDROID_HOME/build-tools` und
  `apksigner verify`. Ergebnis: `foodly.apk`, `bundle-<versionCode>.zip` (der Web-Teil für Live-Updates, #563) und
  `version.json` im Ordner. Das Skript überschreibt `dist/`. Vorher prüft es `android/shell-version` und bricht ab,
  wenn sich die native Hülle seit der letzten Erhöhung geändert hat (`docs/native.md`, Live-Updates).
- **Version:** `versionCode` = `git rev-list --count HEAD` (wächst mit jedem Merge nach `production`; das Skript bricht
  bei ≤ 1 ab, also bei einem flachen Klon), `versionName` = `"version"` aus `package.json` (`X.Y.Z`, Entscheidung 0009;
  sonst bricht das Skript ab), daneben als Build-Kennung `build` = `JJJJ.MM.TT-<kurz-sha>` (Commit-Datum, UTC). Gradle bekommt
  beides als `-PfoodlyVersionCode`/`-PfoodlyVersionName`; ohne bleibt es bei 1/„1.0“ (Debug-Builds).
- **`version.json`:** `{ versionName, build, versionCode, shellVersion, commit, date, sha256, size, bundleVersion, bundleUrl,
  bundleSha256, minShellVersion }`. `shellVersion` und `bundleVersion` sind gleich `versionCode`; `date` ist das
  Commit-Datum (ISO, UTC); `minShellVersion` ist die älteste APK, in der das Bundle läuft (#563).
- **Signierschlüssel:** RSA 4096, Alias `foodly`, nur bei Kolja. **Alle Releases brauchen denselben Schlüssel**, sonst
  installiert Android kein Update. Das Skript liest ihn nur aus der Umgebung: `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS` (Standard `foodly`). Der Keystore wird erst
  zum Signieren in ein `mktemp`-Verzeichnis dekodiert (nur für den Benutzer lesbar), gleich danach gelöscht und per
  `trap` auch bei Fehler oder Abbruch. Die Passwörter gehen als `--ks-pass env:…`/`--key-pass env:…` an `apksigner`,
  nie als Argument. Kein `set -x`. Nie in `.env.deploy.local` eintragen.
- **Pages-Limit:** 25 MiB pro Datei, das Skript bricht bei einer größeren APK oder ZIP ab (heute ~9 MB bzw. ~1 MB).
- **Header** (`dist/_headers`, `src/securityHeaders.ts`): `/app/foodly.apk` mit
  `Content-Type: application/vnd.android.package-archive`, `/app/version.json` mit `Cache-Control: no-cache` und
  `Access-Control-Allow-Origin: *` (die App liest die Datei von ihrem eigenen Origin). `deploy-fe.sh` prüft beide Regeln.

**Im FE (#561):** Das Profil zeigt im Android-Browser „App herunterladen“ (Link auf `/app/foodly.apk`) und liest die
Größe aus `version.json` (`foodly.appRelease()`, `src/api/appRelease.ts`). Fehlt `/app/` auf dem Server (404 oder die SPA-Seite aus
`_redirects`), entfällt der Abschnitt, sonst würde der Link `index.html` als APK laden; bei anderen Fehlern (offline,
Serverfehler) entfällt nur die Größe.
Unten im Profil steht die Release-Version aus `package.json` („Version 0.5.0“, #736), darunter die Build-Kennung
(„Build JJJJ.MM.TT · <kurz-sha>“, `src/buildVersion.ts`), in der App die `versionName` der APK, wenn sie abweicht
(„App-Hülle …“), und „Server X.Y.Z“ aus `GET /api/v1/health` → `version`, sobald das Backend sie liefert.

**Einbindung in `deploy-fe.sh`.** Cloudflare Pages ersetzt mit jedem Upload den ganzen Stand, die APK muss also in
jeden Upload.

- `FOODLY_BUILD_APK=1` (der Workflow): erst `build-apk.sh` in einen temporären Ordner außerhalb von `dist/`, dann der
  Web-Build wie bisher, dann APK, ZIP und `version.json` nach `dist/app/`, prüfen, hochladen.
- Ohne (Handbetrieb, Notfall): Das Skript lädt `/app/version.json` und `/app/foodly.apk` von `$FOODLY_APP_URL`, prüft
  sha256 und Größe und legt beide unverändert nach `dist/app/`; nennt `version.json` ein Bundle, ebenso die ZIP
  (geprüft gegen `bundleSha256`). Liefert Pages statt JSON die SPA-Seite, gibt es noch
  keine APK: Hinweis, Deploy ohne `/app/`. Jeder andere Fehler (Netz, HTTP-Status, Prüfsumme) bricht ab, damit ein
  Web-Deploy die APK nie löscht.
- **Cloudflare-Challenge:** Am 16.12.2026 beantwortete `foodly.kolja-kempe.com` Anfragen ohne Browser (`curl` aus
  einem Rechenzentrum) mit einer Challenge (`403`, `cf-mitigated: challenge`). Dann bricht der Handbetrieb mit einer
  Meldung ab. Abhilfe: in Cloudflare (Security → WAF bzw. Bot-Einstellungen) `/app/*` von der Challenge ausnehmen,
  oder von Hand mit `FOODLY_BUILD_APK=1` deployen. Die Ausnahme braucht „Nach Updates suchen“ (#562) ohnehin: die App
  liest `version.json` per `fetch`, eine Challenge lässt die Prüfung scheitern (Hinweis im Profil, `docs/native.md`).
  Die Live-Updates (#563) brauchen sie auch: `version.json` und die ZIP (nativ geladen, ohne Browser) ohne Challenge.

**Lokal bauen** (Kolja, Laptop): JDK 21 (Gradle 8.14.3 läuft nicht mit neueren JDKs, das Skript bricht sonst ab;
`JAVA_HOME` darauf setzen) und das Android-SDK (Android Studio, `ANDROID_HOME`, Platform 36, Build-Tools).

```bash
export JAVA_HOME=…/jdk-21 ANDROID_HOME=~/Library/Android/sdk   # bzw. ~/Android/Sdk unter Linux
export ANDROID_KEYSTORE_BASE64=$(base64 < foodly-release.jks | tr -d '\n')
read -rs ANDROID_KEYSTORE_PASSWORD && read -rs ANDROID_KEY_PASSWORD && export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD
FOODLY_BUILD_APK=1 scripts/deploy-fe.sh --dry-run   # dist/app/foodly.apk und version.json; ohne --dry-run hochladen
scripts/build-apk.sh /tmp/apk                       # nur die APK
```

**Ausschnitt für `.github/workflows/deploy-fe.yml`** (trägt Kolja ein, Agenten ändern die Datei nicht, 0007). Volle
Historie für `versionCode`, Temurin 21, `FOODLY_BUILD_APK` und die Secrets/Variablen. Das Android-SDK ist auf
`ubuntu-latest` vorinstalliert (`ANDROID_HOME` gesetzt); fehlende Pakete lädt Gradle selbst.

> **Reihenfolge:** Den Ausschnitt eintragen, **bevor** dieser Stand nach `production` geht. `deploy-fe.sh` verlangt
> jetzt `FOODLY_APP_URL` und lädt ohne `FOODLY_BUILD_APK=1` die live liegende APK; mit dem alten Workflow bricht der
> nächste Deploy ab (auch das Web-FE).

Ein Deploy mit `FOODLY_BUILD_APK=1` von `main` (Notfall) bekommt die Commit-Anzahl von `main`. Ein späterer Stand aus
`production` mit kleinerer Zahl wäre für Android ein Downgrade und ließe sich nicht als Update installieren; im
normalen Ablauf (`main` per Merge-Commit nach `production`) passiert das nicht.

```yaml
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0 # versionCode = commit count (scripts/build-apk.sh)
      - uses: actions/setup-node@v5
        with:
          node-version-file: .nvmrc
          cache: npm
      - uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: '21'
          cache: gradle
      - run: npm ci
      - run: scripts/deploy-fe.sh
        env:
          FOODLY_API_URL: ${{ vars.FOODLY_API_URL }}
          FOODLY_APP_URL: ${{ vars.FOODLY_APP_URL }}
          CF_PAGES_PROJECT: ${{ vars.CF_PAGES_PROJECT }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          FOODLY_BUILD_APK: '1'
          ANDROID_KEYSTORE_BASE64: ${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          ANDROID_KEYSTORE_PASSWORD: ${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          ANDROID_KEY_PASSWORD: ${{ secrets.ANDROID_KEY_PASSWORD }}
          ANDROID_KEY_ALIAS: ${{ vars.ANDROID_KEY_ALIAS }}
```

Prüfen nach dem ersten Lauf: `curl -sI https://foodly.kolja-kempe.com/app/foodly.apk` (Typ), `version.json` im
Browser, die APK auf dem Handy über die installierte erste Release-APK installieren (Update ohne Deinstallation =
derselbe Schlüssel).

## Umzug

Neue Maschine (beliebiger Anbieter, arm64 oder x86) → Schritt 2–4 → Restore aus R2 → DNS umstellen.
