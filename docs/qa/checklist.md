# QA-Checkliste: Haupt-Journeys

Grundlage für die Broad Runs von Foodly QA (am 1. und 15. jedes Monats). Jede Journey am Desktop und bei schmaler Breite (375 px) durchgehen, im Mock-Modus (`VITE_MOCK=1`) und im REST-Modus.

## App-Shell
- Desktop: Seitenleiste mit Wortmarke (→ `/` → `/recipes`), „Neues Rezept“ (Menü: Leer, Link, Foto, Datei), „Start“, „Rezepte“, „Planer“, „Einkauf“, „Gruppen“, Kategorien mit Punkt und Anzahl, Profil-Eintrag unten (→ `/profile`)
- Seitenleiste ein- und ausklappen (Tooltips, Zustand bleibt nach Neuladen)
- Handy: Tab-Leiste; „+“-FAB „Neues Rezept“ auf Start, `/recipes` und Kategorieseiten, „Hinzufügen“ auf einer Einkaufsliste; FAB verdeckt keinen Inhalt
- Unbekannte Route zeigt 404 mit „Zur Startseite“; Seitenleiste mit „Start“ und „Rezepte“, Tab-Leiste am Handy ebenso
- `/profile`: Avatar (Handy) bzw. Profil-Eintrag unten → Profil; Handy-Titel „Profil“, dort kein Avatar und kein aktiver Tab; Design Hell/Dunkel/System; „Kategorien ›“ → `/categories` → Zurück → `/profile`; „Abmelden“ (rot, nur REST) → `/login`
- Kopfzeilen-Titel je Route (Rezepte / Neues Rezept / Rezept bearbeiten / Rezept); genau ein h1 pro Seite
- Breakpoint wechseln, ohne dass die Seite neu aufgebaut wird (Entwurf und Liste bleiben erhalten)

## Start
- `/` zeigt Datum, Begrüßung, Kategorien-Kacheln mit Anzahl und „Verwalten“, „Heute geplant“, „Geteilt mit dir“, „Gruppen“, „Zuletzt bearbeitet“ (6 Rezepte, „Alle Rezepte“ → `/recipes`); Kacheln führen auf `/categories/:id`

## Kategorien
- `/categories`: Liste mit Anzahl, „Neue Kategorie“ (Name, Farbe) anlegen, bearbeiten, löschen; Zurück
- `/categories/:id`: Kopf mit Name, Anzahl, Sichtbarkeit, Rezeptliste, Bearbeiten (Handy: Stift im Header)
- Im Rezept „Zu Kategorie hinzufügen“ (ohne Kategorie, „+“) bzw. „Kategorien“ (Stift): Popover (Desktop) bzw. Sheet (Handy), zuordnen, neue anlegen

- Geteilte Kategorie: Rezepte hinzufügen, „von …“ und Rolle, verlassen

## Planer
- `/planner`: Woche und Monat, vor/zurück, „Heute“, URL und Neuladen; Filter Alle/Ich/Gruppe; leerer Plan
- „Einplanen“ (Rezept oder Freitext, Tag, Mahlzeit, Plan) aus Planer und Rezept; bearbeiten, löschen mit Rückfrage
- „Woche kopieren“, „Slots verwalten“, Nährwerte pro Tag, „Überlegungen“
- „Einkaufsliste erstellen“: Zeitraum (auch „Bis“ vor „Von“), Zutaten auswählen, neue oder vorhandene Liste

## Einkauf
- Liste für sich oder eine Gruppe anlegen, umbenennen, löschen; leere Liste, unbekannte ID
- Artikel einzeln, „Mehrere auf einmal“, aus Rezept, aus dem Plan; bearbeiten; gruppiert nach Kategorien/Rezepten
- Abhaken und zurücknehmen, „Erledigte entfernen“; Änderungen anderer erscheinen von selbst (REST, zwei Nutzer)

## Teilen und Gruppen
- Dialog „Teilen“ für Rezept und Kategorie: Personen und Gruppen, Einladungslink, öffentlicher Link, QR-Code, Zurückziehen
- `/invite/:token`, `/r/:token`, `/c/:token`: abgemeldet und angemeldet, gültig, abgelaufen, unbekannt; „In mein Foodly übernehmen“
- `/groups`: anlegen, Mitglieder, Gruppenseite

## Rezeptliste
- Suche (Name, Tags, Abschnitte), Leeren-✕, Hinweis zur Zutatensuche bei 0 Treffern; Zurück verhält sich sinnvoll
- Filter: Kategorie, Tags, Zutaten, Max. Dauer, Rolle, Teilen-Status; Filter-Sheet am Handy mit Zähler-Badge
- Aktive Filter als Chips entfernen; „Filter zurücksetzen“
- Sortierung (Name, Arbeitszeit, Gesamtzeit, Bewertung, auf- und absteigend), Ansicht ausführlich/kompakt, Gruppierung nach Kategorie, Gruppen ein- und ausklappen
- URL teilen, neu laden, Zurück; persönliche Voreinstellung bei leerer URL; Scrollposition nach Rückkehr vom Rezept
- Ergebnisanzahl („N Rezepte“, „N+ Rezepte“ solange Seiten ausstehen); Zustände Laden, Fehler mit Erneut-versuchen, leer und keine Treffer; Nachladen beim Scrollen, Nachladefehler mit Erneut-versuchen unter der Liste (Zahl bleibt „N+“)

## Rezeptdetail
- Portionen bzw. Faktor per Eingabe und ±, ungültige Eingabe (leer, 0, negativ); Mengen mit Dezimalkomma; Abhaken; Wachhalten
- Bewertung: Popover am Desktop, Bottom-Sheet am Handy, Entfernen, Durchschnitt bei gemeinsamen Rezepten, Demo-Hinweis (REST)
- Bilder, Lightbox (Zähler, Pfeile, Escape, Thumbnails; Handy: Wischen, keine Pfeile, Thumbnails per Finger scrollbar, senkrechtes Ziehen am Streifen bewegt die Seite dahinter nicht); REST-Modus ohne Fotos (Platzhalter)
- Tags als Icon oder Name; Tag-Tokens im Text
- Zeit-Chips in Schritten legen einen Timer pausiert mit voller Dauer an und öffnen das Panel; er läuft erst mit „Start“ (#753). Ein zweiter Tipp legt keinen zweiten an
- Nährwerte pro Portion/gesamt; Abkürzungen (g, EL …) mit Erklärung; „Meine Notiz“ anlegen, bearbeiten, bleibt nach Neuladen; Kommentare senden und löschen
- Kein Zugriff (403) und unbekannte ID (404) zeigen einen verständlichen Zustand
- Quelle als Link; Kopie erstellen (öffnet den Editor als Entwurf, angelegt erst mit „Anlegen“, Verlassen legt nichts an; offline deaktiviert; Handy im ⋯-Menü für alle Rollen); Löschen mit Dialog (inkl. Fehlerfall); Bearbeiten nur mit Rechten; ungültige ID

## Koch-Modus
- „Kochen“ öffnet `/recipes/:id/cook` mit gewählter Größe; Schritte vor/zurück, Zutaten je Schritt, Zeit-Chips legen Timer pausiert an, ✕ beendet zurück zum Rezept

## Editor
- Neu: Anlegen nur mit Titel → Detailseite, Verwerfen
- Neues Rezept aus Foto (Platzhalter-Prüfansicht) und aus URL (Adresse/Quelltext, QR-Code), Verlassen-Hinweis beim Import-Entwurf
- Bearbeiten: Autosave mit Status (Speichert / Gesichert / Fehler mit Erneut-versuchen), Warnung beim Schließen des Tabs, „Fertig“ zeigt den neuen Stand
- Grunddaten (Titel mit Tag-Vorschau, Quelle, Zeiten, Größe Portionen/Freitext), Tags, Notizen
- Zutaten: Katalog-Auswahl oder Freitext, Zusatz-Spalte (nur bei Katalog-Zutat), Reihenfolge ändern, entfernen
- Abschnitte und Schritte hinzufügen, verschieben, entfernen; Bilder hochladen, Hauptbild wählen
- Kein Zugriff für Betrachter; ungültige ID

## Konto und Verwaltung (REST)
- Registrieren mit Einladungscode (Link mit `?code=`), falsche Eingaben korrigieren und erneut absenden, benutzter Code; Login falsch/richtig, `next=` bleibt erhalten, Abmelden
- `/admin` nur für Admins (sonst 404): Personen, Gruppen, Einladungen, Zutaten
- `/datenschutz` und `/lizenzen` ohne Login; `/glossary`

## Timer, Theme, Bedienbarkeit
- Timer-Knopf: Popover (Desktop) bzw. Sheet (Handy); Schnellwahl und Dauer über drei Rollen (Std/Min/Sek) oder Texteingabe; benannte und unbenannte Timer
- Pause, Fortsetzen, Neustart, Löschen; Alarm mit Toast und Stopp; Countdown in der Kopfzeile
- Timer überleben Navigation und Neuladen (benannte)
- Theme Hell/Dunkel/System über das Segment „Design“ auf `/profile`
- Profil „Offline“: Offline-Modus, Laden/Hochladen/Bilder, Speicher-Limit (auch per Eingabe), Jetzt synchronisieren, Cache leeren
- Tastatur: sichtbarer Fokus auf allen Bedienelementen; Handy: Tippflächen ≥ 40 px
