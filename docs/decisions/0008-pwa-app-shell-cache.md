# 0008 — App-Shell-Cache im Service Worker (PWA offline starten)

Status: angenommen (#539, Kolja, 2026-12-15).

## Kontext

Die Web-App ist seit #345 installierbar, `public/sw.js` war aber bewusst ein Pass-through ohne Cache. Der
Offline-Speicher (`src/api/offline/`, IndexedDB) half deshalb nur, solange die App schon offen war: Ein Kaltstart oder
Reload ohne Netz zeigte die Fehlerseite des Browsers.

## Entscheidung

- `public/sw.js` precacht die App-Shell: `index.html` (als `./`), alle JS/CSS-Chunks einschließlich der Lazy-Routen,
  Fonts, Icons, Manifest. Die Liste und eine Build-ID (Hash über alle precachten Dateien) schreibt ein kleines eigenes
  Vite-Plugin (`foodly:sw-precache`, `src/swPrecache.ts`) beim Web-Build in `dist/sw.js`. Keine neue Abhängigkeit:
  `vite-plugin-pwa`/Workbox brächte für die paar Regeln viel Code und Konfiguration mit.
- Navigationen: Netz zuerst mit 3 s Timeout, dann das gecachte `index.html`. Precachte Dateien: Cache zuerst.
  `/api/*`, Bilder und alles andere beantwortet der Worker nie, die Daten bleiben beim Offline-Speicher.
- Updates: Eine neue Version installiert sich im Hintergrund in `foodly-<Build-ID>` und wartet, kein automatisches
  `skipWaiting`. Die App zeigt „Neue Version verfügbar“ mit „Neu laden“; der Klick schickt `SKIP_WAITING`, und jeder
  offene Tab lädt beim Wechsel des Controllers neu. Beim Aktivieren löscht der Worker alle älteren `foodly-*`-Caches.
- Nachtrag #768 (Spec Tag-Symbole): Tag-Symbole unter `tag-icons/` beantwortet der Worker cache-first aus einem
  eigenen Cache `foodly-icons-v<Set-Hash>`, gefüllt beim Abruf, nie precacht. `activate` behält den Icon-Cache des
  aktuellen Sets und löscht ältere.
- Nachtrag #860: CSS, JS und Schriften kommen nur mit passendem `Content-Type` in den Cache (alles andere außer der
  Shell zumindest nicht als HTML), sonst schlägt die Installation fehl und der nächste Versuch lädt neu. Falsche Kopien
  aus älteren Versionen liefert der Worker nicht aus, sondern lädt am Browser-Cache vorbei neu,
  notfalls mit `?sw=<Zeit>` auch am Edge-Cache von Cloudflare vorbei (der beachtet `no-cache` der Anfrage nicht). Eine neue Version
  entfernt sie nach ihrer Installation auch aus dem Cache der noch laufenden, ohne `skipWaiting`: Schon der nächste
  Reload ist dann heil, kein Tab lädt ungefragt neu.
- `index.html` und `sw.js` mit `Cache-Control: no-cache`, gehashte Assets `immutable`; CSP mit `worker-src 'self'`.
- Nicht aktiv im Dev-Server und in der Capacitor-Hülle (die bringt ihre Dateien selbst mit).

## Folgen

- Der neue Worker (und damit der Offline-Start der neuen Version) greift erst nach „Neu laden“ oder beim nächsten Start,
  nachdem alle Foodly-Tabs geschlossen waren. Ein Reload mit Netz lädt wegen „Netz zuerst“ schon vorher das neue
  `index.html`; der alte Worker liefert dessen Chunks aus dem Cache der wartenden Version oder aus dem Netz. Jede Seite
  läuft so vollständig auf einer Version.
- „Neu laden“ in einem Tab lädt alle offenen Foodly-Tabs ohne Rückfrage neu. Der Toast erscheint nur angemeldet.
- Ein neuer Build lädt die ganze Shell (heute rund 1,5 MB) einmal im Hintergrund neu, auch wenn sich wenig geändert hat.
- Den Worker entfernt man nur über eine selbst-abmeldende `sw.js` (`docs/native.md`), nie durch Löschen der Datei.
