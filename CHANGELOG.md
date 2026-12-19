# Changelog

Release-Ablauf und Versionsschema: `docs/decisions/0009-releases.md`, `docs/deployment.md` Abschnitt 6.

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
