# 0009 — Release-Versionen und Release-Ablauf

Status: angenommen (Daniel und Kolja, 2026-12-17). Ergänzt 0007.

## Kontext

Seit 0007 gehen FE und Backend über `main` → `production` live. Die Versionsnummer (`v0.5.0`) stand bisher nur im
Titel des Release-Commits, `package.json` hatte `0.0.0`. App und APK zeigen nur Datum + Hash (`2026.12.17-de461f2`).
Wann was live geht, war nicht geregelt.

## Entscheidung

- **Schema:** `0.MINOR.PATCH`. MINOR für neue Funktionen, PATCH für reine Fixes.
- **Eine Quelle je Repo:** FE `package.json` → `"version"`, Backend `Cargo.toml` → `version`. Builds, APK
  (`versionName`), `version.json`, `/api/v1/health` und die Anzeige in der App lesen sie von dort. Datum + Hash
  bleiben als Build-Kennung daneben.
- **`CHANGELOG.md`** in jedem Repo, ein Abschnitt pro Release (Datum, kurze Liste für Nutzer lesbar, Issue-Nummern).
- **Der Lead führt die Releases:** Er entscheidet den Zeitpunkt (keine halben Epics auf `main`, nötige
  Backend-Änderungen schon live) und öffnet:
  1. PR `lead/release-vX.Y.Z` → `main`: Version hochzählen, `CHANGELOG.md` ergänzen.
  2. PR `main` → `production`, Titel „release to prod vX.Y.Z“, Beschreibung = Zusammenfassung der Änderungen und eine
     kurze Testcheckliste.
  Dann fragt er Kolja und Daniel, ob es so passt. **Mergen und damit deployen bleibt bei den Owners** (0007).
- **Immer ganz `main`:** keine Teil-Releases, keine Cherry-Picks. Gesteuert wird nur der Zeitpunkt.
- **Backend vor Frontend:** Braucht ein FE-Release neue Endpunkte, geht zuerst das Backend-Release live
  (`/api/v1/health` prüfen).
- Releases werden nicht mit Git-Tags markiert; die Version steht in den Dateien und im Titel des Release-Commits.

## Konsequenzen

- Owner legen keine Release-PRs mehr selbst an (Hotfix im Notfall bleibt möglich, dann zieht der Lead Version und
  Changelog nach).
- `package.json` startet mit `0.5.0` (= Prod am 17.12.2026), Backend mit `0.4.0` (Prod-Stand).
- Umsetzung in der App und im Build: eigenes FE-Issue (Versionsanzeige), Backend: eigenes Issue (Version in `/health`).
