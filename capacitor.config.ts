import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'io.github.p1umpudding.foodly',
  appName: 'Foodly',
  webDir: 'dist',
  // A LAN test against an http:// backend switches this to 'http' locally, never committed (docs/native.md).
  server: { androidScheme: 'https' },
  // Monochrome drawable (android/app/src/main/res/drawable/ic_stat_foodly.xml); the app icon would show as a white square.
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_foodly' },
    // src/native/appShell.ts hides the splash after the first render, with a 3 s fallback if rendering fails.
    SplashScreen: { launchAutoHide: false },
    // Live updates of the web bundle from our own Pages site (#563, src/native/liveUpdate.ts): manual mode, no Capgo
    // cloud. autoUpdate off = no update checks against Capgo; statsUrl '' = no statistics or health pings.
    CapacitorUpdater: { autoUpdate: false, statsUrl: '', shakeMenu: false },
  },
}

export default config
