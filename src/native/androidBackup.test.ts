// The session tokens live in Capacitor Preferences (CapacitorStorage.xml) and must stay out of Android's cloud backup
// and device transfer (#342), and so must the WebView data: offline store and localStorage (#502), and the timers of the
// notifications (FoodlyTimers.xml, #656), which would ring on a restored device. Guards the
// hand-written rules against an edit or a regenerated Android project.
import { describe, expect, it } from 'vitest'
import manifestRaw from '../../android/app/src/main/AndroidManifest.xml?raw'
import backupRulesRaw from '../../android/app/src/main/res/xml/backup_rules.xml?raw'
import extractionRulesRaw from '../../android/app/src/main/res/xml/data_extraction_rules.xml?raw'

const stripComments = (xml: string) => xml.replace(/<!--[\s\S]*?-->/g, '')
const manifest = stripComments(manifestRaw)
const backupRules = stripComments(backupRulesRaw)
const extractionRules = stripComments(extractionRulesRaw)

const EXCLUDE_SESSION = /<exclude\s+domain="sharedpref"\s+path="CapacitorStorage\.xml"\s*\/>/
const EXCLUDE_TIMERS = /<exclude\s+domain="sharedpref"\s+path="FoodlyTimers\.xml"\s*\/>/
const EXCLUDE_WEBVIEW = /<exclude\s+domain="root"\s+path="app_webview\/"\s*\/>/

function section(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
  if (!match) throw new Error(`<${tag}> missing`)
  return match[1]
}

describe('Android backup rules', () => {
  it('keeps backup on and points to both rule files', () => {
    const application = /<application\b([^>]*)>/.exec(manifest)?.[1] ?? ''
    expect(application).toMatch(/android:allowBackup="true"/)
    expect(application).toMatch(/android:fullBackupContent="@xml\/backup_rules"/)
    expect(application).toMatch(/android:dataExtractionRules="@xml\/data_extraction_rules"/)
  })

  it('excludes only the session, the timers and the WebView data up to Android 11', () => {
    const content = section(backupRules, 'full-backup-content')
    expect(content).toMatch(EXCLUDE_SESSION)
    expect(content).toMatch(EXCLUDE_TIMERS)
    expect(content).toMatch(EXCLUDE_WEBVIEW)
    expect(content.match(/<exclude\b/g)).toHaveLength(3)
    expect(content).not.toMatch(/<include\b/)
  })

  it('excludes only the session, the timers and the WebView data from cloud backup and device transfer from Android 12', () => {
    const rules = section(extractionRules, 'data-extraction-rules')
    for (const tag of ['cloud-backup', 'device-transfer']) {
      const content = section(rules, tag)
      expect(content).toMatch(EXCLUDE_SESSION)
      expect(content).toMatch(EXCLUDE_TIMERS)
      expect(content).toMatch(EXCLUDE_WEBVIEW)
      expect(content.match(/<exclude\b/g)).toHaveLength(3)
      expect(content).not.toMatch(/<include\b/)
    }
  })
})
