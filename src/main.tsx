import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { ThemeProvider } from './theme/ThemeProvider'
import { bootstrap } from './api'
import { startSplash } from './native/appShell'
import { applyStagedBundle } from './native/liveUpdate'
import { runLiveUpdate } from './api/liveUpdate'
import { registerServiceWorker } from './serviceWorker'
import { captureInstallPrompt } from './hooks/useInstallTarget'
import { clearTimersWithoutSession } from './timers/timerSession'
import App from './App'
import './styles/styles.css'

const root = ReactDOM.createRoot(document.getElementById('root')!)

function render() {
  root.render(
    <React.StrictMode>
      {/* React Router 7 would run navigations in startTransition, which keeps the old page up while a lazy route
          loads (no skeleton) and lets re-renders lag. Off to keep the v6 behaviour; test routers do the same. */}
      <BrowserRouter basename={import.meta.env.BASE_URL} useTransitions={false}>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </BrowserRouter>
    </React.StrictMode>,
  )
}

// Render runs only after bootstrap settles: it installs the mock responder (mock mode only) via a dynamic import,
// and rendering first would let the first mocked requests race ahead of it and reject with "socket not
// connected". Natively it loads the offline settings (both modes, #364) and, in REST builds, the session from
// Preferences, so the first render already sees them; in web REST it does nothing. If bootstrap fails, the error is logged and the app renders anyway; a render
// failure is logged the same way.
// No top-level await: in the production build the mock chunk imports modules it shares with this entry chunk,
// so awaiting here deadlocks (the entry never finishes evaluating) and the page stays blank (#233).
// Native: arms the splash fallback before anything can fail; ThemeProvider hides it on the first render.
startSplash()
registerServiceWorker()
captureInstallPrompt()
// Live updates (#563, release APK only): a bundle downloaded last time switches in before anything renders (the page
// reloads with it); ThemeProvider confirms the first render to the plugin, else it rolls back to the previous bundle.
// Then, in the background, the check for the next bundle.
void applyStagedBundle()
  .then(bootstrap)
  .catch((error: unknown) => console.error(error))
  .then(clearTimersWithoutSession)
  .then(render)
  .then(runLiveUpdate)
  .catch((error: unknown) => console.error(error))
