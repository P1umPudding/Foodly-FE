# Native App (Android und iOS)

Foodly läuft in einer Capacitor-Hülle als App. Entscheidung und Grenzen: [ADR 0005](decisions/0005-native-shell.md),
Code: `src/native/` ([`architecture.md`](architecture.md) §6a).

## Voraussetzungen

- Node ≥ 22 (Capacitor 8; `.nvmrc` nennt 24).
- Android: Android Studio mit SDK.
- iOS: ein Mac mit Xcode. Die iOS-Projekte nutzen Swift Package Manager, CocoaPods ist nicht nötig.

Im Linux-Container laufen `npm run build:native` und `npm run cap:sync`; öffnen und starten geht nur mit Android Studio
bzw. Xcode.

## Mock- und REST-Build

`npm run build:native` (`tsc && vite build --mode native`) baut nach `dist/`, immer mit `base` `/`, auch wenn
`SKAILE_PREVIEW_BASE` gesetzt ist. Vite liest im Modus `native` zusätzlich `.env.native` und `.env.native.local`.

- **Mock-Build (Standard):** `.env.native` (committet) setzt `VITE_MOCK=1`. Es gibt noch kein erreichbares Backend.
- **REST-Build:** `.env.native.local` anlegen (nicht committet, `.gitignore` deckt `*.local` ab):

  ```
  VITE_MOCK=
  VITE_API_URL=https://foodly.example/api/v1
  VITE_APP_URL=https://foodly.example
  ```

  `VITE_API_URL` gehört in diese Datei selbst: Ein Wert aus `.env.local` gilt sonst auch hier, und
  `http://localhost:…` zeigt auf dem Gerät auf das Gerät selbst (der Build warnt bei `localhost`; nur der
  iOS-Simulator erreicht so den Mac).

Der Build bricht ab, wenn weder `VITE_MOCK=1` noch eine absolute `VITE_API_URL` (`https://…` oder `http://…`) gesetzt
ist. Ein REST-Build bricht außerdem ohne absolute `VITE_APP_URL` ab (die Web-Adresse der App für „Link teilen“, #513:
geteilte Links zeigen nie auf `capacitor://` oder `localhost`). Ein Mock-Build ohne `VITE_APP_URL` zeigt „Link
teilen“ nicht. Variablen aus der Shell haben Vorrang vor den Dateien (`VITE_MOCK= npm run build:native` ist ein REST-Build).

## REST-Build gegen den Server

Für die App gegen das produktive Backend auf der VM (`docs/deployment.md`) in `.env.native.local`:

```
VITE_MOCK=
VITE_API_URL=https://api.<domain>/api/v1
VITE_APP_URL=https://<domain>
```

Dieselbe URL nutzt das Web-FE auf Cloudflare Pages (`scripts/deploy-fe.sh`, `FOODLY_API_URL`). `CORS_ALLOWED_ORIGINS`
auf dem Server muss die Web-Origin `https://<domain>` und die App-Origins enthalten (siehe [CORS](#cors)); die Vorlage
dafür ist `deploy/.env.prod.example` im Backend-Repo. Danach `npm run cap:sync`.

## Synchronisieren, öffnen, starten

```bash
npm run cap:sync        # build:native + cap sync: kopiert dist/ nach android/ und ios/, aktualisiert Plugins
npm run cap:assets      # Icon und Splash aus assets/ nach android/ und ios/ (siehe unten)
npx cap open android    # Android Studio, dann Gerät/Emulator wählen und starten
npx cap open ios        # Xcode (Mac), Team für die Signierung wählen, Gerät wählen und starten
```

`android/` und `ios/` sind committet; die kopierte Web-App (`android/app/src/main/assets/public/`,
`ios/App/App/public/`) und Build-Artefakte ignorieren die `.gitignore`-Dateien darin. Nach dem Sync zeigt
`git status` dort keine Änderungen, solange Capacitor-Version und Plugins gleich bleiben.

## Lokaler Test gegen ein Backend im LAN

Für ein Backend unter `http://<LAN-IP>:8080` (ohne HTTPS) lokal, **nicht committet**:

- `capacitor.config.ts`: `server.androidScheme: 'http'`, sonst blockiert Android die Aufrufe als Mixed Content.
- `.env.native.local`: `VITE_MOCK=` und `VITE_API_URL=http://<LAN-IP>:8080/api/v1`. Der Build warnt bei `http://`.

Danach `npm run cap:sync`, vor einem Commit beides zurücksetzen. Der Weg ist für Android gedacht und noch nicht am Gerät
geprüft. iOS blockiert `http://` über die App Transport Security; ob eine lokale Ausnahme in `Info.plist` (etwa
`NSAllowsLocalNetworking`) für eine LAN-IP reicht, ist nicht verifiziert.

## CORS

Die App ruft das Backend von einem eigenen Origin aus auf. Für einen REST-Build muss das Backend beide in
`CORS_ALLOWED_ORIGINS` aufnehmen ([B20](backend-questions.md)):

- iOS: `capacitor://localhost`
- Android: `https://localhost` (mit `androidScheme: 'https'`; beim LAN-Test `http://localhost`)

## Entry-Check

Der Web-Entry-Chunk enthält keinen Capacitor-Code. Nach `npm run build` (Web, nicht `build:native`):

```bash
entry=$(grep -oE 'src="/assets/index-[^"]+\.js"' dist/index.html | sed 's/^src="\///; s/"$//')
[ -n "$entry" ] && ! grep -qE '@capacitor|registerPlugin' "dist/$entry" && echo "Entry frei von Capacitor"
```

`SKAILE_PREVIEW_BASE` muss dafür ungesetzt sein, sonst liegt der Entry unter einem Unterpfad und `$entry` bleibt leer
(ohne die Prüfung `[ -n "$entry" ]` meldete der Check dann fälschlich Erfolg).

Der Name kommt aus `dist/index.html`, weil auch andere Chunks `index-*.js` heißen (Mocks, später Capacitor selbst).
Dazu darf native Arbeit den Entry nicht vergrößern: keine neue Größenwarnung (`chunkSizeWarningLimit` in
`vite.config.ts`).

## Timer-Benachrichtigungen

`src/native/timerNotifications.ts` (`@capacitor/app`, `@capacitor/local-notifications`). Läuft ein Timer im Hintergrund
ab, kommt die Benachrichtigung „<Name> ist fertig“ mit Systemton; im Vordergrund klingelt nur der In-App-Alarm. Danach
steht der Timer auf „abgelaufen“, ohne Alarm und Toast. Tippen auf die Benachrichtigung öffnet das Timer-Panel.

- **iOS:** Beim Wechsel in den Hintergrund bekommt jeder laufende Timer eine lokale Benachrichtigung zu seiner Endzeit,
  bei der Rückkehr werden alle storniert.
- **Android (#656):** Das eigene Plugin `TimerNotifications` übernimmt beides, Alarm und laufende Anzeige
  ([ADR 0012](decisions/0012-native-timer-plugin.md)). Jeder laufende oder angehaltene Timer hat eine dauerhafte stille
  Benachrichtigung (Kanal „Laufende Timer“, `timers-running`) mit Countdown, „Pause“ bzw. „Fortsetzen“ und „Stopp“, ab
  zwei Timern gruppiert. Am Ende ersetzt sie „… ist fertig“ im Kanal „Timer“ (`timers`).
  - `android/app/src/main/java/io/github/p1umpudding/foodly/`: `TimerNotificationsPlugin.java` (Brücke),
    `TimerNotifications.java` (Anzeige, Alarme, Speicher), `TimerReceiver.java` (Knöpfe, Alarm, Neustart),
    `TimerBoard.java` (Regeln; Tests: `cd android && ./gradlew :app:testDebugUnitTest`).
  - Im Vordergrund klingelt die App und meldet das dem Plugin. Für jeden anderen abgelaufenen Timer kommt „… ist
    fertig“, auch wenn er genau beim Öffnen oder Verlassen der App endet.
  - `src/native/androidTimers.ts` schickt bei jeder Änderung alle Timer und holt die in Benachrichtigungen getippten
    Aktionen ab, auch die aus der Zeit, in der die App beendet war.
  - Beim Start gilt der Stand des Plugins (`getBoard`): Es speichert sofort, die WebView ihren `localStorage` erst
    Sekunden später. Ohne das wäre ein Timer weg oder wieder da, wenn die App direkt nach einer Änderung beendet wird.
  - „Datenschutz“ und „Lizenzen“ liegen außerhalb von `RequireAuth`, dort gibt es keinen `TimerProvider`. Die
    Benachrichtigungen bleiben stehen, und am Ende klingelt das Plugin, auch im Vordergrund.
  - **Neue Hülle:** seit `android/shell-version` 6. Ein Live-Update mit diesem Web-Stand braucht die neue APK.

- Berechtigung: Der erste Timer-Start fragt danach. Abgelehnt läuft der Timer trotzdem, nur ohne Benachrichtigung;
  das Timer-Panel sagt das dann oben (ohne Link in die Einstellungen). Android zählt schon die erste Ablehnung, denn
  gefragt wird danach nicht mehr.
- Android: Ohne „Wecker und Erinnerungen“ (ab Android 14 Standard) plant die App ungenau; die Benachrichtigung kann
  dann Minuten zu spät kommen, spätestens bei der Rückkehr in die App. Das Timer-Panel weist darauf
  hin; sein Knopf „Genaue Wecker erlauben“ öffnet die Einstellung. Geprüft wird beim Öffnen des Panels und bei jeder
  Rückkehr in den Vordergrund.
  `SCHEDULE_EXACT_ALARM` steht im Manifest, `USE_EXACT_ALARM` bewusst nicht.
- iOS: Auch Kontrollzentrum oder ein Systemdialog zählen als Hintergrund. Läuft ein Timer dort ab, klingelt nur die
  Benachrichtigung. Während der Berechtigungsabfrage selbst ist noch nichts erlaubt: Ein Timer, der dabei abläuft,
  klingelt gar nicht (betrifft nur Timer von wenigen Sekunden).
- Tippt man im abgemeldeten Zustand auf eine Benachrichtigung, öffnet sich das Panel nach der nächsten Anmeldung.
  Beim Abmelden werden ausstehende und bereits angezeigte Timer-Benachrichtigungen entfernt.
- Wird die App im Hintergrund beendet, setzt der nächste Start einen abgelaufenen Timer wie bisher auf seine volle Dauer
  zurück.

## Bildschirm wach und externe Links

`src/native/keepAwake.ts` (`@capacitor-community/keep-awake`): Die Android-WebView und iOS vor 18.4 haben keine Screen
Wake Lock API. In der App läuft `useWakeLock` deshalb immer über das Plugin, im Web unverändert über die API. Der
Schalter „Bildschirm anlassen“ erscheint nativ immer, im Koch-Modus eingeschaltet, auf der Rezeptseite aus. Verlassen
der Seite oder Ausschalten gibt den Bildschirm frei. Schlägt das Plugin fehl, springt der Schalter auf aus.

`src/native/openExternal.ts` (`@capacitor/browser`): Der Quelle-Link eines Rezepts öffnet nativ im In-App-Browser
(Android: Custom Tabs, ohne passenden Browser der Standardbrowser; iOS: SFSafariViewController), damit die App-WebView
erhalten bleibt (E7). Im Web bleibt er ein normaler Link in einem neuen Tab.

## Link teilen (Share, #513)

`src/native/share.ts` (`@capacitor/share`): „Link zum Rezept“ im Teilen-Dialog (für alle Rollen, #600) und „Link teilen“ an öffentlichen Links (#516) öffnet nativ das
System-Teilen-Menü mit `<VITE_APP_URL>/recipes/<id>` bzw. `/r/<token>`. Ein abgebrochenes Menü ist kein Fehler. Im Web nutzt
`src/lib/shareLink.ts` `navigator.share` nur auf Touch-Geräten (`pointer: coarse`), sonst die Zwischenablage mit dem
Toast „Link kopiert“; das Plugin wird dort nie geladen. App Links / Universal Links (der Link öffnet die App) sind
nicht Teil davon.

## Rezepte exportieren (Filesystem, #646)

Der WebView kennt keine Downloads. `src/native/cacheFile.ts` (`@capacitor/filesystem`) schreibt die Export-Datei nach
`Cache/exports/` und `shareNativeFile` (`src/native/share.ts`) öffnet damit das System-Teilen-Menü („In Drive
speichern“, „Dateien“, Messenger …). Die Datei geht in 1,5-MB-Stücken als Base64 über die Brücke. Frühere Exporte löscht
erst der nächste Export, nicht das Schließen des Menüs: Die empfangende App liest dann womöglich noch.

- **Neue Hülle:** seit `android/shell-version` 4. Ein Live-Update mit diesem Web-Stand braucht die neue APK.
- **iOS:** Vor einer Abgabe im App Store braucht das Plugin einen Eintrag in `PrivacyInfo.xcprivacy`
  (`NSPrivacyAccessedAPICategoryFileTimestamp`, Grund `C617.1`). Die Datei gibt es noch nicht.

## Rezepte importieren (Dateiauswahl, #647)

Kein Plugin: `<input type="file">` öffnet im WebView die Dateiauswahl des Systems. In der App steht kein `accept` am Feld,
weil Android `.json` und `.zip` je nach Quelle unter verschiedenen MIME-Typen führt und sie sonst ausgraut. Die Datei wird
stückweise gelesen, ein großes ZIP liegt nie ganz im Speicher.

## Teilen an Foodly (#645)

Aus anderen Apps lässt sich ein Link, ein Text mit Link oder ein Foto an Foodly teilen.

- **Android-App:** `MainActivity` hat zwei `intent-filter` für `ACTION_SEND` (`text/plain`, `image/*`). Das eigene
  Plugin `ShareTargetPlugin.java` liest den Intent (Kaltstart und laufende App, beides über `handleOnNewIntent`) und
  hält den letzten Share bereit, bis das Web ihn mit `consume()` abholt. Ein Foto kopiert es im Hintergrund nach
  `cacheDir/shared/` (höchstens 20 MB). Adapter: `src/native/shareTarget.ts`, eingebunden über `NativeShareListener`
  (nur angemeldet; ein Share vom Kaltstart wartet bis nach dem Login). Text → `/share?text=…`, Foto → „Rezept aus Foto“
  mit diesem Bild. Ein eigenes Plugin statt eines Community-Plugins: Es liest nur einen Intent, bringt keine neue
  Abhängigkeit mit, und die Hülle hängt an keiner fremden Version.
- **Neue Hülle:** seit `android/shell-version` 3. Ein Live-Update mit diesem Web-Stand braucht die neue APK. Die
  Hüllenprüfung in `build-apk.sh` sieht nur Capacitor-Plugins aus `package.json`, ein Plugin in der App nicht. Ändert
  sich `ShareTargetPlugin.java`, muss `shell-version` deshalb von Hand steigen. Eine ältere Hülle ohne Plugin stört nicht,
  der Adapter bleibt dann still.
- **Web-App (installiert):** `share_target` im Manifest (`GET ./share`, `url`, `text`, `title`). Nur Links, keine
  Dateien: Der Service Worker verarbeitet bewusst nichts.
- **`/share`:** zieht die erste Adresse aus `url`, `text` oder `title` und öffnet den URL-Import mit ihr
  (`/recipes/new?import=url&url=…`, der Abruf startet sofort). Ohne Link erscheinen ein Hinweis und das Menü „Neues
  Rezept“. Abgemeldet geht es zum Login und danach zurück zu `/share` mit denselben Parametern.

## Artikel einsprechen (Spracherkennung, #837)

`src/native/speech.ts` macht aus Gesprochenem Text für die Schnelleingabe der Einkaufsliste, immer auf Deutsch (`de-DE`).
Foodly speichert und sendet keinen Ton; umwandeln tut ihn die Spracherkennung von Gerät oder Browser.

- **App:** `@capgo/capacitor-speech-recognition` 8.6.0 (MPL-2.0; ab 9.x braucht es Capacitor 9). Gewählt vor
  `@capacitor-community/speech-recognition`, weil es auf dem Gerät erkennen kann.
- **Erkennung auf dem Gerät** nur, wenn das deutsche Sprachmodell schon da ist. Android fragt das über das eigene Plugin
  `OnDeviceSpeechPlugin.java` (ab Android 13), nicht über `isOnDeviceRecognitionAvailable` von Capgo: Das meldet auch ein
  Modell, das erst geladen werden müsste. `start()` lädt es dann und schaltet das Mikrofon danach ein, auch wenn der
  Dialog längst zu ist, und auf Android 13 fehlt die Download-Schnittstelle. Ohne Modell erkennt der Standarddienst des
  Geräts, meist auf Servern des Anbieters.
- **Android-Manifest:** `RECORD_AUDIO` (gefragt wird beim ersten Tippen) und `<queries>` für
  `android.speech.RecognitionService`. Ohne `<queries>` sieht die App ab Android 11 keinen Erkennungsdienst.
- **iOS:** `NSMicrophoneUsageDescription` und `NSSpeechRecognitionUsageDescription` in `Info.plist`.
- **Web:** Web Speech API, wo der Browser sie hat; Chrome erkennt auf dem Gerät, wenn Deutsch dort geladen ist. Der Header
  `Permissions-Policy` erlaubt dafür `microphone=(self)`.
- **Ende:** „Stopp“, 4 s ohne neuen Text, 10 s ohne ein Wort, Schließen des Dialogs, App im Hintergrund.
- **Neue Hülle:** seit `android/shell-version` 7. Eine ältere Hülle ohne Plugin zeigt den Knopf nicht. Ändert sich
  `OnDeviceSpeechPlugin.java`, muss `shell-version` steigen.

## Kamera (Rezeptfotos, Rezept aus Foto, QR-Code)

`src/native/camera.ts` (`@capacitor/camera`, #359): „Foto aufnehmen“ in „Rezept aus Foto“ fragt nativ nach Kamera oder
Fotomediathek (`getPhoto` mit `CameraSource.Prompt`, Ergebnis als DataUrl). Im Web gibt es die
Dateiauswahl, auf Android zusätzlich „Foto aufnehmen“ (siehe unten); das Plugin wird dort nie geladen. iOS braucht die vorhandenen
Texte `NSCameraUsageDescription` und `NSPhotoLibraryUsageDescription`. Android braucht seit #419 die Berechtigung
`CAMERA` im Manifest (Live-QR, siehe unten). Weil sie deklariert ist, fragt `@capacitor/camera` sie auch für „Foto
aufnehmen“ zur Laufzeit ab; wer sie verweigert, kann dort noch aus der Galerie wählen. Auf dem Gerät noch nicht
geprüft (Folge-Issue).

„Fotos hinzufügen“ im Editor (#962): Auf Android bietet die Dateiauswahl die Kamera oft nicht an, in der App nie:
Capacitors `BridgeWebChromeClient.onShowFileChooser` öffnet sie nur bei `capture` zusammen mit `image/*`. Deshalb öffnet
die Fläche dort (`isAndroid()`, App und Browser) ein Menü:

- „Foto aufnehmen“: in der App `takeCameraPhoto` (`getPhoto` mit `CameraSource.Camera`, ohne Rückfrage), im Browser ein
  eigenes `<input accept="image/*" capture="environment">`. „Rezept aus Foto“ hat im Android-Browser denselben Knopf.
- „Aus Galerie wählen“: die Dateiauswahl wie bisher, auch mehrere Bilder.
- Kamera verweigert oder nicht vorhanden: Hinweis „Kein Zugriff auf die Kamera. …“. Das Plugin liefert dafür keine
  Fehlercodes, `isCameraUnavailable` erkennt die Texte aus `LegacyCameraFlow.java` (bei Plugin-Updates prüfen).
- Ein Browser mit „Desktopwebsite“ gibt sich nicht als Android aus und behält die einfache Dateiauswahl.

iOS und Desktop öffnen direkt die Auswahl.

„QR-Code scannen“ im URL-Import (#405) zeigt seit #419 auch nativ die Live-Vorschau (`QrScanner`, `getUserMedia` in der
WebView, kein Barcode-Plugin; Owner-Entscheidung). Die WebView ist ein Secure Context (Android `androidScheme:
'https'`, iOS `capacitor://`). Android: `CAMERA` steht im Manifest (`uses-feature` für Kamera und Autofokus mit
`required="false"`, damit Geräte ohne Kamera oder Autofokus die App weiter installieren können); Capacitors `BridgeWebChromeClient` fragt die Berechtigung beim ersten
Scan ab. iOS: `NSCameraUsageDescription` nennt auch das QR-Scannen; WKWebView kann `getUserMedia` ab iOS 14.3. Statt
der Dateiauswahl des Webs bietet der Scanner „Foto aufnehmen oder wählen“: Er stoppt die Live-Kamera und öffnet den
nativen Prompt (`takeQrPhoto`, Überschrift „QR-Code“); das Foto wird wie ein gewähltes Bild dekodiert
(`src/import/qr.ts`). Das ist auch der Ausweg ohne Kamera-Berechtigung. Ein Foto ohne Link hinterlässt einen Hinweis
unter dem Adressfeld mit „Anderes Foto“.

## Anmeldung (Preferences)

`src/native/storage.ts` (`@capacitor/preferences`): iOS kann den `localStorage` der WebView leeren, dann wäre man
abgemeldet. Nativ liegt die Sitzung deshalb in Preferences (E5); `src/api/auth.ts` hält sie im Speicher, `bootstrap()`
lädt sie vor dem ersten Render, und jedes Schreiben geht durch (in einer Warteschlange, das letzte gewinnt). Im Web
bleibt alles bei `localStorage["foodly.auth"]`.

- Migration: Liegt beim Start nur in `localStorage` eine Sitzung, wird sie nach Preferences übernommen und danach aus
  `localStorage` gelöscht; liegt in beiden eine, gewinnt Preferences. Schlägt die Übernahme fehl, bleibt die alte Kopie
  bis zum nächsten Start (ein Abmelden löscht sie mit).
- Fehler: Ein fehlgeschlagenes Laden (oder keine Antwort nach 3 s) zählt als abgemeldet, nichts wird gelöscht. Ein
  fehlgeschlagenes Schreiben wird nur protokolliert, die App läuft mit dem Stand im Speicher weiter; nach einem Neustart
  gilt der zuletzt erfolgreich gespeicherte Stand (meist: abgemeldet, oder die Sitzung läuft beim ersten Refresh ab).
  Antwortet ein Schreiben gar nicht, wartet der Aufrufer höchstens 3 s; spätere Schreibvorgänge warten in der
  Warteschlange, bis es sich erledigt.
- Nach einem Token-Refresh wartet die Anfrage, die ihn ausgelöst hat, auf das Schreiben (höchstens 3 s). Wird die App
  beendet oder stürzt sie ab, bevor das Schreiben angekommen ist, ist man danach abgemeldet (der alte Refresh-Token ist
  beim Backend schon ungültig).
- Backup (Android, #342, #502): Die Preferences-Datei `CapacitorStorage.xml` (die Sitzung) und die WebView-Daten
  (`app_webview/`: Offline-Speicher in IndexedDB, `localStorage`) sind vom Google-Backup und von der Geräteübertragung
  ausgeschlossen, alles andere wird weiter gesichert (`allowBackup="true"`). Regeln:
  `res/xml/backup_rules.xml` (`fullBackupContent`, Android ≤ 11, gilt dort auch für die Übertragung) und
  `res/xml/data_extraction_rules.xml` (`dataExtractionRules`, Android 12+, `<cloud-backup>` und `<device-transfer>`);
  `cap sync` lässt beide und das Manifest in Ruhe, `src/native/androidBackup.test.ts` prüft sie. Nach einer
  Wiederherstellung oder auf einem neuen Gerät ist man abgemeldet, Offline-Kopien, Timer und Listenzustand fehlen dort
  (das Theme auch). Ausgeschlossen ist auch `FoodlyTimers.xml` (#656): Sonst meldete ein neues Gerät längst
  abgelaufene Timer. iOS (Preferences in UserDefaults, im iCloud-Backup) ist noch offen
  (verschlüsselter Speicher ist kein Ziel).

## Offline-Einstellungen (Preferences, #364)

Aus demselben Grund liegen die Offline-Einstellungen nativ unter `foodly.offline.settings` in Preferences.
`src/api/offline/settings.ts` hält sie im Speicher (die App liest sie synchron), `bootstrap()` lädt sie parallel zur
Sitzung, jedes Speichern geht durch. Im Web bleibt es bei `localStorage`. Die Übernahme aus `localStorage` läuft wie bei
der Sitzung. Antwortet Preferences beim Start nicht (3 s), gilt die `localStorage`-Kopie bzw. die Voreinstellung, und
die nächste Änderung überschreibt den gespeicherten Stand (bewusst hingenommen, wie bei der Sitzung). Die Einstellungen
liegen damit auch in `CapacitorStorage.xml` und sind wie die Sitzung vom Android-Backup ausgeschlossen.

## Netztyp (Network, #362)

`src/native/network.ts` (`@capacitor/network`) liefert den Netztyp für „Nur WLAN“ (Laden, Hochladen, Bilder): `wifi`
gilt als WLAN, `cellular`, `none` und `unknown` als mobil (sichere Seite), ebenso ein Plugin, das nicht (3 s) oder mit
Fehler antwortet. Änderungen kommen über `networkStatusChange`; ein Wechsel zu WLAN stößt den Offline-Sync an
(`OfflineSync.tsx`), denn er löst kein `online`-Ereignis aus. Nach der Rückkehr in den Vordergrund fragt die App den
Typ neu ab (iOS meldet Wechsel im Hintergrund nicht sicher); ist es jetzt WLAN, startet der Sync ebenso. Solange der
Listener steht, merkt sie sich die Antwort. Im Web entscheidet `navigator.connection`: `wifi`/`ethernet` WLAN, ein anderer Typ mobil, kein Typ
(Desktop-Browser, Safari, Firefox) WLAN. Das Plugin ist über `npm run cap:sync` in `android/` und `ios/` eingetragen;
die Berechtigung `ACCESS_NETWORK_STATE` bringt es selbst mit.

## Icon, Splash, Statusleiste

- **Quellen:** `assets/` (`icon-only.png`, `icon-foreground.png`, `icon-background.png`, `splash.png`,
  `splash-dark.png`), abgeleitet aus `public/favicon.svg` (Kochmütze wie `BrandMark`, #525; hellgrün, #839):
  `node assets/brand-icons.mjs` rendert sie zusammen mit den PWA-Icons in `public/icons/` aus dem SVG neu (nach jeder
  Änderung am Favicon). `npm run cap:assets` erzeugt aus `assets/` die Dateien unter `android/app/src/main/res/` und
  `ios/App/App/Assets.xcassets/`; sie sind committet. `cap:assets` läuft nur für Android und iOS und lässt `public/`
  unverändert. `assets/adaptive-icon.mjs` läuft danach mit: Es
  rendert die Adaptive-Icon-Ebenen neu (das Werkzeug schreibt sie in 48 dp, unscharf; der Hintergrund bekommt die
  vollen 108 dp ohne Inset) und ersetzt das querformatige `drawable-night/splash.png` durch das hochformatige. Die
  Legacy-Icons `mipmap-*/ic_launcher*.png` (nur Android 7) lässt es, wie das Werkzeug sie erzeugt. Danach `git status` prüfen: Das Werkzeug formatiert
  `AndroidManifest.xml` und `AppIcon.appiconset/Contents.json` um, ohne Inhalt zu ändern; das nicht übernehmen.
- **Splash:** `launchAutoHide: false` (`capacitor.config.ts`). `src/native/appShell.ts` blendet ihn nach dem ersten
  Render aus (`ThemeProvider`); scheitert das Rendern, nach spätestens 3 s. Scheitert das Ausblenden selbst, versucht
  es der 3-s-Fallback noch einmal.
- **Android:** Der System-Splash zeigt das App-Icon auf `#fafafa` bzw. `#0f0f0f` (`windowSplashScreenBackground`,
  `values(-night)/colors.xml`); `splash.png` ist der Fensterhintergrund dahinter. Am Gerät auf Android < 12 und ≥ 12
  prüfen. Der dunkle Icon-Hintergrund hebt sich vom hellen Splash ab; auf dem dunklen trägt die hellgrüne Kochmütze.
  **Neue Hülle:** Das hellgrüne Icon (#839) kommt mit `android/shell-version` 5, also erst mit einer neuen APK.
  **iOS:** `splash.png` bzw. `splash-dark.png` im Launch-Screen.
- **Statusleiste:** Die Symbole folgen dem aufgelösten Theme (dunkel → helle Symbole), auch bei „System“ und einem
  Wechsel im OS. Keine Hintergrundfarbe, das Layout bleibt Edge-to-Edge.

## Release-APK (Android, #560)

Jeder Deploy aus `production` baut eine signierte Release-APK gegen das produktive Backend und legt sie unter
`https://foodly.kolja-kempe.com/app/foodly.apk` ab, dazu `/app/version.json` (Version, Commit, sha256). Gebaut wird mit
`scripts/build-apk.sh` (JDK 21, Android-SDK), `versionCode` ist die Commit-Anzahl, `versionName` die Version aus `package.json` (`0.5.0`, #736; Datum + Hash stehen als `build` in `version.json`).
Alle Releases sind mit demselben Schlüssel (Alias `foodly`, bei Kolja) signiert, sonst lässt Android kein Update zu.
Debug-Builds (`npm run cap:sync`, Android Studio) bleiben bei `versionCode` 1 und „1.0“. Ablauf, Secrets, lokaler Bau
und Workflow: [`deployment.md`](deployment.md), Abschnitt 7.

## Nach Updates suchen (Android, #562)

Im Profil der Android-App steht „App-Update“ mit „Nach Updates suchen“ (im Browser und unter iOS nicht). Die App liest
`${VITE_APP_URL}/app/version.json` (nur HTTPS, `cache: 'no-store'`, `foodly.appUpdate()`) und vergleicht `versionCode`
mit dem installierten (`App.getInfo().build`, `src/native/appInfo.ts`). Seit den Live-Updates (#563, unten) zählt
`minShellVersion` statt `versionCode` (fehlt es, wie in einer `version.json` von vorher, gilt `versionCode`): eine
neue APK braucht es nur, wenn das aktuelle Web-Bundle eine neuere Hülle verlangt. Ist sie größer: „Update: <installiert> → <neu>“ (beide `versionName` im Format `X.Y.Z` und verschieden, #736;
sonst „Update auf <versionName>“), das
`${VITE_APP_URL}/app/foodly.apk` mit `openExternal` im Browser (Custom Tab) öffnet; Android lädt die Datei herunter, der
Nutzer öffnet und installiert sie. Kein eigener Installer (kein `REQUEST_INSTALL_PACKAGES`, kein FileProvider, kein
nativer Code). Offline oder bei einem Fehler steht ein Hinweis darunter, kein Dialog.

**Neue Web-Stände (#794).** In einem Release-Build (mit `VITE_BUNDLE_VERSION`) kennt die Prüfung auch das Live-Update
(unten). Sie vergleicht `bundleVersion` mit dem laufenden Bundle, `foodly.liveUpdate.staged` und dem Bundle, das das
Plugin für den nächsten Start vorgemerkt hat (`getNextBundle`), und entscheidet so (`decideAppUpdate` in
`src/api/appRelease.ts`):

- **Hülle zu alt:** APK wie oben.
- **Neuer Web-Stand, noch nicht geladen:** „Neue Version <versionName> wird geladen …“. Der Download startet sofort, über
  denselben Weg wie beim Start (`downloadLiveBundle` in `src/api/liveUpdate.ts`). Läuft der des Starts noch, hängt sich
  das Tippen an ihn an.
- **Geladen und vorgemerkt:** „Version <versionName> ist bereit.“ und „Jetzt neu starten“. Der Knopf wartet auf
  Speichervorgänge, die noch laufen (`allPendingSaves`, höchstens 10 s), und schaltet dann sofort um (`reload`). Ohne
  Tippen wird die Version wie bisher beim nächsten Start aktiv. Weil der Nutzer selbst tippt, gilt der Schutz von
  Kochmodus und Editor hier nicht, der gilt nur fürs automatische Umschalten.
- **Download gescheitert:** „Update konnte nicht geladen werden. Später noch einmal versuchen.“ Jedes Tippen ist ein
  neuer Versuch und zählt mit zu den 3 Versuchen pro Version (unten). Nach dem letzten Versuch, bei falscher sha256 oder
  nach einem Rollback (`staged` gesetzt, nichts vorgemerkt) lädt die App die Version nicht mehr von selbst. Dann steht
  zusätzlich „APK herunterladen“ da. Nach einem Rollback hilft das nur, wenn der Fehler vorübergehend war, etwa ein
  erstes Rendern über 10 s.
- **Nichts Neueres:** „Foodly ist aktuell (Version <Release-Version des laufenden Bundles>).“

Liefern das Plugin oder die Preferences keine Antwort, entscheidet die Prüfung wie vor dem Live-Update. Debug- und
Hand-Builds ohne `VITE_BUNDLE_VERSION` verhalten sich wie vorher.

- **Automatisch:** beim Start höchstens einmal pro Kalendertag (`foodly.appUpdateCheckedAt` in Preferences); nur eine
  Antwort des Servers zählt, offline oder nach einem Fehler prüft der nächste Start erneut. Bei einer neuen Version der
  Toast „Neue App-Version verfügbar“ mit „Ansehen“ (ins Profil), das dann gleich „Update auf …“ zeigt. Den Toast gibt
  es auch für einen neuen Web-Stand und für einen, den die App nicht mehr von selbst lädt (#794). Die automatische
  Prüfung wartet auf den Download des Starts (`atStartDownload`), damit ein Start eine Version nie zweimal lädt. Nur
  wenn der Start nichts oder eine andere Version geladen hat (seine `version.json` scheiterte, oder ein Deploy kam
  dazwischen), lädt sie selbst. Sonst bleibt die Prüfung still (kein Hinweis im Profil). Liegt noch keine APK auf dem
  Server, gilt die App als aktuell.
- **Lesen erlaubt:** Die App läuft unter `https://localhost` ohne CSP; `version.json` erlaubt jeden Origin
  (`Access-Control-Allow-Origin: *`, `src/securityHeaders.ts`), also reicht `fetch`, kein `CapacitorHttp`.
- **Cloudflare-Challenge:** Beantwortet `foodly.kolja-kempe.com` Anfragen aus der App mit einer Challenge (`403`, ohne
  CORS-Header), meldet die Prüfung „Prüfung gerade nicht möglich“. Abhilfe wie in [`deployment.md`](deployment.md),
  Abschnitt 7: `/app/*` von der Challenge ausnehmen.
- Ein Mock-Build ohne `VITE_APP_URL` zeigt den Abschnitt nicht; mit ihm ist die Mock-App immer aktuell
  (`versionCode` 1).

## Live-Updates des Web-Bundles (Android, #563)

Die Release-App holt neue Web-Stände selbst, ohne neue APK. Eine neue APK braucht es nur noch, wenn sich die native
Hülle ändert (Plugins, Rechte, `android/`, `capacitor.config.ts`).

- **Plugin:** `@capgo/capacitor-updater` 8.54.4 (Lizenz MPL-2.0; die letzte Version für Capacitor 8, ab 9.0 braucht
  es Capacitor 9). Rechte: das Plugin selbst fordert keine; über seine Abhängigkeit `androidx.work` kommt
  `FOREGROUND_SERVICE` ins Manifest (normales Recht, keine Abfrage beim Nutzer). Es bringt außerdem Googles
  `play:app-update` mit, das die App nicht aufruft. Betrieb im
  **manuellen, selbst gehosteten Modus**: `autoUpdate: false` (keine Update-Abfrage bei Capgo), `statsUrl: ''` (keine
  Statistik, keine Health-Pings), kein Shake-Menü (`capacitor.config.ts`). Adapter: `src/native/liveUpdate.ts`
  (dynamisch importiert, der Entry-Check bleibt grün), Ablauf: `src/api/liveUpdate.ts`, Entscheidung:
  `decideLiveUpdate` in `src/api/appRelease.ts`.
- **Server:** `scripts/build-apk.sh` legt den Web-Teil des nativen Builds als `/app/bundle-<versionCode>.zip` neben die
  APK. `version.json` bekommt `bundleVersion` (= `versionCode`), `bundleUrl`, `bundleSha256` und `minShellVersion`. Pages
  ersetzt mit jedem Upload den ganzen Stand, also liegt nur das letzte Bundle online.
- **Tag-Symbole (#767, #793):** `dist/tag-icons/` (Lucide und Tabler als Sprites, ein File je Set und erstes Zeichen des Namens;
  Fluent Emoji einzeln; zusammen rund 1 700 Dateien, siehe `scripts/build-tag-icons.mjs`) liegt in APK und Bundle-ZIP.
  Das ZIP wächst dadurch um rund 2,1 MB (gemessen 19.12.2026: 1 085 130 → 3 219 434 Byte mit `cd dist && zip -qr -X`).
  Budget laut Spec: höchstens +4 MB; das Build-Skript schätzt den Anteil von `tag-icons/` am ZIP und bricht darüber ab.
  Die 25-MiB-Prüfung von `build-apk.sh` bleibt weit darunter.
- **Nur Release-Builds:** `build-apk.sh` setzt `VITE_BUNDLE_VERSION` (die Version des Bundles, das gerade läuft). Ein
  Build von Hand (`npm run cap:sync`, Android Studio) hat sie nicht und wird nie durch ein Bundle vom Server ersetzt.
- **Beim Start**, im Hintergrund nach dem ersten Rendern: `version.json` lesen (nur HTTPS, `bundleUrl` ebenso). Ist
  `bundleVersion` neuer als das laufende Bundle und `minShellVersion` ≤ der installierten Hülle (`versionCode` der APK),
  lädt das Plugin die ZIP und prüft die sha256 (eine Abweichung verwirft das Bundle, `src/native/liveUpdate.ts` prüft
  zusätzlich). Das Plugin meldet eine falsche sha256 wie einen abgebrochenen Download; nach drei gescheiterten
  Downloads derselben Version (`foodly.liveUpdate.attempts`) gibt die App sie auf, bis eine neuere kommt. Das Bundle wird mit `next` vorgemerkt, mit der Verzögerung `kill`, damit das Plugin nicht schon beim
  nächsten Wechsel in den Hintergrund umschaltet (das lädt die WebView neu, Kochmodus oder Editor wären weg). Beim
  **nächsten Start** schaltet `applyStagedBundle()` vor dem ersten Rendern um (`reload`), solange der Splash noch steht.
- **Rollback:** Nach dem ersten Rendern, mit geladener Sitzung, ruft die App `notifyAppReady()` (`ThemeProvider`, wie
  `hideSplash`). Bleibt der Aufruf aus (das Bundle startet nicht), geht das Plugin nach 10 s (`appReadyTimeout`) auf das
  vorige Bundle zurück. Jede geladene Version merkt sich die App (`foodly.liveUpdate.staged` in Preferences) und lädt
  sie kein zweites Mal, ob sie lief, zurückgesetzt oder wegen der sha256 verworfen wurde; erst eine neuere Version.
- **Hülle zu alt** (`minShellVersion` > installierte Hülle): kein Live-Update; „Nach Updates suchen“ (oben) bietet
  die APK an.
- **Offline oder bei Fehlern** (Netz, Challenge, kaputte `version.json`, Download) passiert beim Start nichts, ohne
  Meldung. „Nach Updates suchen“ zeigt den Stand (#794, oben). Der
  Download läuft nativ (OkHttp), eine Cloudflare-Challenge auf `/app/*` verhindert ihn genauso wie die Prüfung oben.
- **Versionsanzeige:** Unten im Profil steht „App <versionName der APK> · Web <Version des laufenden Bundles>“; nach
  einem Live-Update unterscheiden sich beide.
- **Neue APK:** Das Plugin verwirft beim Update der APK die geladenen Bundles (`resetWhenUpdate`, Standard) und startet
  mit dem Bundle aus der APK.

**`minShellVersion` pflegen.** `android/shell-version` ist ein Zähler (1, 2, …). Bei **jeder** Änderung an `android/`,
an `capacitor.config.ts` oder an einem Capacitor-Plugin in `package.json` im selben Commit um eins erhöhen. Als Plugin
zählt jeder Eintrag in `dependencies` oder `devDependencies`, dessen Name mit `@capacitor/`, `@capacitor-community/` oder
`@capgo/` beginnt (neu, entfernt oder andere Version), außer `@capacitor/cli`: das ist nur ein Build-Werkzeug und landet
nicht in der APK. Einträge unter `overrides` zählen nicht, auch nicht mit `@capacitor/cli` als Schlüssel.
`build-apk.sh` bricht ab, wenn sich eine dieser Dateien oder eines dieser Plugins seit dem letzten Erhöhen geändert
hat, und nennt sie. `minShellVersion` rechnet das Skript selbst aus: der `versionCode` des ersten
Commits auf der ersten Elternlinie (bei `production` die Release-Merges), der die letzte Erhöhung enthält. Jede ältere
APK hat einen kleineren `versionCode`, auch wenn `production` mehr Merge-Commits hat als `main` seither Commits.

**Zurücksetzen.** Ein kaputtes Bundle setzt das Plugin selbst zurück (oben). Von Hand, auf einem Gerät: App-Info →
Speicher → „Daten löschen“ (löscht auch die Anmeldung) oder die APK neu installieren; danach läuft das Bundle aus der
APK. Für alle: einen korrigierten Stand nach `production` mergen; Live-Updates gehen nur vorwärts, ein älteres Bundle
mit kleinerer Version lädt die App nicht. Ein Release ohne Live-Update: `android/shell-version` erhöhen, dann verlangt
das Bundle die neue APK.

## Prüfliste

Am Gerät nach einem Mock-Build (`npm run cap:sync`), jeweils auf Android und iOS:

- [ ] Die App startet ohne Fehler.
- [ ] Die Startseite zeigt die Mock-Daten.
- [ ] Navigation: Rezeptliste, Rezept, Koch-Modus, Kategorien, Profil und zurück.
- [ ] Safe Areas: oben (Statusleiste, Notch) und unten (Home-Indikator, Gestenleiste) ist nichts verdeckt.
- [ ] Über das Ende ziehen (#564, #628), Rezeptliste und ein langes Rezept: oben und unten weiter ziehen, als die
      Seite reicht. Nur der Inhalt gibt mit Widerstand nach (max. ~80 px) und federt beim Loslassen zurück; Header
      und Tab-Bar bewegen sich keinen Pixel (der native Effekt bleibt aus: Android kein Stretch, `MainActivity`;
      iOS: Capacitor schaltet `bounces` ab; das Federn ist `useRubberBand`). Ziehen in einem Sheet, im Kategorien-
      Griff oder seitlich in der Filterleiste federt nicht. Danach normal scrollen, nachladen, aus einem Rezept
      zurück: Position bleibt. Im Handy-Browser (Chrome, Safari) genauso, dort ohne Pull-to-Refresh. Bekannt: Ein
      Schwung, der erst nach dem Loslassen den Rand erreicht, federt nicht.
- [ ] iOS: „Fotos hinzufügen“ im Editor (Bereich „Bilder“) öffnet die Auswahl mit Kamera und Fotomediathek.
- [ ] Android, App und Browser: „Fotos hinzufügen“ im Editor (#962), mit und ohne vorhandene Bilder:
  - „Foto aufnehmen“ öffnet direkt die Kamera, danach kommt „Foto zuschneiden“. App: beim ersten Mal mit
    Kamera-Abfrage.
  - „Aus Galerie wählen“ öffnet die Auswahl, mehrere Bilder kommen in der gewählten Reihenfolge an.
  - Zurück aus Kamera oder Auswahl: nichts ändert sich, kein Fehler.
  - App, Kamera verweigert: Hinweis „Kein Zugriff auf die Kamera. …“, die Galerie funktioniert weiter.
  - Browser: „Rezept aus Foto“ → „Foto aufnehmen“ öffnet die Kamera.
- [ ] Foto zuschneiden (#867), im Editor und bei „Rezept aus Foto“:
  - Ein Foto hochkant aufnehmen: „Foto zuschneiden“ füllt den Bildschirm, das Foto steht richtig herum und ist ganz zu
    sehen, die Knöpfe liegen über der Systemleiste.
  - Ecken, Kanten und den Rahmen ziehen: Nichts scrollt, das Fenster bleibt offen. „Übernehmen“ zeigt genau den
    Ausschnitt.
  - Zurück-Taste (Android): wie „Abbrechen“, das Foto wird nicht hinzugefügt, der Editor bleibt offen.
  - Mehrere Fotos auf einmal: ohne Zuschnitt direkt hochgeladen.
- [ ] QR-Scan live (#419), Rezept anlegen → „Aus Link importieren“ → „QR-Code scannen“:
  - Beim ersten Scan erscheint die Kamera-Abfrage (iOS: notieren, ob zusätzlich eine WebKit-Abfrage kommt).
  - Erlauben: Die Vorschau läuft, ein QR-Code mit Link wird erkannt und der Import startet.
  - „Scan abbrechen“, Dialog schließen, App in den Hintergrund: Die Kamera ist aus (Kamera-Anzeige des Systems).
  - „Foto aufnehmen oder wählen“ direkt aus der laufenden Vorschau öffnet die Kamera (Android: Hardware rechtzeitig
    frei), ebenso ein Tippen darauf, solange noch „Kamera wird gestartet …“ steht; nach dem Prompt steht der Fokus im
    Adressfeld, ohne dass die Tastatur stört.
  - Verweigern: Hinweis „Kein Zugriff auf die Kamera …“; „Foto aufnehmen oder wählen“ funktioniert, mindestens die
    Galerie.
  - Android: „Rezept aus Foto“ → „Foto aufnehmen“ fragt jetzt ebenfalls nach der Kamera und funktioniert danach wie
    vorher.
- [ ] Android, Zurück-Taste (#325):
  - Ein offenes Sheet, ein Dialog, ein Menü oder die Fotoansicht schließt, die Seite bleibt.
  - Im Zutaten-Sheet mit offener Vorschlagsliste schließt erst die Liste, dann das Sheet.
  - Ohne Overlay geht es eine Seite zurück, nach einem direkten Einstieg (ohne Verlauf) zur Startseite.
  - Auf der Startseite und auf „Anmelden“ schließt die App. „Konto anlegen“ führt zurück zu „Anmelden“; nach einem
    direkten Einstieg (ohne Verlauf) schließt die App.
  - Ist die Tastatur offen, schließt Android zuerst die Tastatur. Das liegt beim System und gehört nicht zur App.
  - Tooltip: Schließt ein Sheet, geht der Fokus zurück auf seinen Auslöser. Hat der einen Tooltip (z. B. eine
    Zutatenzeile im Editor), öffnet der sich und nimmt das nächste `Escape`. Prüfen, ob dann ein zusätzlicher Druck
    nötig ist.
  - Zweimal schnell drücken, während ein Menü noch zuklappt: Der zweite Druck kann verloren gehen.
- [ ] Timer 1 Min. starten (beim ersten Start: Frage nach Benachrichtigungen erlauben), App in den Hintergrund: nach
      Ablauf kommt die Benachrichtigung „<Name> ist fertig“ mit Ton (iOS: Ton prüfen); Android: das Symbol in der
      Statusleiste ist die Foodly-Kochmütze, kein weißes Quadrat.
- [ ] Wie oben, aber den Bildschirm sofort nach dem Start sperren: Benachrichtigung mit Ton auf dem Sperrbildschirm.
- [ ] Timer im Vordergrund ablaufen lassen: nur der In-App-Alarm, keine zusätzliche Benachrichtigung, auch nicht nach
      kurzem Wechsel in den Hintergrund und zurück.
- [ ] Nach Ablauf im Hintergrund zurück in die App: Timer steht auf abgelaufen, kein verspäteter Alarm.
- [ ] Tippen auf die Benachrichtigung öffnet die App mit dem Timer-Panel.
- [ ] Android ohne „Wecker und Erinnerungen“: Der Wechsel in den Hintergrund öffnet keine Einstellungsseite, die
      Benachrichtigung kommt (eventuell verspätet). Das Timer-Panel zeigt „Timer können sich im Hintergrund um einige
      Minuten verspäten.“ mit dem Knopf „Genaue Wecker erlauben“; er öffnet die Einstellung. Dort erlauben und
      zurückkehren: Der Hinweis ist weg.
- [ ] Benachrichtigungen abgelehnt: Der Timer läuft trotzdem und klingelt im Vordergrund. Das Timer-Panel zeigt
      „Benachrichtigungen sind aus …“, ohne Knopf. In den Systemeinstellungen erlauben, zurückkehren: Der Hinweis ist
      weg.
- [ ] Ersten Timer im offenen Panel starten, die Frage nach Benachrichtigungen ablehnen: Spätestens beim nächsten
      Öffnen des Panels steht „Benachrichtigungen sind aus …“ da. (Geprüft wird beim Öffnen und bei der Rückkehr in den
      Vordergrund; ob der Systemdialog Letzteres auslöst, hängt vom System ab. Notieren, ob er sofort erscheint.)
- [ ] iOS mit erlaubten Benachrichtigungen und Android mit beiden Erlaubnissen: Das Timer-Panel zeigt keinen Hinweis.
- [ ] Koch-Modus: „Bildschirm anlassen“ ist sichtbar und an; der Bildschirm bleibt über die System-Sperrzeit hinaus an.
      Ausgeschaltet geht er normal aus.
- [ ] Rezeptseite: Der Schalter (Desktop-Zeile bzw. ⋯-Menü am Handy) funktioniert genauso; Verlassen der Seite gibt den
      Bildschirm frei.
- [ ] Quelle-Link eines Rezepts öffnet im In-App-Browser; Schließen („Fertig“ bzw. Android-Zurück) führt zurück zum
      Rezept.
- [ ] Icon auf dem Home-Bildschirm: Android rund und adaptiv (Kochmütze hellgrün auf Dunkel, scharf, nichts abgeschnitten),
      iOS.
- [ ] Splash hell und dunkel: Systemmodus umstellen, App neu starten. Der Splash verschwindet beim ersten Render;
      ein kurzes Skelett einer noch ladenden Seite danach ist in Ordnung.
- [ ] Android ≥ 12: Das Icon ist auf dem hellen System-Splash sichtbar.
- [ ] Statusleiste lesbar in hellem und dunklem Theme; ein Theme-Wechsel im Profil ändert die Symbolfarbe sofort.
- [ ] Theme „System“: Wechsel des OS-Modus bei offener App ändert die Symbolfarbe mit.
- [ ] Theme fest auf Hell, OS bei offener App auf Dunkel stellen (und umgekehrt): Die Symbole bleiben lesbar.

REST-Build (`.env.native.local`, siehe „Mock- und REST-Build“), jeweils auf Android und iOS:

- [ ] Anmelden, App beenden (aus dem App-Umschalter wischen), neu starten: weiterhin angemeldet, ohne kurzes
      „abgemeldet“.
- [ ] Abmelden, App beenden, neu starten: abgemeldet, die Anmeldeseite erscheint.
- [ ] Rezept öffnen, „Teilen“ → „Link zum Rezept“: Das System-Teilen-Menü öffnet sich mit
      `https://<domain>/recipes/<id>`. Menü schließen: keine Meldung. Link per „Kopieren“ im Menü einfügen: richtige
      Adresse, kein `capacitor://` oder `localhost`.
- [ ] Offline „Nur WLAN“ (Standard, #362): lädt im WLAN, nicht im Mobilfunk. Bei offener App von Mobilfunk zu WLAN
      wechseln: das Laden startet (Profil, Offline: „Zuletzt: …“ zeigt die neue Uhrzeit).
- [ ] Android, Backup (#342, #502), auf einem Emulator mit API ≤ 30 und einem mit API ≥ 31, alle Befehle im
      Repo-Wurzelordner:
  - REST-Build synchronisieren (`npm run cap:sync`), Debug-APK bauen (für `run-as`):
    `(cd android && ./gradlew assembleDebug)`, installieren:
    `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
  - App starten, anmelden, im Profil das Theme auf Dunkel stellen, mit Home in den Hintergrund schicken und etwa
    10 s warten (die WebView schreibt verzögert). Nicht `am force-stop`: Eine gestoppte App überspringt das Backup.
  - Vorher einen Timer stellen. `adb shell run-as io.github.p1umpudding.foodly ls . shared_prefs`: `app_webview`,
    `CapacitorStorage.xml`, `FoodlyTimers.xml` und weitere Dateien in `shared_prefs` sind da (notieren).
  - `adb shell bmgr enable true`, `adb shell bmgr list transports`, dann
    `adb shell bmgr transport com.android.localtransport/.LocalTransport` (der Stern in `list transports` muss
    danach dort stehen), `adb shell bmgr backupnow io.github.p1umpudding.foodly` (meldet „Success“).
  - `adb uninstall io.github.p1umpudding.foodly`, `adb install android/app/build/outputs/apk/debug/app-debug.apk`
    (stellt automatisch wieder her; sonst `adb shell bmgr restore <token> io.github.p1umpudding.foodly`, Token aus
    `adb shell bmgr list sets`).
  - Erwartet, vor dem ersten Start: `run-as … ls . shared_prefs` zeigt die übrigen notierten Dateien in
    `shared_prefs` wieder (die Wiederherstellung lief), aber weder `app_webview` noch `CapacitorStorage.xml` noch
    `FoodlyTimers.xml`. Beim
    Start: Anmeldeseite (abgemeldet), Theme wieder hell (es liegt im WebView-Speicher).
  - API ≥ 31, Geräteübertragung (auf API ≤ 30 deckt `backup_rules.xml` sie mit ab, kein eigener Test): vor
    `backupnow` `adb shell settings put secure backup_local_transport_parameters "is_encrypted=true,is_device_transfer=true"`,
    sonst gleich; danach `adb shell settings delete secure backup_local_transport_parameters`.

- [ ] Nach Updates suchen (#562), Android, mit zwei signierten Release-APKs (alt und neu, `versionCode` verschieden,
      die neue liegt unter `/app/foodly.apk` auf dem Server):
  - Alte APK installieren, anmelden, einen Timer stellen, ein Rezept offline speichern (Offline-Modus an).
  - Profil → „Nach Updates suchen“: „Update auf <versionName>“ mit dem Hinweis zum Browser erscheint. Im Flugmodus
    stattdessen der Offline-Hinweis, kein Dialog.
  - Am nächsten Tag (oder das Gerätedatum einen Tag vorstellen; App-Daten nicht löschen, sonst fehlt die Anmeldung für
    den letzten Punkt) beim Start der Toast „Neue App-Version verfügbar“, „Ansehen“ führt ins Profil. Ein zweiter
    Start am selben Tag zeigt keinen Toast.
  - „Update auf …“: Der Browser lädt `foodly.apk`. Download öffnen, „Installieren“ bestätigen (beim ersten Mal die
    Erlaubnis für den Browser geben).
  - Nach dem Update: weiter angemeldet, Timer, Offline-Rezept und Theme sind da; unten im Profil die neue
    `versionName`; „Nach Updates suchen“ meldet „Foodly ist aktuell (Version …).“

### Live-Updates (Android, #563, Owner am Gerät)

Zwei Releases A und B (B mit sichtbarer Änderung, ohne Änderung an der Hülle), beide mit `FOODLY_BUILD_APK=1`
deployt; `/app/*` ohne Cloudflare-Challenge.

- [ ] Release A installieren (APK), starten, anmelden. Profil unten: „App A · Web A“.
- [ ] Release B veröffentlichen. App A beenden (aus „Zuletzt verwendet“ wischen) und starten: läuft noch A, lädt B im
      Hintergrund. Beenden und noch einmal starten: B ist aktiv (Änderung sichtbar, Profil „App A · Web B“),
      angemeldet, keine Meldung.
- [ ] Zwischen den Starts die App nur in den Hintergrund schicken und zurückholen: kein Neuladen, die Seite bleibt.
- [ ] Rollback: ein absichtlich kaputtes Bundle C veröffentlichen (z. B. Release, dessen `main.tsx` vor `render()`
      wirft). Zweimal starten wie oben: beim zweiten Start steht der Splash ~10 s, dann läuft wieder B. Weitere Starts
      laden C nicht erneut. Danach C durch einen heilen Release D ersetzen; D kommt wie B an.
- [ ] Nach Updates suchen (#794): Release B veröffentlichen, App A starten und sofort Profil → „Nach Updates suchen“:
      „Neue Version B wird geladen …“, dann „Version B ist bereit.“. „Jetzt neu starten“ schaltet sofort auf B um.
      Danach meldet die Prüfung „Foodly ist aktuell (Version B).“. Mit `/app/bundle-*.zip` hinter einer Challenge:
      Fehlertext, beim dritten Versuch zusätzlich „APK herunterladen“.
- [ ] Hülle zu alt: Release mit erhöhtem `android/shell-version`: kein Live-Update, „Nach Updates suchen“ bzw. der
      Toast bietet die APK an; nach deren Installation „App E · Web E“.
- [ ] Offline starten: nichts passiert, keine Meldung.

### Laufende Timer (#656, Owner am Gerät, Android)

Mit einer APK ab `shell-version` 6:

- [ ] Timer „Nudeln“ 5 Min. starten: Noch im Vordergrund erscheint eine stille Benachrichtigung mit Name und Countdown.
      Beim allerersten Timer erscheint sie, sobald Benachrichtigungen erlaubt sind.
- [ ] Bildschirm sperren und wieder einschalten: Der Countdown ist weitergelaufen.
- [ ] Zweiten Timer starten: zwei Benachrichtigungen in einer Gruppe. Wegwischen: Sie erscheinen wieder.
- [ ] „Pause“: „pausiert · m:ss“, in der App ist der Timer angehalten. „Fortsetzen“: läuft in beiden weiter.
- [ ] App aus der Übersicht wischen, dann „Pause“, eine Minute warten, „Fortsetzen“, App öffnen: Die Restzeit stimmt.
- [ ] App aus der Übersicht wischen, „Stopp“: Benachrichtigung weg, es klingelt nichts, in der App ist der Timer weg.
- [ ] App aus der Übersicht wischen und ablaufen lassen: „Nudeln ist fertig“ mit Ton und Vibration statt des Countdowns.
- [ ] Timer starten und die App sofort (unter 3 s) aus der Übersicht wischen, dann öffnen: Der Timer läuft weiter. In
      der App löschen und sie sofort wegwischen, dann öffnen: Er klingelt nicht mehr (ein benannter steht wieder auf
      voller Dauer).
- [ ] Bei laufendem Timer Profil → „Datenschutz“: Der Countdown bleibt, am Ende kommt „… ist fertig“.
- [ ] In der App ablaufen lassen: nur der In-App-Alarm, der Countdown verschwindet.
- [ ] In der App anhalten, fortsetzen, löschen: Die Benachrichtigung folgt.
- [ ] Tipp auf die Benachrichtigung, bei offener und bei beendeter App: Das Timer-Panel öffnet sich.
- [ ] Gerät neu starten, während ein Timer läuft: Der Countdown ist wieder da und klingelt am Ende.
- [ ] Abmelden: Alle Timer-Benachrichtigungen sind weg.

### Rezepte exportieren (#646, Owner am Gerät)

Mit einer APK ab `shell-version` 4:

- [ ] Profil → Daten → „Rezepte exportieren“, eigene mit Bildern: Fortschritt läuft, danach öffnet sich das Teilen-Menü.
- [ ] Die Datei in Drive bzw. „Dateien“ speichern und am Rechner öffnen: ZIP mit `foodly-export.json` und `images/`.
- [ ] Rezept → ⋯ → „Als Datei exportieren“: Nur dieses Rezept ist gewählt; per Messenger teilen kommt an.
- [ ] Teilen-Menü abbrechen: keine Fehlermeldung.
- [ ] Ein großer Export (alle Rezepte mit Bildern) läuft durch, ohne dass die App abstürzt.

### Rezepte importieren (#647, Owner am Gerät)

- [ ] „Neues Rezept“ → „Aus Datei“ → ein exportiertes ZIP aus Downloads: Die Dateiauswahl zeigt ZIP und JSON wählbar an.
- [ ] ZIP mit einem Rezept: Entwurf im Editor; nach „Anlegen“ sind die Bilder da.
- [ ] ZIP mit mehreren Rezepten: Liste, Fortschritt, „Abbrechen“ und „Alle importieren“; danach stehen sie in der Liste.
- [ ] Ein großes ZIP (mehrere hundert MB) wird gelesen, ohne dass die App abstürzt.
- [ ] Datei aus Google Drive auswählen: wird gelesen.
- [ ] Flugmodus: Die Auswahl ist gesperrt, mit Hinweis.

### Teilen an Foodly (#645, Owner am Gerät)

Mit einer APK ab `shell-version` 3:

- [ ] Chrome → Teilen → Foodly: Der Import öffnet sich mit der Adresse und lädt sofort. Einmal bei laufender App,
      einmal mit beendeter App (Kaltstart).
- [ ] Chefkoch-App → Teilen → Foodly (Text mit Link): Der Import startet mit dem Link.
- [ ] Galerie → ein Foto teilen → Foodly: „Rezept aus Foto“ öffnet sich mit dem Foto, die Erkennung läuft. Ein zweites
      Foto bei offener Seite ersetzt das erste.
- [ ] Ein Text ohne Link: Hinweis „Kein Link gefunden“ mit dem Menü „Neues Rezept“.
- [ ] Abgemeldet teilen: Erst kommt der Login, danach startet der Import.
- [ ] Mit einem geänderten neuen Rezept offen teilen: Erst kommt „Entwurf verwerfen?“.
- [ ] Nach dem Import die App aus „Zuletzt verwendet“ wieder öffnen: Der Import startet nicht noch einmal.
- [ ] PWA: In Android Chrome installieren. Die Web-App erscheint im Teilen-Menü, Teilen eines Links öffnet den Import.

### Artikel einsprechen (#837, Owner am Gerät)

Mit einer APK ab `shell-version` 7:

- [ ] Einkaufsliste → Mikrofon über dem Plus: Beim ersten Mal fragt Android nach dem Mikrofon. Erlauben: „Foodly hört
      zu“, der Text läuft mit, die Vorschau folgt. Nichts wird von selbst hinzugefügt.
- [ ] Nach einer Sprechpause endet die Aufnahme. Noch einmal aufnehmen: Das Neue steht in einer eigenen Zeile darunter.
- [ ] „Stopp“, Dialog schließen und Home-Taste während der Aufnahme: Die Mikrofon-Anzeige von Android geht aus.
- [ ] Mikrofon ablehnen (oder in den Einstellungen entziehen): Hinweis im Dialog, Tippen geht weiter.
- [ ] Nichts sagen: „Nichts verstanden“, vorhandener Text bleibt.
- [ ] Flugmodus nach dem Öffnen der Liste: Der Knopf ist gesperrt wie das Plus.
- [ ] Ältere APK mit neuem Web-Stand (falls möglich): kein Mikrofon-Knopf, kein Absturz.

## Web-App installieren (PWA)

Unabhängig von der Capacitor-App lässt sich die Web-App aus dem Browser installieren (#345): Chrome (Android und
Desktop) und Samsung Internet bieten „App installieren“ an, die installierte App startet ohne Browserleiste mit eigenem
Icon. Grundlage sind `public/manifest.webmanifest` (Icons aus `public/icons/`, URLs relativ, folgen also `base`) und der
Service Worker `public/sw.js`, der die App-Shell cacht (#539, Entscheidung
[`decisions/0008-pwa-app-shell-cache.md`](decisions/0008-pwa-app-shell-cache.md)).

- **Registrierung** (`src/serviceWorker.ts`, aufgerufen in `src/main.tsx`) nur im Web-Produktionsbuild: nicht in
  `vite dev`, nicht in Tests, nicht bei `--mode native` (dort entfernt der Build den Code) und nicht in der
  Capacitor-Hülle (`isNative()`). `sw.js` landet zwar auch im nativen `dist/` (als unausgefüllte Vorlage), wird dort
  aber nie registriert.
- **Offline-Start:** Der Build schreibt die Precache-Liste und eine Build-ID in `dist/sw.js` (Plugin
  `foodly:sw-precache` in `vite.config.ts`, `src/swPrecache.ts`): `index.html` (als `./`), alle JS/CSS-Chunks
  einschließlich der Lazy-Routen, Fonts, Icons, Manifest und `favicon.svg`. Nach einem Besuch mit Netz startet die App
  offline per Reload, Kaltstart und Deep Link und arbeitet mit dem Offline-Speicher (`src/api/offline/`).
  - Navigationen: erst das Netz, nach 3 s oder ohne Netz das gecachte `index.html` (SPA-Fallback).
  - Precachte Dateien und `assets/*`: aus dem eigenen Cache, sonst aus dem Cache einer wartenden neuen Version, sonst
    Netz. Ein Reload mit Netz holt `index.html` frisch und kann so schon die neue Version laden, während der alte
    Worker noch aktiv ist; deren Chunks findet er im wartenden Cache.
  - HTML statt CSS, JS oder Schrift (SPA-Fallback für eine fehlende Datei, #860) wird nie gespeichert und nie aus dem
    Cache ausgeliefert, sondern am Browser-Cache vorbei neu geladen.
  - **Nie aus dem Cache:** `/api/*` (auch unter einem Unterpfad), die APK unter `/app/` (`foodly.apk`,
    `version.json`, #560; auch der Download-Link geht immer ans Netz), Bilder (auch die Mock-Bilder in `recipes/`,
    `tags/`) und alles, was nicht in der Liste steht. Diese Anfragen gehen unverändert ans Netz.
- **Updates:** Eine neue Version installiert sich im Hintergrund (Cache `foodly-<Build-ID>`) und wartet. Die App zeigt
  „Neue Version verfügbar“ mit „Neu laden“ (`UpdateToast`, nur angemeldet: Login und Registrieren haben keinen
  Toaster); der Klick aktiviert sie, und alle offenen Tabs laden ohne Rückfrage neu, damit keine Seite alten Code mit
  neuem Cache mischt. Ohne Klick wird die neue Version aktiv, sobald
  alle Foodly-Tabs bzw. die installierte App geschlossen waren. Beim Aktivieren löscht der Worker alle anderen
  `foodly-*`-Caches. Nach Updates sucht die App beim Laden und jedes Mal, wenn sie wieder in den Vordergrund kommt.
- **Header** (`dist/_headers`, `src/securityHeaders.ts`): `/`, `/index.html` und `/sw.js` mit `Cache-Control:
  no-cache`, damit der Browser neue Versionen sofort sieht; `/assets/*` (gehashte Namen) `immutable`. Die CSP erlaubt
  den Worker mit `worker-src 'self'`.
- **Unterpfad:** Die Worker-URL ist `${BASE_URL}sw.js`, der Scope (Standard: Ordner des Workers) also `base`, z. B.
  unter `SKAILE_PREVIEW_BASE`; die Precache-Pfade sind relativ dazu.
- **iOS/Safari:** Installation über Teilen → „Zum Home-Bildschirm“; der Offline-Start sollte dort ebenso gehen (nicht auf
  einem Gerät geprüft).
- **Brave, Firefox:** ohne Gewähr, das Verhalten liegt beim Browser. Echte installierte Apps (WebAPK, eigenes Icon im
  App-Drawer) legen auf Android zuverlässig nur Chrome und Samsung Internet an; andere Browser bieten oft nur eine Verknüpfung an.
- **Entfernen:** `sw.js` nicht einfach löschen. Die SPA-Weiterleitung (`public/_redirects`) liefert dann `index.html`
  aus, das Update schlägt fehl und installierte Worker bleiben (samt Cache). Stattdessen eine `sw.js` ausliefern, die im
  `activate` ihre `foodly-*`-Caches löscht und sich selbst abmeldet (`self.registration.unregister()`).

Prüfen: `npm run build && npm run preview`, in Chrome öffnen, DevTools → Application: unter „Service workers“ genau ein
aktiver `sw.js`, unter „Manifest“ keine Installierbarkeitsfehler, unter „Cache storage“ ein `foodly-<Build-ID>` mit der
App-Shell. Dann unter „Network“ „Offline“ wählen: Reload, ein Deep Link (`/recipes/5`) und ein neuer Tab starten die
App. Neuer Build (etwas ändern, `npm run build`, Preview neu starten) und Reload: Der Toast „Neue Version verfügbar“
erscheint (die Seite selbst kann wegen „Netz zuerst“ schon die neue Version sein), „Neu laden“ aktiviert den neuen
Worker, und unter „Cache storage“ bleibt nur der neue Cache.

**Hinweis im Profil (#561):** Im Browser zeigt das Profil „App installieren“ (`src/components/profile/InstallApp.tsx`,
Plattform-Erkennung in `src/lib/installTarget.ts`): im Android-Browser die APK, auf dem Desktop Chromes/Edges
gemerkten `beforeinstallprompt` (`src/hooks/useInstallTarget.ts`, ab dem Start in `src/main.tsx` abgefangen), auf iOS
„Teilen → Zum Home-Bildschirm“. Weil das Ereignis abgefangen wird, zeigt Chrome seine eigene Mini-Leiste nicht mehr;
im Chrome-Menü bleibt „App installieren“. In der App und in einer installierten PWA ist der Abschnitt ausgeblendet.
