# Foodly Frontend — Bau-Plan

Lebendes Dokument. Die Phasen 0–3 sind mit Mock-Daten aus `src/mocks` entstanden.
Seit dem REST-Wiring läuft die App gegen das echte Backend (`main`, früher `web-api`); was dort
fehlt, wird gestubbt (ADR [0003](decisions/0003-backend-gap-stubs.md)).

## Leitplanken

- Alle Daten über `src/api` (`foodly.*`), nie direkt `fetch`/Socket
  (`docs/architecture.md` §1).
- REST für alles, was das Backend kann; `VITE_MOCK=1` für reine Mock-Daten.
  Fehlt ein Endpoint: Stub in `src/api`, in der UI mit Hinweis „Demo“ (ADR 0003).
- UI ausschließlich mit `@postxl/ui-components` + Tailwind-Tokens, Look nach
  `docs/design.md`.
- Echte Nutzer: Seit Backend-PR #20 (gemergt 2026-11-09) nimmt das Backend nur noch echte
  JWTs an. Der REST-Modus hat Anmelden, Registrieren und Abmelden (#141–#143); Tokens nur
  über `src/api/auth.ts`. Mocks (`VITE_MOCK=1`, Skaile-Vorschau) bleiben ohne Login, Nutzer 1.

## Meilenstein Alpha  (Ziel, Stand 2026-10-29)

Bedienbare App gegen das echte Backend (Daniel, 2026-10-29). Seit 2026-11-09 mit echten
Nutzern und Login (Backend-PR #20).
Was das Backend noch nicht kann, ist gestubbt und mit „Demo“ markiert.

**Echt gegen das Backend:**
- Redesign „Ruhig“ komplett (Abschnitt unten): Shell, Liste, Detail, Koch-Modus, Timer.
- Phase 4 ohne Teilen: Rezept anlegen, bearbeiten, kopieren (✅ vorhanden),
  **löschen**, Kategorien verwalten (anlegen, umbenennen, sortieren, Rezepte zuordnen; Ziehen mit Auto-Scroll,
  Positionsansage und Gleit-Animation #380),
  Bild-Upload und -Anzeige (`GET /images/{hash}`, FE #144), Tag-Symbole als statische Dateien (#768, #973).
- Phase 5 ohne Gruppen und „kürzlich hinzugefügt“: Kategorien, eigene zuletzt
  erstellte, „Jump back in“.
- Phase 6 Mobile komplett.

**Gestubbt (ADR 0003), später auf REST umstellen:**
| Funktion | Stub | Backend |
|---|---|---|
| Namen von Owner/Editoren | Mock-Liste wie heute | #10 (B2) |
| ~~Rating abgeben~~ | entfällt: REST über `PUT`/`DELETE /recipes/{id}/ratings/me` (#476) | Fork #475 (B3) |
| ~~Nährwerte importierter Rezepte~~ | entfällt: seit #972 immer aus den Zutaten berechnet | #968 |
| ~~„Zuletzt bearbeitet“ nur Seite 1~~ | entfällt: Server sortiert nach `updatedAt` (#476, #369) | Fork #475 (B15) |
| ~~Teilen (Editoren/Viewer)~~ | gegen REST seit #480 (Backend im Fork, #479) | #12 (B4) |
| ~~Gruppen-Kachel + `/groups/:id` (#347)~~ | gegen REST seit #481 (Backend im Fork, #479); F1 (a) abgelöst: Freigabe an Gruppen seit #600 | #13 (B5) |
| „Kürzlich hinzugefügt“ | als „Geteilt mit dir“ (bis zu 6, nach `accessSince`, #347) | #14 (B6) / #22 |
| Persönliche Notiz (#348) | ~~localStorage~~ → Backend seit #478 (nur offline angelegte Rezepte bis zum Hochladen lokal) | Fork #477 |
| Kommentare (#349) | ~~localStorage~~ → Backend seit #478 (Mock: im Speicher, mit Beispielen) | Fork #477 |
| Einheiten fürs Glossar (#350) | ~~beim Öffnen gemerkt~~ → Backend seit #478 (offline: zuletzt geladene Liste) | Fork #477 |
| URL-Import (#358, #394) | ~~Abruf im Browser (CORS)~~ → Server-Abruf seit #478, seit #508 nur als Rückfall nach dem Abruf vom Gerät; „Quelltext einfügen“ nur noch Ausweg und im Mock | Fork #477 |

**Nach der Alpha:** Phase 7 (native App), Phase 8 (Offline), Phase 9.

**Reihenfolge:** Redesign wie unten → parallel ab Shell: Stub-Basis + Rating,
Löschen, Bild-Platzhalter, Tag-Icons → Kategorien verwalten → Phase 5 → Teilen →
Phase 6. Breakdown je Block über den Lead.

**Stand 2026-11-05:** Stub-Basis + Rating (#35), Löschen (#36), Bild-Platzhalter
(#37) und Tag-Icons (#38) sind gemergt, dazu QA-Fixes bis PR #101. Rezeptliste
(Redesign Schritt 4) ist geschnitten (7 Issues, freigegeben von Daniel am 2026-11-05).
Nächster Breakdown: Kategorien verwalten.

**Stand 2026-11-08:** Backend PR #19 (Bilder, B1) ist gemergt, PR #20 (Auth, B7) offen
und geprüft (Befunde in `backend-questions.md`). Daraus folgen: Issue #140 „ImageRef
übernehmen“ (dringend, Speichern mit Bild bricht gegen `main`), danach Bilder anzeigen;
Auth geschnitten (Daniel, 2026-11-08: offene Registrierung, Anmeldung bleibt 30 Tage in
`localStorage`): Spec `superpowers/specs/2026-11-08-auth-login-design.md`, Issues A1–A4 (#141–#144) in
`superpowers/plans/2026-11-08-auth-login.md`, alle blockiert durch Backend-PR #20.

**Stand 2026-11-09:** Backend-PR #20 (Auth, B7) ist auf `main`; alle Review-Befunde sind
vor dem Merge behoben. #141–#144 entblockt, neu #146 (Timer pro Nutzer). Reihenfolge:
#140 (dringend) und #141 parallel → #142 direkt danach → #143, #146; #144 nach #140.
Danach weiter mit Kategorien verwalten.

**Stand 2026-11-12:** PRs bis #177 gemergt. Kategorien verwalten ist geschnitten (freigegeben von Daniel am 2026-11-12):
Spec `superpowers/specs/2026-11-12-categories-manage-design.md`, Issues K1–K6 (#178–#183, Ziehen später #184) in
`superpowers/plans/2026-11-12-categories-manage.md`, kein Backend-Block (alle Endpunkte auf Backend-`main`). Enthält
die Kategorie-Seite aus Redesign Schritt 4. Danach Phase 5 (Dashboard).

**Stand 2026-11-12 (abends):** Kategorien bis auf #181/#183 gemergt (bis PR #191). Backend-PR #22 (Bulk-User B2,
`myAccessSince` B6, Sortierfelder in camelCase) geprüft, Befunde in `backend-questions.md`. Geschnitten und freigegeben
(Daniel): Phase 5 Start D1–D4 (#194–#197, `superpowers/plans/2026-11-12-phase-5-dashboard.md`, Spec rev. 3) und die Folgen aus
#22, U1 Sortierfelder (#192) + U2 Benutzernamen (#193, `superpowers/plans/2026-11-12-backend-22-followups.md`). Reihenfolge: D1
sofort, D2 nach #183, D4 nach D1; U1, U2, D3 nach dem Merge von Backend #22 (U1 direkt danach). „Kürzlich mit dir
geteilt“ kommt mit Teilen (#12).

**Stand 2026-11-13:** Backend-PR #22 gemergt, #192/#193/#196 entsperrt (#192 zuerst, #196 nach #192). D1, D2, D4
gemergt. Neue Reihenfolge (Daniel): **Redesign Schritt 6** (Detail + Koch-Modus, R1–R5 = #206–#210, kein Backend-Block) →
**Phase 6 Mobile** → **Teilen erst mit Backend #12** (kein Demo-Stub vorab). Gruppen warten auf Backend #13.

**Stand 2026-11-23:** Redesign Schritt 6 und 7 sowie Phase 6 (M1–M8) sind gemergt (bis PR #317). Offen sind nur
Nachzügler (#303, #304, #306, #307, #309, #297) und die backend-blockierten #49 (Backend #17), #250 (Backend #16, laut
Maintainer erst mit Axum 0.9) und #289 (Backend #29). Backend `main`/`web-api` seit 2026-11-13 unverändert. Damit ist die
Alpha bis auf Backend-Blöcke erreicht. Nächster Block (Daniel, 23.11.): Phase 7 (native App); die Alpha-Abnahme gegen das
echte Backend entfällt vorerst, weil noch kein Backend erreichbar ist.


**Stand 2026-11-30:** Phase 7 (N1–N7, #323–#329, dazu PWA #345) und Phase 8 (O1–O4, #354–#357) sind gemergt, dazu
Platzhalter aus Phase 9 und den Feature-Vorschlägen (Notiz #348, Kommentare #349, Glossar #350, Nährwerte #351,
URL-/Foto-Import #358/#359). Offen: rund 25 `followup`-Issues, 6 agent-ready (#394, #403–#407), PWA #408 und die
backend-blockierten #49, #289, #369. Backend `main` seit 13.11. nur mit Clippy-Commits (24.11.), nichts entsperrt.
Für die neuen Platzhalter fehlen Backend-Issues (B21–B24 in `backend-questions.md`).

**Stand 2026-12-07:** Beide Follow-up-Triagen (30.11., 02.12.) sind abgearbeitet (PRs #410–#449, u. a. QR-Scan live #448,
„Kein Zugriff“ bei 403 #438, Netztyp nativ #431). Kein Issue ist mehr `agent-ready`. Offen sind nur der Gerätetest
#395, PWA #408 (nach Hosting), geparkte Issues und die backend-blockierten #49, #289, #369, #398. Backend `main` seit
24.11. unverändert; Backend-Issues für B19 und B21–B24 fehlen weiter.

**Stand 2026-12-13:** Neuer Kurs (Daniel): Wir bauen das Backend selbst im Fork `Stortox/foodly-backend` weiter und
hosten FE + Backend auf einer Oracle-Cloud-Free-ARM-VM (`decisions/0006-backend-fork-oracle.md`, Anleitung
`deployment.md`). Backend-Arbeit läuft als FE-Issue mit Label `backend`. Erster Block „Hosting“ BH0–BH5 (#466–#471)
(`superpowers/plans/2026-12-13-backend-hosting.md`): Worker-Zugang zum Fork → Produktions-Stack, Einladungscodes,
Backups, FE-Deploy. Danach die Backend-Funktionen aus `backend-questions.md` (#16 → #29 → #11 → B19 → #12 → #13 →
#28 → B21–B24), die die backend-blockierten FE-Issues entsperren.
Details je Phase in `phases/`.

**Stand 2026-12-16:** Fork-Backend v0.3.0 ist auf Prod (Fork-PR #24: Viertel-Bewertungen, Kopie mit Inhalt,
Aufräumen verwaister Bilder, Freigabe verlassen, Besitz übertragen, freie Tags, Passwort ändern, Konflikterkennung
409). FE und Backend laufen auf der Oracle-VM, das FE deployt über `production` (ADR 0007). Neue Blöcke vom 16.12.
(alle als Issues, Reihenfolge beim Dispatcher):
- **Gruppen und Teilen neu** (Daniel): Freigabe an Gruppen mit Rolle, Teilrechte, öffentliche Links (BE #598 → #599
  → #515, FE #600, #516). Löst „Gruppen ↔ Rezepte“ unten und damit F1 (a) und F3 (a) ab.
- **Admin-Seite** (Personen, Gruppen, Einladungen; Admins per `ADMIN_EMAILS`): BE #602, FE #603.
- **Zutaten-Katalog:** Alias statt Katalogname anzeigen und Freitext beim Speichern verknüpfen (#607/#608), neue
  Aliase (#612), gesättigte Fettsäuren (#618/#619), Freitext markieren (#606), Popover am Namen (#615),
  Nährwert-Anzeige (#616, #617).
- **Delta-Sync offline** (BE #624, FE #625/#626, erledigt), **Portionen-Modell** (#633–#635), **Datenschutz-Seite** (#623).
- **Anlegen, Import und Export** (Daniel): Menü „Neues Rezept“ #644, „Teilen an Foodly“ #645, Export #646, Import aus
  Datei #647.
- Handy-Feinschliff: Menüs als Sheet #597, Überscrollen #628, Tab-Leiste und Kopfzeile #629, Start-Kategorien #631,
  Lightbox #613/#614, Editor #637/#638/#641/#642/#643, Autofokus #639, Ziehen #630, Offline-Speicher #640.
- **Planer und Einkauf** (Daniel): Phase 10 und 11 unten, Backend #658 → #659, Breakdown für das Frontend folgt.

**Stand 2026-12-28:** Live sind FE v0.13.0 und Backend v0.8.1 (26.12.). Damit sind die Epics Tag-Symbole (#695), Planer-Slots
(#778) und Teilen (#866) fertig. Alte Rezeptfelder entfernen (Kolja, 25.12.) ist seit 31.12. auf `main`,
Backend #968–#970 und Frontend #971–#973, und kommt mit Backend v0.9.0 und FE v0.14.0. Das löscht alte Daten endgültig:
vorher ein frisches Backup prüfen, Backend zuerst. #974 (Übergangsfelder `time` und `svg`) bleibt geparkt. Das Original-Backend (`main`, `web-api`) ist unverändert.

---

## Phase 0 — Datenaufbereitung  (Querschnitt) ✅ erledigt

Wie Backend-Daten strukturiert, gecacht und für die Anzeige aufbereitet werden:
DTOs unangetastet (`protocol.ts`), geteilte Entities flach als Lookup-Maps,
Resolve an der API-Grenze (View-Modelle in `views.ts`). Klein halten — nur was
die nächste Phase braucht. → `phases/phase-0-datenaufbereitung.md`

Erste Scheibe umgesetzt (`views.ts`: `averageRating`, `formatIngredient`).
Lookup-Maps / Cache kommen erst, wenn eine spätere Phase sie braucht.

## Phase 1 — Rezepte ansehen  ✅ erledigt

Das Herzstück: Rezepte durchstöbern und ein Rezept im Detail lesen. Reines
Lesen, passt 1:1 zu den Mock-Daten. **Auf `main` gemergt (PR #2).**

- **Rezeptliste** (`/`) — kompakte Zeilen (Name, Zeit, Rating, Tags).
- **Rezept-Detail** (`/recipes/:id`) — Kopf + Meta-Zeile, Notizen, je Section
  ein 2-Spalten-Block (Zutaten links, Schritte rechts), screen-first.

**Vollständig umgesetzt:** Liste + Detail, `CatalogProvider`, `<TagText>`,
Rating (kompakt + Detail-Popover nach Rolle), alle Lade-/Fehler-/Leer-Zustände.
#433: Detail, Koch-Modus und Editor zeigen bei 403 „Kein Zugriff“ mit „Zur Liste“ statt „Erneut versuchen“.
**Über die Spec hinaus** schon gebaut (§13 hatte sie als „später"/backend-
abhängig eingeplant): **Tag-Icons** (`<TagIcon>`, SVG-Rendering) und **Rezept-
Bilder** (`mainImage` + Galerie als Kachel-Layout mit Lightbox) — via Dev-Asset-
Resolver (`src/api/assets.ts`); das echte Backend-`hash`→URL-Schema bleibt offen.

→ Volle Spezifikation: `phases/phase-1-rezepte-ansehen.md`

## Phase 2 — Organisation & Navigation  ✅ erledigt

Struktur um die Liste herum, sobald es mehr als eine Handvoll Rezepte gibt.
**Auf `main` gemergt (PR #5, #6).**

- Kategorien (`userCategory`) als Sidebar/Filter, inkl. Farben.
- Filtern nach Tags, Volltext-Suche über Namen/Zutaten.
- Sortierung (Name, Zeit, Rating).

> **Dashboard / Startseite** ist aus Phase 2 herausgelöst → jetzt **Phase 5**
> (backend-blockiert auf Timestamps, liegt bei den anderen backend-abhängigen
> Phasen).

**Listen-Modi (Filter nach Rolle des aktuellen Users)** — die frühere flache,
überlappende 5-Modi-Liste ist ersetzt durch ein **Zwei-Achsen-Modell** (Achse 1
„meine Rolle" owner/editor/viewer × Achse 2 „Collaboration" Private/Shared/
Collaborative). 6 von 9 Kombinationen gültig, ableitbar aus `owner`/`viewers`/
`editors`. Voll ausgearbeitet im Spec.

**Listen-Ansichten (umschaltbar):**
- **detailed** (mit Hauptbild + mehr Meta) ↔ **compact** (kein Bild, weniger
  Details) — das Bild hilft, ein Rezept visuell wiederzuerkennen/auszuwählen.
- **by category** ↔ **flat list**.

→ Volle Spezifikation: `phases/phase-2-organisation-navigation.md`

## Phase 3 — Koch-Modus  ✅ erledigt

Die Detailansicht fürs tatsächliche Kochen schärfen — alles in-place auf
`/recipes/:id`, plus app-weite Timer. Reines Frontend, kein Persist.

- **Portionen umrechnen** — reiner **Faktor** (× n) auf die Zutaten-Mengen;
  `basePortionMultiplier` bleibt bewusst ungenutzt.
- **Zutaten abhaken** — Toggle blendet Checkboxen ein (lokaler State).
- **„Bildschirm anlassen"** — der bestehende `useWakeLock`-Toggle zieht aus dem
  Nav in die Detail-Steuer-Zeile.
- **Timer (global):** manuelle Custom-Timer, mehrere parallel, Wheel-Picker für
  die Dauer, Alarm (Ton/Vibration/visuell/Toast); überleben Navigation, nicht
  Reload.

**Bewusst draußen:** Schritt-für-Schritt-Durchlauf (flaches `string[]`, kein
Mehrwert; **überholt:** kommt mit Redesign Schritt 6 als Vollbild-Koch-Modus, Daniel 2026-11-13) und rezept-voreingestellte Timer (Schema-Frage — siehe „Daten-/
Protokoll-Fragen").

→ Volle Spezifikation: `phases/phase-3-koch-modus.md`

## Phase 4 — Rezepte bearbeiten  ✅ erledigt

Anlegen, Editieren (mit Autosave), Kopieren und Löschen laufen gegen das Backend, ebenso Bewertung, Kategorien
verwalten, Teilen (#480) und der Tag-Picker mit freien Tags (#568/#569/#570). Nacharbeiten laufen als Issues
(Stand 16.12. u. a. Kategorien im Editor #637, Schrittfelder #638).

- Formular für Rezept (Sections, Zutaten, Schritte).
- Kopie erstellen (Rezept-Kopie, bei der man selbst owner wird).
- Nach „Anlegen“ geht es zur Detailseite (ersetzt den Neu-Editor im Verlauf), nicht zum Bearbeiten (#406).
- Rating abgeben, Notizen bearbeiten.
- **Tag-/Emoji-Picker** (jederzeit öffenbar; bei `recipe.tags` am präsentesten,
  aber auch in `sizeText`, `steps` etc. verfügbar): zeigt **alle** Tags (erst die mit
  Bild, dann die ohne), durchsuchbar. Auswahl fügt `{tagId}` an der Cursorstelle
  ein. **Toggle „Name statt Icon"** fügt stattdessen `{!tagId}` ein — der Toggle
  setzt sich beim Schließen/Neuöffnen wieder auf „Icon" zurück.

## Redesign „Ruhig“  ✅ erledigt (Nachzügler #303, #304)

Neues neutrales Design für die ganze App. Spec: `docs/design/redesign/README.md`
(PR #25), Kategorie-Farben: ADR [0002](decisions/0002-category-colors.md).
Freigegeben von Kolja am 2026-10-29. Reihenfolge:

1. ✅ Token-PR #30 (Tokens, Inter, Text-Skala, Radien, `docs/design.md`).
2. ✅ Kategorie-Farb-Util **#26** (PR #40).
3. ✅ App-Shell **#27** (PR #41; Start ausgeblendet bis zum Dashboard).
4. Rezeptliste (Filterleiste, Kacheln): Spec
   `docs/superpowers/specs/2026-11-05-recipe-list-redesign-design.md`, 7 Issues #103–#109
   (Label `redesign`), läuft. Kategorie-Seite gehört zu „Kategorien verwalten“ (K6, 2026-11-12).
5. Start/Dashboard = Phase 5 (ohne B4–B6-Blöcke), Breakdown offen.
6. Detail, dann Koch-Modus: geschnitten (Daniel, 2026-11-13), Spec
   `docs/superpowers/specs/2026-11-13-detail-cook-redesign-design.md`, Issues R1–R5 in
   `docs/superpowers/plans/2026-11-13-detail-cook-redesign.md`.

7. **App = Mockup** (Daniel, 2026-11-13): Die App soll aussehen wie `docs/design/redesign` (Desktop und Handy),
   Feinschliff danach. Der Abgleich von main (dda7820) per Screenshot zeigt Abweichungen bei Grundbausteinen,
   Kopfzeile, Rezeptzeilen (bisher „Aufbau wie heute“) und Editor. Issues V1–V6: #227 Grundbausteine → #229 Zeilen und
   Gruppen; #228 Shell/Seitenkopf (nach #207/#208); #230 Start/Kategorie-Kopf (nach #196); #231 Editor-Aufbau →
   #232 Editor-Abschnitte, danach erst #217/#218. Bug #233 (Mock-Build weiß).
   Vollständiger Abgleich inkl. Popover, Sheets, Menüs: `docs/design/redesign/audit/` (Liste, Shell, Detail, Editor).
   Weitere Issues: Liste #235 Sortieren/Ansicht, #236 Filter-Inhalte, #237 Listenkopf scrollt mit; übergreifend #238
   Zustände, #239 Sheet-Kopf, #240 Timer-Panel, #241 Timer-Chip, #242 Seitentitel; Shell #243 `/categories`, #244
   Kategorie-Formular, #245 Profilseite, #246 Shell-Feinschliff; Detail #247 Kopf-Feinschliff, #248 Lightbox; Editor
   #249 „Mehrere einfügen“ (vor #217). Nachträge in #207–#210, #217, #218, #227–#232. design.md §5/§7 auf das Mockup
   umgestellt. Start (Daniel, 13.11.): eine Reihe „Zuletzt bearbeitet“ ersetzt „Zuletzt erstellt“ (#196) und
   „Zuletzt angesehen“ → #250 (nach #196, blockiert durch Backend #16); „Geteilt mit dir“ → #251.

Parallel nach Token und Shell: ✅ Timer-Knopf + Zeit-Chips **#29** (PR #48),
✅ Editor-Zusatz-Spalte **#28** (PR #44). Trefferzahlen im Filter erst mit Backend #17 (B16).
Timer-Dauer über drei Rollen Std/Min/Sek (bis 99:59:59) mit Text-Eingabe statt freiem Textfeld: **#387**
(`src/timers/WheelPicker.tsx`, Logik in `wheel.ts`).
Fehlerzustände ohne „HTTP 500“: feste deutsche Texte für Verbindungs- und Serverfehler (`userErrorText` in
`src/api/http.ts`), Tag-/Zutaten-Katalogfehler mit „Erneut versuchen“ in Filter und Tag-Auswahl **#454**.

## Phase 5 — Dashboard / Startseite  ✅ erledigt

Überblicks-Startseite mit Kacheln. Spec: `docs/superpowers/specs/2026-07-07-phase-5-dashboard-app-restructure-design.md`
(rev. 3, 2026-11-12), Issues D1–D4 in `docs/superpowers/plans/2026-11-12-phase-5-dashboard.md`. Der Rest dieses
Abschnitts ist der Stand von rev. 2. `createdAt`/`updatedAt` liefert das Backend inzwischen (G1);
umsetzbar sind App-Shell, Dashboard (Kategorien, eigene kürzlich erstellte, „Jump back in"),
Routing `/` → Dashboard, `/recipes` → Liste. „Kürzlich hinzugefügt“ ist als „Geteilt mit dir“ umgesetzt (#251, nach
`accessSince`), „Zuletzt bearbeitet“ mit Server-Sortierung (#250, #369).
**Gruppen** laufen seit #481 gegen REST (Backend im Fork, #479): Abschnitt auf Start mit „Neue Gruppe“, Gruppenseite
`/groups/:id` mit den Rezepten, die mit der Gruppe geteilt sind (seit #600; vorher F1 a), Bearbeiten und Löschen für den Besitzer.

- Rezepte, zu denen man **kürzlich hinzugefügt** wurde (als viewer/editor),
- **eigene kürzlich erstellte** Rezepte,
- persönliche **Kategorien** (`userCategory`) mit Links,
- **Gruppen**, in denen man Mitglied ist, mit Links,
- ggf. weitere Kacheln.

## Phase 6 — Mobile optimieren  ✅ erledigt (Nachzügler #306, #307, #309)

Geschnitten (Daniel, 2026-11-13) nach QA-Mobile-Audit: Spec `docs/superpowers/specs/2026-11-13-phase-6-mobile-design.md`,
Issues M1–M8 in `docs/superpowers/plans/2026-11-13-phase-6-mobile.md` (16-px-Eingaben, Scroll-Restore, Editor Handy,
Tippflächen 40 px auf Touch, PWA-Manifest ohne Service Worker + Safe Areas, Code-Splitting, Tablet-Seitenleiste).
Nachtrag #345: minimaler Service Worker ohne Cache, damit Chromium-Browser „App installieren“ anbieten (`docs/native.md`).
#432: Offline-Einstellungen im Profil (Schalter, „Jetzt synchronisieren“, „Cache leeren“, Dialog- und Konflikt-Knöpfe) auf Touch ebenfalls ≥ 40 × 40.

Die Web-App für Mobile schärfen: Touch-Targets, responsives Layout, Performance,
ggf. PWA-Grundlagen. Voraussetzung fürs native Wrappen.

## Phase 7 — Als native Mobile-App wrappen  ✅ erledigt (Gerätetest durch die Owner)

Die SPA als native App verpacken (z.B. Capacitor) für iOS/Android: App-Store-
Präsenz, native Shell, Zugriff auf Geräte-APIs.

Geschnitten und freigegeben (Daniel, 2026-11-23): Spec `docs/superpowers/specs/2026-11-23-phase-7-native-app-design.md`,
Issues N1–N7 (#323–#329) in `docs/superpowers/plans/2026-11-23-phase-7-native-app.md` (Capacitor 8, `src/native/`, Mock-Build als
Standard, Timer-Benachrichtigung im Hintergrund). Nur Test-Builds, Store als eigener Block (E3). App-ID (E1, Daniel
2026-11-23): `io.github.p1umpudding.foodly`, Name „Foodly“; N1 (#323) ist damit frei. Gerätetest durch die Owner nach `docs/native.md`, Journeys in `docs/qa/journeys.md`.
#419: „QR-Code scannen“ zeigt auch in der App die Live-Vorschau (`getUserMedia`, `CAMERA` im Android-Manifest); „Foto aufnehmen oder wählen“ bleibt der Ausweg. Gerätetest durch die Owner.

## Phase 8 — Offline-Modus (native App)  ✅ erledigt

**Stand 2026-11-28:** O1 (#354): Offline-Einstellungen im Profil + IndexedDB-Speicher (`src/api/offline`), noch ohne Sync.
O2 (#355): Rezepte offline lesen (50 zuletzt geöffnete + „Offline behalten“, Limit-Eviction, Katalog, Bilder, Sync bei Start/Reconnect/Button, Banner).
#364: Belegung ohne Bild-Blobs (Bildgrößen in `meta`), Einstellungen nativ in Preferences, blockierte DB-Öffnung bricht mit Hinweis im Profil ab, Bewerten ändert `lastOpened` nicht. #420: Besitzer des Speichers nativ in Preferences, Bild-Blobs nur noch zum Anzeigen gelesen.
O3 (#356): Bearbeiten offline (Warteschlange in IndexedDB, Zusammenfassen, temporäre ids, Hochladen vor Laden, Zähler „n Änderungen warten“, Warnung bei Abmelden/Cache leeren).
O4 (#357): Konflikte melden (abgelehnte Änderungen als Eintrag im Profil, „Meine Änderung kopieren“/„Verwerfen“, Hinweis-Toast, Warteschlange läuft weiter).
#392: Nach einem Konflikt verwirft der offene Editor den Entwurf und lädt neu (bzw. geht zur Liste, wenn das Rezept weg ist), die Detailseite eines abgelehnten Anlegens zeigt einen Leerzustand, der Sync entfernt Rezepte bei 404/403.
#427: Ein Konflikt holt auch einen noch laufenden Editor-Save zurück, bevor er die Warteschlange erreicht, und der Header meldet für den verworfenen Entwurf kein „Gespeichert“ (`useAutosave.reset()`).

- Daten **cachen**, solange online; offline bereitstellen (vermutlich lokale
  **SQLite**-DB).
- Edits offline **lokal ausführen + queuen**, gegen das Backend syncen, sobald
  wieder online.
- **Konflikte:** Edits, die wegen Konflikten nicht angewandt werden konnten,
  dem Nutzer als Fehlermeldung anzeigen.

**Offline-Settings (lokal gespeichert), detailliert konfigurierbar:**
- Offline-Modus überhaupt **an/aus**.
- **Downward-Sync** (Daten laden): nur WLAN ↔ auch mobile Daten.
- **Upward-Sync** (Edits hochladen): nur WLAN ↔ auch mobile Daten.
- **Bilder** lokal speichern: ja/nein (und falls ja: ggf. nur über WLAN, da
  Bilder die schweren Payloads sind).

Weitere Kandidaten (zu entscheiden):
- **Scope:** welche Rezepte offline halten — alle vs. nur Favoriten/„angepinnte"
  vs. zuletzt geöffnete (alles-cachen skaliert auf Mobile schlecht).
- **Speicher-Limit + Eviction:** Cache-Obergrenze + was zuerst rausfliegt; dazu
  belegten Speicher anzeigen und „lokalen Cache leeren".
- **Sync-Trigger/-Frequenz:** auto bei App-Start / periodisch / nur manuell /
  bei Reconnect; ggf. nur im Vordergrund (Akku).
- **Konflikt-Verhalten:** wie Konflikte gemeldet/aufgelöst werden (das Backend
  verwirft kollidierende Changes — siehe Backend-README).

**Types-Implikation (kein Blocker, nur Vorausschau):** machbar — Standard-
Offline-Pattern — aber offline **neu erstellte** Entities haben noch keine
server-`id` (die ist `number`, server-vergeben). Man braucht also eine
**temporäre Client-id** (z.B. UUID/negative Zahl), um sie lokal zu referenzieren
(welche Section gehört zu welchem Rezept?) und in der Edit-Queue anzusprechen.
Beim Sync vergibt der Server die echte id → die Temp-id muss überall
**nachgezogen (remapped)** werden. Dazu Sync-Metadaten (dirty-Flags, Queue,
Basis-Version für Konflikt-Erkennung). Also nicht „unmöglich", nur Extra-
Modellierung — Details klären wir, wenn die Phase dran ist.

## Phase 9 — Weitere Daten & Funktionen

**Stand 2026-12-16:** Notizen, Kommentare, Glossar und Nährwerte laufen gegen das Backend (Nährwerte aus dem
Zutaten-Katalog, #530–#532, #550). Offen: siehe „Geplant, aber noch ohne Issue“.

Laufende Erweiterung von Modell und Funktionsumfang, z.B.:
- **Persönliche Notizen** an Rezepten (privat pro User). Platzhalter (#348): „Meine Notiz“ auf der Detailseite, lesend im Koch-Modus; seit #478 im Backend. Nacharbeiten (#361): Skeleton beim Laden, Ladefehler mit „Erneut versuchen“, `SectionTitle`/`NoteText`.
- **Öffentliche Kommentare** an Rezepten. Platzhalter (#349): Abschnitt „Kommentare“ auf der Detailseite; seit #478 im Backend.
- *Idee:* **Abkürzungsverzeichnis** (z. B. EL = Esslöffel) und **Mengen-
  verzeichnis** (z. B. 1 EL Zucker = x g) — zum Nachschlagen und ggf. zum
  Umrechnen von Mengen.
  - *Weitergedacht:* Abkürzungen automatisch aus den eigenen Rezepten
    erkennen, sodass jeder im Verzeichnis nur die Abkürzungen sieht, die in
    seinen Rezepten tatsächlich vorkommen.
  - Platzhalter (#350): Seite `/glossary` (Link im Profil) mit statischen Listen aus `src/glossary/`, Filter „Nur aus
    meinen Rezepten“ (REST: `GET /users/me/units`, #478) und Einheiten-Tooltip in der
    Zutatenzeile und den Koch-Modus-Chips (#378; Schritt-Text bewusst nicht). Umrechnen folgt mit den Nährwerten.
- **Nährwerte pro Rezept:** **Kalorien + Makronährstoffe** (Fett, Kohlenhydrate,
  Protein) werden **immer** angezeigt, dazu **beliebige weitere** Werte (z. B.
  Zucker, Ballaststoffe, Salz). Alle Werte **skalieren mit der Portionsangabe**
  — ändert man die Portionen (vgl. Phase 3, `basePortionMultiplier`), werden die
  Nährwerte jeweils entsprechend mit-multipliziert.
  - **Daten-Haken existiert schon:** Der `Ingredient`-Katalog ist mit künftigen
    Metadaten inkl. **Nährwerte** vorgesehen (siehe
    `phases/phase-0-datenaufbereitung.md` und `protocol.ts`). Offen: die Werte
    selbst im Modell + die **Aggregation pro Rezept** (Summe über Zutaten ×
    Menge — braucht verlässliche Mengen/Einheiten, vgl. Mengenverzeichnis).
  - Platzhalter (#351): einklappbarer Abschnitt „Nährwerte“ auf der Detailseite (lazy), pro Portion und gesamt, aus
    der statischen Tabelle `src/nutrition/` (Mock und REST gleich). Echte Daten/Dichten: #389. Seit #972 immer aus den
    Zutaten berechnet, gespeicherte Werte eines Imports gibt es nicht mehr.
- (weiteres nach Bedarf)

---

## Phase 10 — Planer  ✅ erledigt (live seit FE v0.7.0, 19.12.); Nachfolger: Epic #778 (eigene Slots pro Plan, erledigt), siehe unten

Wunsch von Daniel (16.12.): ein Kalender mit Wochen- und Monatsansicht (keine eigene Tagesansicht). Pro Tag kann man für Frühstück, Mittag und Abend
beliebig viele Einträge planen, als Rezept oder als Freitext. Es gibt einen persönlichen Plan und einen pro Gruppe, alle
Personen der Gruppe planen mit. Im Gruppenplan stehen nur Rezepte, die die ganze Gruppe sehen darf. Pro Eintrag gibt es
Portionen. Dazu kommen „Einplanen“ im Rezept, „Woche kopieren“ und auf der Startseite „Heute geplant“.
Spec: `superpowers/specs/2026-12-16-planer-einkauf-design.md`.

- **Backend:** #658 (nach #598).
- **Frontend:** Milestone „Phase 10 — Planer“, freigegeben von Daniel am 16.12. (ohne Tagesansicht): P1 #663 → P3a #664 → P3b #665 →
  P4 Monat #666 → P5 Einplanen #667 → P6 Bearbeiten #668 → P7 Einplanen im Rezept #669 → P9 Woche kopieren #670; P8 „Heute
  geplant“ #671 parallel ab #663; P2 Navigation #672 nach #664 und #629; P10 Stub entfernen #673 nach #658. Seit #673 läuft der Planer im REST-Modus gegen das echte Backend (`/meal-plan`,
  #658, seit v0.4.0 auf Prod), der Stub nach ADR 0003 ist entfernt. Die Handy-Tab-Leiste wird
  Start · Rezepte · Planer · Einkauf · Profil, Gruppen kommen ins Profil (Daniel, 16.12.).

### Planer: eigene Slots pro Plan (#778)  ✅ erledigt (live seit FE v0.13.0, 26.12.)

Slots mit Icon, Farbe und Reihenfolge je Plan, Einträge ohne Slot („Überlegungen“), Kopieren in einen anderen Plan.
Spec: `superpowers/specs/2026-12-23-planer-slots-design.md`. Die Entscheidungen Q1–Q6 (Daniel, 23.12.) stehen dort.

- **Backend:** #841 (Modell, Migration, alte Apps) → #842 (Slots verwalten) → #843 (in anderen Plan kopieren), live seit v0.8.0.
- **Frontend:** #844 → #845 → #846 → #847 → #848 → #849 und #850; #851 nach #847; #852 nach #847 → #853. Gates in der Spec.

## Teilen: Kategorien und Einladungslinks (#866)  ✅ erledigt (live seit FE v0.13.0, 26.12.)

Kategorien mit Personen und Gruppen teilen, dazu Einladungslinks mit Rolle und öffentliche Links, für Rezepte und
Kategorien. Spec: `superpowers/specs/2026-12-24-teilen-kategorien-links-design.md`, dort auch die Entscheidungen P2–P7 (Daniel, 24.12.).

- **Vorher:** #600 → #516.
- **Teil 1, Rezepte:** Backend #868, #869; Frontend #873 → #874 → #875 und #876.
- **Teil 2, Kategorien teilen:** Backend #870 → #871 und #884; Frontend #877 → #878 → #885 → #879, dazu #880.
- **Teil 3, Links für Kategorien:** Backend #872; Frontend #881 → #882. Merge-Gates in der Spec.

## Phase 11 — Einkauf  ✅ erledigt

Einkaufslisten, persönlich oder für eine Gruppe. Positionen lassen sich aus dem Plan (Zeitraum) oder aus einzelnen
Rezepten übernehmen. Gleiche Zutaten werden zusammengefasst, wenn sich die Einheit umrechnen lässt, Vorrats-Zutaten sind
abwählbar. Die Positionen sind nach Supermarkt-Bereich sortiert. Abhaken wird synchronisiert: Das FE fragt etwa alle 5 s
per ETag/304 nach (WebSocket später) und hakt auch offline ab. Startet nach Phase 10.

- **Backend:** #659 (nach #658).
- **Frontend:** #822 (API/Mocks) → #823 (Seite) → #824 (Artikel) → #825 (Polling) → #826 (Übernehmen) → #827 (offline lesen und abhaken).
- **Kategorien pro Liste:** Backend #856; Frontend #857 (Reihenfolge) → #858 (Zutat in eine andere Kategorie).

## Zutaten-Analyse im Admin-Bereich (#529)  ✅ erledigt

Tab „Zutaten“ unter `/admin` (#603): Freitext-Zutaten gruppiert mit Vorschlägen, Verwendung der Katalogeinträge, Änderungsliste
für den Katalog (ein Worker setzt sie als Backend-PR um). Spec: `docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md`.

- **Sofort, parallel:** #701 (Gruppierung), #702 (Entwurf), Backend #703 (Lese-Endpunkte), Backend #704 (Werkzeug Änderungslisten).
- **Nach #603:** #705 (API/Mocks/Tab) → #706 (Gemappt) und #707 (Freitexte, nach #701) → #708 (Aktionen, nach #702) → #709 und #710.
- Tag-Nutzungsübersicht: #696 (geparkt bis zum Tag-Rework #695).

## Tags mit eigenem Symbol (#695)  ✅ erledigt

Ein Tag wird eine Variante aus Name und optionalem Symbol (Lucide, Tabler, Fluent Emoji). Die ID ist `Name` bzw. `Name~ref`, z. B. `Vegan~fluent:1f331`.
Dazu kommen ein Symbol-Picker im Editor, Varianten im Filter und eine Lizenzseite. Spec: `superpowers/specs/2026-12-18-tag-symbole-design.md`.
Milestone „Tag-Symbole (#695)“, freigegeben von Kolja am 18.12. (D1: Beim Symbolwechsel werden die Text-Tags des Rezepts mit ersetzt; D2: Kategorien Essen & Trinken, Kochen,
Tiere & Natur, Objekte, danach der Rest).

- **Frontend:** nach #758 und #759: #765 → #766 → #767 → #768 → #769 → #770 → #771 → #772 → #773; #774 nach #766, #775 nach #767.
- **Backend:** #763 (Varianten) → #764 (Migration, Aliase, Text-Tokens; nach #762).
- **Freigabe-Reihenfolge:** #765 und #766 gehen live, bevor #763 deployt wird. #764 erst nach #763. #772 und #773 (`backend-blocked`) erst nach dem Deploy von #763 mergen.

---

## Vorschläge für zukünftige Features (unsortiert)

Lose Ideen, noch keiner Phase fest zugeordnet — hier gesammelt, bis sie
ausgearbeitet und einsortiert sind.

### Rezept-Import von externen Plattformen

Rezepte von großen Rezept-Plattformen (z. B. **Chefkoch**, **EatSmarter**)
importieren. **Schreib-Feature → backend-/persistenz-blockiert** (nahe Phase 4:
ein Import erzeugt einen Rezept-Entwurf, den man im Editier-Formular nachbessert).

- **Wie genau ist offen.** Öffentliche APIs gibt es i. d. R. nicht → realistischer
  Weg ist, die strukturierten Daten zu parsen, die solche Seiten einbetten
  (`schema.org/Recipe` als JSON-LD), per Rezept-URL.
- **Rechtliches/ToS** der Plattformen vorab klären.
- **Stand 2026-11-18 (Daniel):** URL-Import liest den eingebetteten `schema.org/Recipe`-Block (JSON-LD) aus, geprüft bei
  Chefkoch und EatSmarter. Foto-Import per OCR mit **PaddleOCR** im Backend (keine KI-API, keine laufenden Kosten),
  Prüf-Ansicht im FE. Beides liefert nur einen Entwurf für den Editor. Backend-Issue
  [#28](https://github.com/klassenserver7b/Foodly-backend/issues/28), Details: `backend-questions.md` (B17).
- **Umgesetzt als Platzhalter (FE #358):** „Aus URL importieren“ im Editor für neue Rezepte; Abruf vom Gerät (nativ
  `CapacitorHttp`, im Web meist CORS-blockiert → Seitenquelltext einfügen; umschaltbar, Hinweis bei Sperre, #403), Parser `src/import/jsonLd.ts`,
  ohne Nährwerte (#972). Das Rezeptbild wird mit übernommen, wo der Abruf klappt (nativ immer, im Web nur bei CORS-freiem
  Bild-Server; png/jpeg/webp bis 10 MB, Typ per Dateisignatur, auch bei octet-stream, #417, sonst Hinweis im Editor, #394). Die Adresse lässt sich per QR-Code scannen (im
  Web live mit der Kamera oder aus einem Bild, nativ per Foto; Dekodieren mit `BarcodeDetector` oder lazy jsQR, #405).
  Server-Import (#28) folgt.
- **Stand #508:** Im REST-Modus ruft der URL-Import die Seite zuerst vom Gerät ab (nativ `CapacitorHttp`, im Web `fetch`,
  je 15 s). Nur wenn das scheitert (CORS-Sperre, HTTP-Fehler, Netzfehler, Zeitüberschreitung) oder die Seite kein
  `schema.org/Recipe` enthält (Consent- oder Bot-Seite), fragt er den Server (`POST /import/page`, #478). Eine ungültige
  Adresse oder fehlendes Netz meldet er sofort. Scheitern beide, zeigt der Dialog den Fehler des Servers. Für die
  Nutzerin ist es ein Vorgang; Abbrechen beendet beide Schritte. Der Mock-Modus bleibt beim Abruf vom Gerät.

### Rezepte abfotografieren (analog → digital)

Ausgedruckte oder handschriftliche/analoge Rezepte **abfotografieren**, die nötigen
Infos automatisch extrahieren (OCR / Vision-Modell) und als digitales Rezept
speichern — mit der Option, die erkannten Felder vor dem Speichern zu
**ändern/korrigieren**.

- Verwandt mit dem Plattform-Import oben: beides ist „Rezept aus externer Quelle",
  nur anderer Eingang (URL vs. Kamera/Foto). Gleicher Endpunkt: ein Entwurf, der
  ins Editier-Formular (Phase 4) fließt.
- **Schreib-Feature → backend-blockiert**; zusätzlich offen, wo die
  OCR/Extraktion läuft (Client vs. Backend/Service).
- **Stand 2026-11-29 (#359):** „Neues Rezept aus … Foto“ → Prüf-Ansicht (`/recipes/new/photo`, Foto neben Titel/Zutaten/Schritten) → Editor-Entwurf per Router-State `{ imported }` (`ImportedDraft`, `src/editor/imported.ts`, gemeinsam mit #358); OCR als Platzhalter `foodly.recognizeRecipe` (Mock: Beispiel, REST: Stub mit leerem Ergebnis + Demo-Hinweis), nativ Kamera über `@capacitor/camera`.
- **#400:** Prüf-Ansicht mit Schalter „Foto als Rezeptbild verwenden“ (Standard aus): Das Foto wartet im Speicher
  (`src/editor/photoHandoff.ts`, im Router-State nur seine id) und wird bei „Anlegen“ hochgeladen; scheitert der Upload,
  wird das Rezept ohne Bild angelegt (Toast). Neue Entwürfe fragen vor dem Verlassen „Entwurf verwerfen?“ (Browser-Zurück: #424).

---

## Offene Punkte (später)

- ~~Tag-SVGs (`tag.svg` Hash) rendern~~: entfallen, Symbole kommen nur aus `lucide:`, `tabler:` und `fluent:` (#973).

### Daten-/Protokoll-Fragen (mit Backend klären)

- ~~Timestamps fehlen~~: erledigt (`createdAt`, `updatedAt`, `myAccessSince`).
- ~~`Recipe.updatedAt`~~: erledigt, nur Inhaltsänderungen (Grundlage der Konflikterkennung #557). Für den Delta-Sync
  gibt es `syncVersion` (#624, #625).
- **`userCategory` Icon:** Kategorien könnten ein Icon bekommen (`icon?`, darf
  fehlen / `undefined`).
- **Notification-/Activity-Feed nötig**, um zu erfahren, wenn man irgendwo
  hinzugefügt wurde (liefert auch das „added-at" oben). DB-Modellierung noch
  offen — gemeinsam besprechen.
- ~~Gruppen ↔ Rezepte~~: entschieden am 16.12. (Daniel): Rezepte werden mit Gruppen geteilt, Zugriff haben die
  aktuellen Mitglieder (#598–#600). Löst F1 (a) ab; F3 (a) ebenso: Bearbeiter teilen frei, Betrachter laden Betrachter
  ein (#599).
- **`tagId = name`:** Tag-Identität *ist* der Anzeigename → Umbenennen bräche
  alle Referenzen. Wird akut mit „Umbenennen/Zusammenführen“ in der Admin-App (#529, geparkt).
- **`UserRating` ist DB-only:** wird im Frontend nie direkt geholt (nur
  `recipe.rating` kommt mit). Gehört damit nicht in den Wire-Vertrag
  (`protocol.ts`) → entfernen bzw. als backend-only behandeln.
- **Rezept-/Schritt-Timer (Schema-Erweiterung):** Phase 3 baut nur **manuelle,
  rezept-unabhängige** Timer. Wünschenswert wäre, dass Rezepte **voreingestellte
  Timer mitbringen** — ein Schritt startet seinen Timer per Tap. Schritte sind
  heute aber ein flaches `string[]` (`Section.steps`) **ohne** Zeit-/Dauer-Daten;
  das bräuchte ein Schema mit strukturierten Schritten (z. B. `duration` pro
  Schritt). Mit dem Backend klären, ob/wie diese Zeiten in den Daten stecken
  sollen. **Platzhalter** bis Backend-`Step.duration` (B10): Dauer aus dem
  Schritt-Text (`parseDurations`, Chips seit #29, Formen abgesichert in #353).
  (Siehe Phase 3 / `phases/phase-3-koch-modus.md`, „Bewusst nicht …".)

---

## Geplant, aber noch ohne Issue  (Stand 2026-12-28)

Steht als Plan oder Idee in diesem Dokument, ist nicht umgesetzt und hat (noch) kein offenes Issue:

- **Foto-Import mit echter Texterkennung:** „Rezept aus Foto“ (#359) ist nur die Prüf-Ansicht; im REST-Modus liefert
  `foodly.recognizeRecipe` ein leeres Ergebnis (Stub, „Demo“). Geplant war OCR im Backend (PaddleOCR, Daniel 18.11.);
  das Backend hat dafür noch nichts. Erster Schritt ist der Vergleich der Verfahren in #929 (in Arbeit, Varianten A und B).
- **Timer in Rezeptschritten:** strukturierte Schritte mit Dauer (Backend `Step.duration`, B10); heute nur die aus dem
  Text erkannten Zeit-Chips.
- **Benachrichtigungen / Aktivitäten** („X hat ein Rezept mit dir geteilt“): Modell nicht besprochen.
- **Kategorie-Icons** (`userCategory.icon`): Idee.
- **App-Store-Veröffentlichung** (Phase 7, Block E3) und **iOS-Builds**: bisher nur Android-APK und PWA.
- **Live-Bearbeitung** über WebSocket (`socket.ts` reserviert): nicht geplant.
- **`UserRating` aus `protocol.ts` entfernen** (DB-only, steht dort nur auskommentiert): Aufräumen.

Geparkt bzw. offen mit Issue: #696, #974, #533, #424, #368, #521, #413, Tech-Debt #456,
followups #462, #472, #486, #487, #489–#491, PWA #408, Gerätetest #395.

