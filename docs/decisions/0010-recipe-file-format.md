# 0010 — Dateiformate für Rezept-Export und -Import

Status: angenommen (Inhalt aus #646, Daniel, 2026-12-16).

## Kontext

Rezepte sollen sich als Datei sichern, weitergeben und in andere Apps mitnehmen lassen (#646) und wieder einlesen lassen
(#647). Eine Sicherung muss vollständig sein, eine Weitergabe an fremde Apps braucht einen verbreiteten Standard. Ein
Format allein kann nicht beides.

## Entscheidung

Zwei Formate, beide erzeugt das Frontend (`src/export/`). Dateiname: `foodly-rezepte-YYYY-MM-DD.zip` bzw. `.json`.

### Foodly (vollständig)

Immer ein ZIP:

- `foodly-export.json`: `{ "format": "foodly-export", "version": 1, "exportedAt": "<ISO>", "recipes": [...] }`. Die
  Rezepte haben das Wire-Format `Recipe` aus `src/api/protocol.ts`, aber **ohne `owner`, `editors`, `viewers`
  und `myAccessSince`**. `rating` enthält höchstens die eigene Bewertung (mit der eigenen Nutzer-ID, wie auf dem Draht). Geschrieben wird nach einer festen Feldliste: Schickt das Backend
  später mehr Felder, landen sie nicht ungewollt in der Datei.
- `images/<hash>.<ext>` (jpg, png, webp): jedes Bild einmal, auch wenn mehrere Rezepte es nutzen. `mainImage` und `images`
  verweisen über `hash` darauf. Ohne Bilder, und für Bilder, die es auf dem Server nicht mehr gibt, fehlt auch der
  Verweis.

Jedes Rezept enthält `"time": null`. Die Freitext-Zeit gibt es seit #971 nicht mehr, ältere Apps halten eine Datei ohne das
Feld aber für ungültig. Beim Lesen wird `time` ignoriert und darf fehlen.

Nicht enthalten: Kategorien und die private Notiz (persönlich, hängen nicht am Rezept), Kommentare.

`isFoodlyExport` (`src/export/foodlyFormat.ts`) prüft eine geparste Datei vollständig; der Import nutzt denselben
Typ-Guard. Die IDs (Rezept, Bild, Zutat, Nutzer) gelten nur auf dem Server, von dem die Datei stammt: Der Import
verlässt sich auf Namen und `hash`, nicht auf IDs. **Version:** Eine Änderung, die alte Leser falsch verstehen würden, erhöht `version`. Neue optionale Felder
nicht.

### schema.org (für andere Apps)

`recipes.json`: ein Array aus `schema.org/Recipe` (JSON-LD, jedes Objekt mit `@context`). Mit Bildern in einem ZIP mit
denselben `images/<hash>.<ext>`, ohne Bilder die reine `.json`. Tag-Token in Texten (`{Vegan}`) werden zum Namen des Tags.

| Foodly | schema.org | Anmerkung |
|---|---|---|
| `name` | `name` | |
| `tags` | `keywords` | Namen, mit Komma getrennt, ohne Symbol |
| `source` | `url`, sonst `creditText` | `url` nur bei einer `http(s)`-Adresse |
| `workMinutes` | `prepTime` | ISO 8601, `PT1H30M` |
| `overallMinutes` | `totalTime` | |
| `sizeNumber`, `sizeText` | `recipeYield` | `["4", "4 Portionen"]`; ohne Zahl nur der Text |
| `sizeNote` | – | nur im Foodly-Format (#635) |
| `sections[].ingredients` | `recipeIngredient` | eine Zeile je Zutat, die Aufteilung auf Abschnitte entfällt |
| `sections[].steps` | `recipeInstructions` | `HowToStep`; ein Abschnitt mit Namen wird ein `HowToSection` |
| `nutrition` | `nutrition` | `NutritionInformation` je Portion, nur mit Portionszahl; `sodiumContent` in mg, dazu `saltContent` |
| `notes` | `description` | ein Absatz je Notiz |
| `mainImage`, `images` | `image` | relative Pfade, Hauptbild zuerst |
| `createdAt`, `updatedAt` | `dateCreated`, `dateModified` | |
| `rating` | entfällt | die eigene Bewertung ist keine `aggregateRating` |

`saltContent` ist keine schema.org-Eigenschaft (dort gibt es nur Natrium). Andere Apps übergehen sie, unser Parser
(`src/import/jsonLd.ts`) liest damit den Salzwert ohne Rundungsfehler.

### Abhängigkeit `fflate`

Für das ZIP kommt `fflate` dazu (rund 8 KB gzip, keine eigenen Abhängigkeiten, MIT). Der Browser hat keine ZIP-Funktion
(`CompressionStream` kann nur gzip/deflate), ein eigener ZIP-Schreiber und vor allem -Leser wäre mehr Code mit mehr
Fehlerquellen. JSZip ist deutlich größer. `fflate` schreibt gestreamt: Fotos liegen unkomprimiert (sie sind es schon) und
nur einmal im Speicher. Es lädt erst mit dem Export-Dialog.

## Folgen

- Nativ schreibt `@capacitor/filesystem` die Datei in den Cache der App, danach öffnet sich das Teilen-Menü
  (`docs/native.md`). Das Plugin ändert die Hülle: `android/shell-version` 4.
- Der schema.org-Weg verliert die eigene Bewertung, die Aufteilung der Zutaten auf Abschnitte, Tag-Symbole,
  Nährwerte ohne Portionszahl und jede dritte Nachkommastelle der Nährwerte. Tags mit Komma im Namen zerfallen. Zur
  Sicherung ist das Foodly-Format da.
- Import (#647, `src/import/recipeFile.ts`): ZIP bis 500 MB, `.json`, `.html` und der entpackte JSON-Teil bis 50 MB
  (Daniel, 22.12.). Der Inhalt entscheidet über die Art, nicht die Endung. Ein ZIP wird nicht ganz geladen:
  `src/import/zipFile.ts` liest das Verzeichnis und holt einzelne Einträge aus der Datei. `fflate` dekomprimiert nur, weil seine
  Leser das ganze ZIP im Speicher oder je Bild einen Durchlauf über die ganze Datei bräuchten.
- Bewertung beim Import (#831): Steht im Foodly-Export unter `rating` eine Bewertung mit der ID des angemeldeten Nutzers,
  wird sie nach dem Anlegen des Rezepts gesetzt (`foodly.rateImported`). Bewertungen anderer Nutzer werden still
  übergangen. Schlägt nur die Bewertung fehl, gilt das Rezept als importiert und die Meldung am Ende nennt die Zahl der
  fehlenden Bewertungen. Die Datei nennt ihren Server nicht: Auf einem anderen Server entscheidet dieselbe Nutzer-ID.
