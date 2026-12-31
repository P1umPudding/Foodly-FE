# Changelog

Release-Ablauf und Versionsschema: `docs/decisions/0009-releases.md`, `docs/deployment.md` Abschnitt 6.

## 0.14.0 — 31.12.2026

**Geändert**
- Nährwerte werden immer aus den Zutaten berechnet (#972, #396). Importierte Angaben entfallen, solche Rezepte zeigen
  deshalb andere Zahlen als bisher. Öffentliche Rezeptseiten zeigen keine Nährwerte mehr.
- Zeiten gibt es nur noch als Arbeitszeit und Gesamtzeit in Minuten (#971). Eine alte Zeitangabe als Text steht jetzt als
  erste Notiz am Rezept („Zeit: …“).
- Tag-Symbole kommen nur noch aus der Symbol-Auswahl (#973). Tags mit einem alten Symbol bleiben ohne Symbol erhalten.

**Technik**
- Native Hülle bleibt Version 7: 0.14.0 kommt in der Android-App als Live-Update, wenn 0.12.0 als APK installiert ist.
- Backend 0.9.0 muss vorher live sein. Es übernimmt die alten Zeitangaben in die Notizen.

## 0.13.0 — 25.12.2026

**Neu**
- Kategorien teilen: mit Personen und Gruppen, als Betrachter oder Bearbeiter (#878, #879). Bearbeiter legen Rezepte
  hinein und nehmen ihre eigenen wieder heraus (#885).
- Kategorien per Einladungslink teilen (#882) oder über einen öffentlichen Link ohne Konto zeigen (#881).
- Planer: eigene Slots für jeden Plan, mit Symbol, Farbe und Reihenfolge (#845, #848, #849), auf Wunsch mit ungefährer
  Uhrzeit und Standard-Portionen (#850).
- Planer: Ideen ohne festen Slot als „Überlegungen“ sammeln (#847). In Einkauf und Nährwerten zählen sie nicht von selbst
  mit (#846).
- Planer: eine Woche in einen anderen Plan kopieren (#852) und die Einträge vorher zuordnen (#853).
- Einkauf: Liste nach Kategorien oder nach Rezepten ansehen (#887), ein Rezept samt seinen Mengen von der Liste nehmen
  (#888).
- Android: Rezeptfotos im Editor direkt mit der Kamera aufnehmen (#962).

**Verbessert**
- Teilen-Dialog am Rezept zeigt auch, wer es über eine Kategorie sieht (#880).
- Planer: Der Monat zeigt die belegten Slots (#851).
- Tags: „mit Symbol“ ist beim Anlegen immer sichtbar, danach führt „Symbol wählen“ direkt zur Auswahl (#964). Dort ist
  klar zu sehen, ob Linie oder Emoji gewählt ist (#963).

**Noch nicht auf einem echten Gerät getestet**
- Kamera für Rezeptfotos (#962) und die Tag-Vorschläge bei offener Tastatur (#964). Die Prüfliste zur Kamera steht in
  `docs/native.md`.

**Technik**
- Native Hülle bleibt Version 7: 0.13.0 kommt in der Android-App als Live-Update, wenn 0.12.0 als APK installiert ist.
- Braucht Backend 0.8.0 oder neuer. Die Kategorie-Farbe auf der Einladungsseite braucht 0.8.1.

## 0.12.0 — 25.12.2026

**Neu**
- Einladungslinks zu Rezepten: Rolle, Ablauf und Begrenzung wählen (#874), annehmen auf einer eigenen Seite (#873).
- Öffentliche Rezept-Links: Ansehen ohne Konto (#516), als eigene Kopie übernehmen (#876). Alle Links auch als QR-Code
  (#875).
- Einkauf: mehrere Artikel in einem Satz eingeben (#838) oder einsprechen (#837), Reihenfolge der Kategorien je Liste
  (#857), Zutaten in eine andere Kategorie legen (#858), Größe des Rezepts beim Hinzufügen wählen (#889).
- Planer: neue Wochenansicht mit Fotos (#861), mehrere Pläne zugleich anzeigen (#900), Einkaufsliste direkt aus der
  Woche erstellen (#862).
- Android: Laufende Timer stehen als Benachrichtigung mit Countdown, Pause und Stopp auf dem Handy (#656).
- Koch-Modus: „Ganze Anleitung“ auf einen Blick und fünf Schriftgrößen (#894).
- Portionen und Faktor frei eingeben, auch mit Komma (#633). Rezepte können eine Form nennen, z. B. „1 Auflaufform“
  (#635).
- Fotos nach dem Aufnehmen zuschneiden (#867).
- Kategorieseite: mehrere Rezepte auf einmal hinzufügen (#899).

**Verbessert**
- Einkauf: Artikel, Rezept und Plan unter einem Plus (#859).
- Handy: Menüs öffnen von unten (#597) und schließen per Wischen (#655), die Tastatur springt nicht mehr von selbst auf
  (#639).
- Zutaten heißen so, wie du sie eingegeben hast (#608). Tippen auf den Namen zeigt Nährwerte und Synonyme (#615).
- Offline-Abgleich überträgt nur noch Geändertes (#625, #626).
- Kategorien sortieren: Die Zeile folgt dem Finger (#630).
- App-Icon und Logo in Hellgrün (#839).

**Behoben**
- Einkauf: Eine abgebrochene Übernahme trägt nach erneutem Öffnen nichts doppelt ein (#912).
- Öffentliche Rezeptansicht zeigt die Mehrzahl der Zutaten (#896).

**Noch nicht auf einem echten Gerät getestet**
- Timer-Benachrichtigung (#656) und Spracheingabe (#837) in der Android-App. Die Prüflisten stehen in `docs/native.md`.

**Technik**
- Native Hülle Version 7 (Timer-Benachrichtigung, Spracherkennung, neues Icon): 0.12.0 kommt in der Android-App als
  neue APK, nicht als Live-Update.
- Braucht Backend 0.6.0 oder neuer, live ist 0.8.0.

## 0.11.0 — 24.12.2026

**Neu**
- Rezepte mit Gruppen teilen, als Betrachter oder Bearbeiter. Wer eine Gruppe verlässt, verliert den Zugriff auf
  Rezepte, die nur über sie geteilt waren (#600).
- Tags mit eigenem Symbol, letzter Teil (Epic #695): im Editor einen neuen Tag mit Symbol anlegen (#772) und am
  Rezept-Tag „Symbol ändern …“ (#773).
- Editor: Freitext-Zutaten sind markiert („Nicht im Katalog – zählt nicht für Nährwerte“), der Marker öffnet die
  Vorschläge (#606).
- Import aus einem Foodly-Export übernimmt die eigene Bewertung (#831).

**Verbessert**
- Unbekannte Tags im Text erscheinen als Name ohne Klammern (#610).
- „Link teilen“ steht für alle im Teilen-Dialog, der eigene Knopf entfällt (#600).
- Im Gruppenplan stehen nur noch Rezepte zur Auswahl, die mit der Gruppe geteilt sind (#600).

**Technik**
- Lizenz: PolyForm Noncommercial 1.0.0 statt AGPL-3.0 (#895).
- Native Hülle bleibt Version 4: 0.11.0 kommt in der Android-App als Live-Update.

## 0.10.1 — 23.12.2026

**Behoben**
- Website erschien ohne CSS: Fehlende Dateien unter `/assets/` werden nicht mehr als HTML zwischengespeichert, falsche
  Kopien heilen sich beim zweiten Laden (#860).

**Technik**
- Nach dem Deploy einmal den Cloudflare-Cache der Zone leeren (`docs/deployment.md`).
- Native Hülle bleibt Version 4: 0.10.1 kommt in der Android-App als Live-Update.

## 0.10.0 — 23.12.2026

**Neu**
- Einkauf (Phase 11): Einkaufslisten mit eigener Seite in der Navigation (#822, #823), Artikel abhaken, hinzufügen und
  bearbeiten (#824), Änderungen anderer erscheinen von selbst (#825), Zutaten aus Rezepten und dem Plan übernehmen
  (#826), Listen offline lesen und abhaken (#827).
- Rezepte exportieren: Auswahl, Bilder optional, als Foodly-ZIP oder schema.org (#646).
- Rezepte aus Datei importieren: Foodly-Export oder schema.org (JSON, ZIP, HTML) mit Prüf-Liste (#647).

**Technik**
- Native Hülle Version 4 (`@capacitor/filesystem`): 0.10.0 kommt in der Android-App als neue APK, nicht als Live-Update.

## 0.9.0 — 20.12.2026

**Neu**
- „Teilen an Foodly“: Ein Link oder Foto aus einer anderen App (Android) startet den Rezept-Import (#645).
- „Neues Rezept“ öffnet ein Menü: Leer · Aus Link · Aus Foto (#644).
- Symbol-Picker: Suche, Stil-Filter, „Kein Symbol“ und Zustände (#770).
- Tag-Suche zeigt Varianten mit Symbol und Anzahl (#771).

**Technik**
- build-apk: Die Hüllen-Prüfung zählt nur noch Capacitor-Plugins in dependencies/devDependencies (#814).
- Native Hülle Version 3 (Share-Target): 0.9.0 kommt in der Android-App als neue APK, nicht als Live-Update.

## 0.8.0 — 20.12.2026

**Neu**
- Tags mit eigenem Symbol (Epic #695): Symbol-Quellen und Build mit Budgets (#767), Anzeige mit Offline-Cache und
  Farbregel (#768), Linien-Symbole als Sprites (#793), Symbol-Picker mit Raster, Kategorien und Tastatur (#769),
  Tag-Filter zeigt Varianten einzeln mit Symbol (#774), Seite „Über / Lizenzen“ im Profil (#775).
- Kochmodus: Wischen vor/zurück und Tipp auf „Danach“ blättern die Schritte (#780).
- „Nach Updates suchen“ erkennt neue Web-Stände (Live-Update) und bietet „Jetzt neu starten“ (#794).

**Verbessert**
- Timer-Chip legt den Timer pausiert an, gestartet wird im Panel (#753).
- Editor am Handy: Der Tag-Button schwebt rechts über der Tastatur (#760).
- Touch: kein Fokusring mehr auf Bedienelementen, Eingabefelder behalten ihn (#761).
- Import: Quelltext-Feld mit fester Größe (#785).

**Technik**
- npm-audit-Warnungen behoben (#749), ESLint 10 (#750), Vendor-Chunks, kein Chunk über 800 kB (#751).

## 0.7.0 — 19.12.2026

**Neu**
- Planer läuft gegen das echte Backend (`/meal-plan`): Einträge werden auf dem Server gespeichert und mit der Gruppe
  geteilt, nicht mehr nur im Browser (#673).
- Planer: Nährwerte pro Tag, pro Person und gesamt (#777).
- Navigation: Planer in Seitenleiste und Tab-Leiste; am Handy liegen die Gruppen jetzt im Profil (#672).
- Editor: Tag-Chips „als Symbol“ zeigen nur das Symbol, der Name steht im Tooltip (#758); beim Einfügen lässt sich
  zwischen „Symbol“ und „Wort“ umschalten (#759).

**Verbessert**
- Handy: aktiver Tab mit Pill, Kopfzeile 48 px (#629).
- Tags: Überall erscheint der Tag-Name statt der ID, auch in der Suche; Vorbereitung für Tags mit eigenem Symbol
  (#765, #766, Epic #695).

## 0.6.0 — 18.12.2026

**Neu**
- Planer: „Woche kopieren“ (#670).
- Start: Abschnitt „Heute geplant“ über „Zuletzt bearbeitet“ (#671).
- Lightbox: Bildwechsel per Wischen mit Animation (#613), Zoomen per Pinch, Doppeltipp, Mausrad und Buttons (#614).
- Profil: zeigt die Release-Version („Version 0.6.0“, darunter Build-Kennung), die Server-Version und beim Update
  „alt → neu“ (#736).
- Admin „Zutaten“: Zutaten-Analyse mit den Ansichten „Gemappt“ und „Freitexte“, Freitext-Aktionen (Übernehmen,
  Zuordnen, Neuer Eintrag, Ignorieren, Schreibweisen auftrennen) und Änderungsliste zum Herunterladen
  (#529: #701, #702, #705–#710).

**Verbessert**
- Profil: Kopf als Karte, Bearbeiten-Knopf über „Abmelden“ (#731); Offline-Speicher-Limit nur noch ein Feld (#745).
- Abkürzungen und Mengen: aufklappbare Zeile pro Zutat, kein Überlauf am Handy (#742).

**Behoben**
- Rezept-Detail: lange Mengenangaben machen die Seite am Handy nicht mehr breiter (#719).

## 0.5.0 — 17.12.2026

Erster Eintrag. Frühere Releases (v0.1.0 bis v0.5.0) sind nur als Titel der Release-Commits auf `production`
festgehalten.
