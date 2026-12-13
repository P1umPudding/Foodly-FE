# 0006 — Eigener Backend-Fork und Hosting auf Oracle Cloud Free (ARM)

Status: angenommen (Daniel, 2026-12-13)

## Kontext

Das Frontend ist dem Backend weit voraus: #49, #289, #369 und #398 warten auf Backend-Issues bei
`klassenserver7b/Foodly-backend`, auf die seit dem 13.11. niemand reagiert hat. Für B19 und B21–B24 gibt es dort
noch nicht einmal Issues. Außerdem gibt es kein Hosting, deshalb ruhen PWA (#408) und der Gerätetest gegen
echte Daten.

## Entscheidung

- **Wir bauen das Backend selbst weiter**, im Fork `Stortox/foodly-backend` (Branch `main`). Der Fork entwickelt
  sich eigenständig. Unsere offenen Issues bei klassenserver7b (#11, #12, #13, #16, #17, #28, #29) setzen wir selbst
  um, Upstream-Änderungen holen wir nur bei Bedarf.
- **Ein Board:** Backend-Arbeit wird als Issue im FE-Repo mit dem Label `backend` geführt. Der PR geht in den
  Fork, das Issue verweist darauf. Der Dispatcher steuert beides.
- **Keine GitHub Actions** auch im Fork (wie 0004). Lokale Checks vor jedem Backend-PR: `cargo fmt --check`,
  `cargo clippy --all-targets -- -D warnings`, `cargo test` gegen ein lokales Postgres.
- **Hosting:** eine ARM-VM (Ampere A1) im Oracle Cloud Free Tier, EU-Region, Konto auf Pay As You Go mit
  Budget-Alarm. Auf der VM laufen per `docker compose` Caddy (HTTPS für `api.<domain>`), das Backend und Postgres. Bilder und Datenbank liegen auf der VM. Jede Nacht geht ein verschlüsseltes Backup nach
  Cloudflare R2. Gebaut wird auf der VM (`git pull` + `docker compose up -d --build`).
- **Frontend auf Cloudflare Pages (Free), API auf einer Subdomain** (Daniel, 2026-12-13): `<domain>` → Cloudflare
  Pages, `api.<domain>` → VM. Das FE wird mit `VITE_API_URL=https://api.<domain>/api/v1` gebaut; das Backend erlaubt
  `https://<domain>` plus die nativen Origins (B20) in `CORS_ALLOWED_ORIGINS` (`Authorization` ist dort schon explizit
  erlaubt). Kein Proxy über Pages, damit Uploads und Limits nicht über Cloudflare Functions laufen.
- **Vor dem öffentlichen Start:** Registrierung nur mit Einladungscode.

## Konsequenzen

- Worker brauchen Schreibzugriff auf den Fork (Skaile-GitHub-App plus Verbindung in der Worker-Jobbeschreibung) und
  in ihrem Container Rust und Postgres. Bis das steht, sind Backend-Issues nicht startbar.
- `docs/backend-questions.md` wird zur Arbeitsliste für unser eigenes Backend.
- Oracle gibt keine Garantie für Free-Konten. Das Compose-Setup ist anbieterneutral, ein Umzug (z. B. Hetzner) ist
  ein Restore aus dem Backup.
- Anleitung: `docs/deployment.md`. Issue-Plan: `docs/superpowers/plans/2026-12-13-backend-hosting.md`.
