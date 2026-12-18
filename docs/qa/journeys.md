# QA-Journeys

Smoke-Tests je Block, sobald dessen Issues gemergt sind. Befunde werden Issues.

## Phase 7 — Native App (Gerätetest durch Kolja/Daniel nach N7)

Plan: `docs/superpowers/plans/2026-11-23-phase-7-native-app.md`, Build-Anleitung und Prüfliste: `docs/native.md`.
Befunde sammelt das Issue „Gerätetest Phase 7: Befunde“.

1. Android und iOS: App installieren, Icon und Splash (hell/dunkel), Startseite mit Mock-Daten, Safe Areas oben/unten,
   Statusleiste in beiden Themes lesbar.
2. Navigation: Rezeptliste → Detail → Koch-Modus → Zurück-Taste (Android) schließt erst ein offenes Sheet, dann zurück,
   auf der Startseite schließt sie die App.
3. Koch-Modus: „Bildschirm wach“ an → Bildschirm geht nicht aus; Quelle-Link öffnet im In-App-Browser, Zurück führt ins
   Rezept.
4. Timer 1 Min. starten (Berechtigung erlauben), App in den Hintergrund, Bildschirm sperren → Benachrichtigung mit Ton;
   Tippen öffnet das Timer-Panel; im Vordergrund klingelt nur der In-App-Alarm.
5. Berechtigung ablehnen → Hinweis im Panel; Android 14+: Hinweis „verspäten“, Knopf öffnet die Einstellung.
6. Sobald ein Backend erreichbar ist (REST-Build): anmelden, App beenden, neu starten → weiter angemeldet.

## Phase 10 — Planer (nach #663–#673)

Spec: `docs/superpowers/specs/2026-12-16-planer-einkauf-design.md`. Gruppenregel und Offline erst nach #673 (echtes Backend statt Stub).

1. **Handy:** Tab „Planer“ → aktuelle Woche, Scroll zu heute → bei „+ Abend“ ein Rezept einplanen → es erscheint → antippen → verschieben auf morgen → löschen.
2. **Desktop:** Woche → Monat → einen Tag anklicken → der Monat bleibt, darunter erscheint die Liste des Tages.
3. **Gruppenplan:** Filter auf eine Gruppe → ein Rezept einplanen, das nicht mit der Gruppe geteilt ist → Meldung erscheint. Ein geteiltes Rezept → Erfolg. Ein zweiter Nutzer der Gruppe sieht den Eintrag nach Resume bzw. Fokus.
4. **Rezept-Detail:** „Einplanen“ → Toast → „Ansehen“ öffnet die Woche mit diesem Tag.
5. **Start:** Mit Einträgen für heute erscheint „Heute geplant“ über „Zuletzt bearbeitet“. Ohne Einträge fehlt der Abschnitt.
6. **Woche kopieren:** in die nächste Woche kopieren, der Toast nennt die Anzahl.
7. **Navigation Handy:** Profil → Gruppen → eine Gruppe → Zurück → Gruppen → Zurück → Profil.
8. **Offline (erst nach P10, solange der Stub aktiv ist, lädt der Planer offline aus localStorage):** Einplanen ist deaktiviert, die Planer-Seite zeigt den Fehler mit „Erneut versuchen“.

## Zutaten-Analyse im Admin-Bereich (nach #701–#710)

Spec: `docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md`. Echte Daten erst nach Deploy von #703.

1. **Gemappt:** Profil → Verwaltung → Zutaten → Gemappt: Tabelle sortieren, Kategorie filtern, Balken folgen; am Handy Liste + Sortier-Select.
2. **Freitexte:** Gruppen mit Vorschlägen, Aufklappen zeigt Schreibweisen, Hinweis bei Texten mit Menge.
3. **Änderungsliste:** Vorschlag übernehmen, neuen Eintrag anlegen (Feldfehler bei vorhandenem Synonym), Schreibweise abtrennen, Gruppe ignorieren; Leiste zählt mit; Reload behält den Entwurf; Kopieren liefert gültiges JSON; Verwerfen leert.
4. **Kein Admin:** Profil ohne „Verwaltung“, `/admin?tab=ingredients` → NotFound.

## Tags mit eigenem Symbol (nach #763–#775)

Spec: `docs/superpowers/specs/2026-12-18-tag-symbole-design.md`. Journeys 2–6 gegen REST erst nach Deploy von #763, Journey 8 nach #764.

1. **Anzeige:** Rezept mit Tag „Vegan“ öffnen: Text-Tags und Chips zeigen Namen bzw. Symbol, nirgends „~“ oder eine Ref.
2. **Anlegen:** Editor: „veg“ → Variante mit Symbol 🌱 anlegen, speichern. Liste (nur Symbol, Tooltip), Detail (Chip mit Namen), Filter (Variante einzeln).
3. **Einfügen:** Editor: „Tag einfügen“ → „Vegan“ mit Symbol, Modus Wort und Symbol, Anzeige in der Detailseite.
4. **Symbol ändern:** am Rezept-Tag ein anderes Symbol und „Kein Symbol“ wählen: Die Tags im Text wechseln mit.
5. **Picker am Handy:** Kategorie-Leiste, Suche „apfel“, Stil-Filter, offline (gecachte Symbole wählbar, sonst Hinweis).
6. **Offline:** Variante anlegen, wieder online, Sync. Die ID ist unverändert, kein Duplikat.
7. **Lizenzen:** Profil → „Über / Lizenzen“, auch ohne Login und offline.
8. **Migration:** Alte Rezepte mit `{Eigene Kreation}` zeigen den Tag. Ein früheres Symbol-Tag (z. B. Portionen) zeigt weiter sein SVG.
