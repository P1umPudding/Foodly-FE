# Timer: Dauer über 3 drehbare Rollen (Std/Min/Sek) einstellen, mit Text-Eingabe

> **Ursprünglicher Wunsch (Daniel, 29.11.2026):** „bitte mach die Timer UI anders: man soll die Zeit über 3 "drehbare Rollen" einstellen können. Also wie bei jeder Wecker App die es so gibt. Außerdem soll man die einzelnen Stellen der Rollen auch als Text bearbeiten können. achte darauf, dass nicht existierende oder unmögliche Zeiten nicht möglich sind."

## Context
Im Timer-Panel (`src/timers/TimerForm.tsx`) stellt man die Dauer heute in einem freien Textfeld ein („0:12:00“). Dazu gibt es die Schnellwahl 5/10/15/30 min. Ungültige Eingaben fallen erst beim Start mit einer Fehlermeldung auf.

## Goal
Die Dauer wird wie in einer Wecker-App über drei drehbare Rollen eingestellt: Stunden, Minuten und Sekunden. Jede Rolle lässt sich auch direkt als Text bearbeiten. Ungültige Zeiten lassen sich gar nicht erst einstellen.

## Behaviour
- Drei Rollen nebeneinander: **Std** (0–99), **Min** (0–59) und **Sek** (0–59). Der ausgewählte Wert steht hervorgehoben in der Mitte, darüber und darunter sind die Nachbarwerte abgeschwächt zu sehen. Die Werte stehen zweistellig da (05).
- Bedienung:
  - Touch: wischen, mit Schwung, der Wert rastet ein.
  - Maus: Mausrad oder ziehen.
  - Tastatur: Fokus auf der Rolle, Pfeil hoch/runter ±1, Bild hoch/runter ±10.
- Min und Sek laufen im Kreis (nach 59 kommt 00). Std läuft nicht im Kreis.
- **Text bearbeiten:** Ein Tipp oder Klick auf den Mittelwert einer Rolle macht ihn zu einem Eingabefeld. Es nimmt nur Ziffern an, höchstens 2. Enter, Tab oder Verlassen des Felds übernimmt den Wert, Escape bricht ab. Ein Wert außerhalb des Bereichs wird nicht übernommen: Das Feld wird kurz als ungültig markiert und springt auf den vorherigen Wert zurück. Ein leeres Feld zählt als 0.
- **Unmögliche Zeiten:** Ein Wert außerhalb der Bereiche lässt sich auf keinem Weg einstellen. Bei 00:00:00 ist „Starten“ deaktiviert.
- Die Schnellwahl-Buttons (5/10/15/30 min) und das Namensfeld bleiben. Die Buttons stellen die Rollen auf ihren Wert. Das freie Dauer-Textfeld und seine Fehlermeldung fallen weg.
- Das Panel funktioniert auf dem Handy und auf dem Desktop. Bei `prefers-reduced-motion` wird ohne Schwung-Animation eingerastet.
- Barrierefreiheit: Jede Rolle hat `role="spinbutton"` mit `aria-valuemin`, `aria-valuemax`, `aria-valuenow` und einem Label (Stunden, Minuten, Sekunden).

## Acceptance criteria
1. Im Timer-Panel gibt es statt des Dauer-Textfelds drei Rollen Std/Min/Sek mit den Bereichen 0–99, 0–59 und 0–59. Der Standard ist 00:05:00.
2. Wischen bzw. Ziehen und das Mausrad ändern den Wert der Rolle. Der Wert rastet auf eine ganze Zahl ein.
3. Mit Pfeil hoch/runter ändert sich die fokussierte Rolle um 1, mit Bild hoch/runter um 10. Min und Sek laufen über 59/00 im Kreis, Std stoppt bei 0 und 99.
4. Ein Klick oder Tipp auf den Mittelwert öffnet die Text-Eingabe. Ein gültiger Wert wird mit Enter oder Blur übernommen, Escape verwirft die Eingabe.
5. Werte wie 60 bei Min/Sek, 100+ bei Std (nicht möglich, max. 2 Ziffern) oder Nicht-Ziffern werden nicht übernommen. Die Rolle behält ihren vorherigen Wert.
6. Bei 00:00:00 ist „Starten“ deaktiviert. Sonst startet der Timer mit genau der eingestellten Dauer und dem Namen.
7. Die Schnellwahl stellt die Rollen auf 0:05:00, 0:10:00, 0:15:00 bzw. 0:30:00.
8. Jede Rolle ist ein `spinbutton` mit korrekten aria-Werten und Label.
9. Für die Rollen und die Text-Eingabe gibt es Tests: Bereich, Kreislauf, ungültige Eingaben und Start bei 0.

## Non-goals
- Keine Änderung an laufenden Timern (TimerRow), an den Benachrichtigungen oder an den Timer-Chips aus dem Schritt-Text.
- Keine neue Abhängigkeit für die Rollen. Eigene Komponente mit Pointer Events, so wie `useGripReorder`.

## Assumptions
- Höchstwert 99:59:59 (Daniel, 29.11.). `MAX_SECONDS` in `src/timers/parseDurationInput.ts` (heute 23:59:59) entsprechend anheben.
- Ungültige Text-Eingaben werden zurückgewiesen und nicht auf den Höchstwert begrenzt.

## Affected areas
- `src/timers/TimerForm.tsx` (Umbau), neu z. B. `src/timers/WheelPicker.tsx` (+ Tests)
- `src/timers/parseDurationInput.ts` (wird für das Formular ggf. nicht mehr gebraucht; behalten, falls woanders genutzt)
- `docs/design.md` bzw. die Mockups prüfen, ob es Vorgaben für das Timer-Panel gibt



## Clarifications
- 29.11. Daniel: Stunden bis 99. Technisch ok: Timer laufen über ein absolutes `endAt` (localStorage) und native Benachrichtigungen werden auf einen festen Zeitpunkt geplant; ein 99-h-Timer übersteht Neuladen/App-Neustart.


## Kommentare

## Assumptions (worker)
1. Logik der Rolle als reine Funktionen (`step(value, delta, min, max, wrap)`, Pixel-Offset → Wert bei fester Zeilenhöhe 40 px, Runden zum Einrasten) und unit-getestet. Komponententests feuern Pointer-, Wheel- und Key-Events; Schwung/Wischen wird nicht in jsdom getestet, sondern ist manuelle Prüfung.
2. Rolle: `touch-none`, natives `wheel`-Listener mit `{ passive: false }` (sonst scrollt das Panel mit). Ein Raster-Schritt = ±1; Trackpad-Deltas werden bis zu einer Zeilenhöhe aufsummiert.
3. Die Rolle selbst ist ein fokussierbares `div role="spinbutton"`. Klick/Tipp auf den Mittelwert (ohne Ziehen) öffnet die Text-Eingabe als postxl `Input` (`inputMode="numeric"`, max. 2 Ziffern, Label „Stunden/Minuten/Sekunden eingeben“); danach Fokus zurück auf die Rolle.
4. Eingabe nimmt höchstens 2 Ziffern an (Nicht-Ziffern werden gar nicht erst eingetragen); damit ist Std ≤ 99 automatisch. Min/Sek > 59 → kurz `border-destructive` (~600 ms), alter Wert bleibt.
5. Schnellwahl und „Starten“ übernehmen eine offene Text-Eingabe zuerst (Blur passiert ohnehin vorher).
6. „Starten“ bei 00:00:00 deaktiviert, ohne Tooltip.
7. `MAX_SECONDS` auf 99:59:59 anheben; `parseDurationInput` wird vom Formular nicht mehr gebraucht und ist sonst ungenutzt → entfernen (inkl. Test), falls nichts anderes es importiert.
8. Nur bestehende Tokens: Nachbarwerte `text-muted-foreground`, Mittelwert `text-foreground`, Auswahlband dezent (`bg-muted`). Tap-Ziele ≥ 40 px; drei Rollen passen in Popover (`w-90`) und Bottom-Sheet. Reduced Motion: ohne Schwung, direkt einrasten.
9. Kein design.md-Update; `TimerForm.test.tsx` wird neu geschrieben.

## Spec review
Frischer Reviewer-Subagent (Explore): 0 Blocker, 3 Major (Schwung in jsdom nicht testbar, Scroll-/passive-wheel-Konflikt, Text-Eingabe vs. spinbutton/postxl), 5 Minor (MAX_SECONDS-Risiko gering, Randfälle 2 Ziffern/offene Eingabe, UI-Zustände, design.md, Test-Neuschreiben). Alle über Annahmen oben geschlossen, keine Rückfrage nötig.
