# 0012 — Laufende Timer als Benachrichtigung: eigenes Android-Plugin

Status: umgesetzt mit #656 (Wunsch von Kolja, 16.12.2026), 2026-12-25.

## Kontext

In der Android-App soll jeder laufende Timer eine dauerhafte Benachrichtigung mit Countdown, Pause und Stopp haben,
auch bei beendeter App. `@capacitor/local-notifications` kann keinen vom System gezählten Countdown, und seine
Aktionen öffnen immer die App. Ein Stopp bei beendeter App könnte dort auch den geplanten Alarm nicht löschen.

## Entscheidung

- **Eigenes Capacitor-Plugin** `TimerNotifications` in `android/app/src/main/java/io/github/p1umpudding/foodly/`
  (Java, ohne neue Abhängigkeit), das zweite nach `ShareTarget` (#645). Es zeigt die laufenden Timer **und** plant den
  Alarm am Ende. Zwei Plugins für einen Timer liefen sonst auseinander.
- `local-notifications` bleibt für iOS und auf Android für die Berechtigungen.
- **Kein Foreground-Service.** Den Countdown zählt das System in der Benachrichtigung (Chronometer), den Alarm stellt
  der `AlarmManager`, die Knöpfe nimmt ein `BroadcastReceiver` entgegen. Dafür muss kein Prozess laufen. Ein Service
  bräuchte einen eigenen Typ mit Begründung im Play Store und brächte nichts dazu: Ab Android 14 lässt sich auch seine
  Benachrichtigung wegwischen.
- **Die App bleibt die Quelle.** Sie schickt bei jeder Änderung alle Timer (`sync`). Ein Tipp in der Benachrichtigung
  gilt sofort, gespeichert in SharedPreferences, und wartet dort als Aktion, bis die App ihn übernommen und mit dem
  nächsten `sync` bestätigt hat. Bis dahin zählt für diesen Timer der Stand des Plugins. Es ist derselbe Weg, ob die App
  läuft oder nicht.
- **Ausnahme beim Start:** Da zählt der Stand des Plugins, samt Nutzer-ID, damit nie Timer eines anderen übernommen
  werden. Es schreibt sofort auf die Platte, die WebView erst Sekunden später.
- **Regeln ohne Android-Klassen** in `TimerBoard.java`, damit JVM-Tests sie abdecken.

## Folgen

- Neue Hülle: `android/shell-version` 6.
- Nach einem Neustart des Geräts und nach einem App-Update setzt der Receiver Benachrichtigungen und Alarme neu.
- Ab Android 14 darf man auch dauerhafte Benachrichtigungen wegwischen. Dann erscheint sie gleich wieder, solange der
  Timer läuft oder pausiert ist.
- Ein Timer auf voller Dauer (noch nicht gestartet, oder ein benannter, der auf den nächsten Einsatz wartet) bekommt
  keine Benachrichtigung. Sonst bliebe nach jedem benannten Timer eine für immer stehen.
- Timer ohne Namen überstehen in der Android-App jetzt einen Neustart, solange sie eine Benachrichtigung haben.
- Entzieht jemand bei laufendem Timer „Wecker und Erinnerungen“, beendet Android die App und löscht den Alarm. Der Timer
  klingelt dann erst beim nächsten Öffnen der App.
- Ein Timer kennt sein Rezept nicht. Ein Tipp auf die Benachrichtigung öffnet deshalb das Timer-Panel, nicht den
  Koch-Modus.
