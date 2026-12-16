# Eigene Bewertung per Slider in Viertelschritten (#535)

> **Wunsch (Kolja, 15.12.):** Die eigene Bewertung reicht von 1,00 bis 5,00 in 0,25-Schritten und wird per Slider
> gesetzt statt per Klick auf einen Stern. Backend: #534 (Stortox/foodly-backend v0.3.0, Migration 016) ist auf Prod.

## Context
`MyRatingInput` (`src/components/recipe/Rating.tsx`) setzt heute ganze Sterne über fünf Buttons. `assertRating`
(`src/api/views.ts`) erlaubt nur ganze Zahlen 1–5, Mock-Responder (`src/mocks/index.ts`, `ratings.set`) und
`foodly.setMyRating` (`src/api/index.ts`) prüfen damit. `formatRating` zeigt immer eine Nachkommastelle. `Stars`
kann schon Viertel füllen. Den postxl-`Slider` (Radix) nutzen bereits `DurationFilter` und `OfflineSettings`
(aria am Daumen per DOM, Touch-Vergrößerung des Daumens per `::after`).

## Behaviour
- **Slider** (`@postxl/ui-components` `Slider`), `min=1`, `max=5`, `step=0.25`; Radix rastet auf die Viertel ein.
  Bereich in Sternfarbe (`bg-star`, design.md). Zielfläche: Slider-Wurzel `h-10` (40 px), Daumen auf Touch per
  `::after` auf ≥ 40 × 40 vergrößert (Muster aus `OfflineSettings`).
- **Anzeige beim Ziehen:** Kopfzeile „Deine Bewertung“, rechts `Stars` (Viertelfüllung) und der Wert („4,25“), beide
  folgen dem Ziehen live. Unbewertet: leere Sterne und „Bewerten“.
- **Speichern** nur bei `onValueCommit` (Loslassen bzw. jede Taste). Radix committet nur, wenn der Wert vom angezeigten
  Entwurf abweicht; ein eigener Vergleich mit dem Rezeptwert entfällt (der wäre bei laufenden Speichervorgängen veraltet).
  Speichervorgänge laufen nacheinander (Kette), damit schnelle Tastenschritte in Reihenfolge ankommen. Der Slider wird
  währenddessen **nicht** deaktiviert (ein deaktivierter Radix-Daumen verliert den Fokus mitten in der Tastaturbedienung);
  angezeigt wird der lokale Entwurf, bis der letzte Speichervorgang fertig ist, danach wieder der Wert aus dem Rezept
  (nach Fehler also der alte Wert, Fehlermeldung wie heute inline). Ein Fehler bricht spätere Speichervorgänge nicht ab;
  jeder neue Speichervorgang löscht die alte Meldung.
- **Tastatur** (Radix): Pfeiltasten ±0,25, Pos1/Ende = 1/5. Daumen: `aria-labelledby` auf „Deine Bewertung“,
  `aria-valuetext` „4,25 von 5 Sternen“ bzw. „Nicht bewertet“ (per DOM wie in `DurationFilter`, postxl reicht keine
  aria-Props an den Daumen weiter).
- **Unbewertet startet leer:** Radix kennt keinen leeren Wert. Der Slider bekommt dann intern `1 − 0,25 = 0,75`
  (unter `min`; Radix klemmt die Position auf 0 %): Bereich ausgeblendet, Daumen `opacity-0` (bleibt fokussierbar);
  Tastaturfokus zeigt ein Ring um die Slider-Box. `aria-valuenow` steht dann bewusst auf 0,75 (unter `aria-valuemin`),
  `aria-valuetext` „Nicht bewertet“ ist, was Screenreader ansagen. Die Sternanzeige daneben ist `aria-hidden`.
  Jeder Tipp/Zug ergibt einen Wert ≥ 1 und ist damit eine Änderung, also ein Commit; auch Pos1 oder ein Pfeil setzt
  sofort 1 bzw. 1 (Radix klemmt auf `min`). So setzt der erste Tipp, Zug oder Tastendruck den Wert.
- **Haptik:** bei jedem Viertelschritt (Ziehen und Tasten) `navigator.vibrate(5)`, nur wenn `navigator.vibrate`
  existiert und `prefers-reduced-motion: reduce` nicht gilt; sonst nichts. Kleiner Helfer `src/lib/haptics.ts`.
- **Farbe:** postxl-Slider nimmt nur `className` an der Wurzel; Bereich per `[&_[data-slot=slider-range]]:bg-star`,
  Daumen graue Variante.
- **Entfernen** bleibt als Button wie heute (deaktiviert, solange der angezeigte Wert leer ist).
- **Format:** `formatRating(v)` für Einzelwerte: mindestens eine, höchstens zwei Nachkommastellen, Komma
  („4,0“, „4,25“, „4,5“, „4,75“). Neu `formatAverageRating(v)`: genau eine Nachkommastelle („4,3“) — benutzt für die
  Durchschnittszeile. Anzeigen, die entweder Einzelwert oder Durchschnitt zeigen (`visibleRating` → `RatingMeta`,
  Trigger), bleiben bei `formatRating`: `averageRating` rundet schon auf eine Stelle, daraus wird nie eine zweite.
- **`assertRating`:** 1–5 in Vielfachen von 0,25 (`Number.isInteger(v * 4)`), Meldung angepasst. Mock-Responder und
  `setMyRating` nutzen es schon; der Offline-Queue speichert die Zahl unverändert.

## Acceptance criteria
1. Slider in Viertelschritten mit Maus, Touch, Tastatur; Wert beim Ziehen sichtbar, Speichern beim Loslassen.
   Tests: Zug auf 4,25 ruft `setMyRating(id, 4.25)` genau einmal (nicht pro Zwischenschritt); Pfeil rechts von 4 →
   4,25, Pos1 → 1, Ende → 5; erster Tipp auf unbewertetem Rezept speichert.
2. Tests `formatRating`: „4,0“, „4,25“, „4,5“, „4,75“; `formatAverageRating`: „4,3“.
3. Entfernen funktioniert weiter (Test). `assertRating` weist 4,3, 0,75, 0, 6, NaN ab, nimmt 1, 4,25, 5 (Tests).
4. Haptik-Helfer: vibriert nur mit API und ohne reduced motion (Test).
5. Fünf lokale Checks grün.

## Non-goals
- Änderungen an Liste/Sortierung/Filter nach Bewertung (Werte sind schon `number`).
- Eigene Design-Notiz; Gestaltung folgt design.md (Sternfarbe, 40-px-Tippflächen).

## Affected areas
`src/api/views.ts` (+ Tests), `src/api/stubs.test.ts`, `src/components/recipe/Rating.tsx` (+ Tests),
`src/lib/haptics.ts` (neu, + Test), `src/api/offline/conflicts.ts` (Konflikttext „Bewertung: 4,25 von 5“, + Test).
Geprüft, unverändert: `RecipeRow`, `RecipeTile` (über `RatingMeta`), Sortierung/Filter.
