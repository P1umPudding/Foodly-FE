// The speech plugins' JS side (#837), loaded only on demand by speech.ts, so that @capacitor/core stays out of the web
// entry chunk (docs/native.md, Entry-Check).
import { registerPlugin } from '@capacitor/core'

export { SpeechRecognition } from '@capgo/capacitor-speech-recognition'

// The app's own helper (android/…/OnDeviceSpeechPlugin.java): is the language's model on this device already?
interface OnDeviceSpeechPlugin {
  installed(options: { language: string }): Promise<{ installed: boolean }>
}
export const OnDeviceSpeech = registerPlugin<OnDeviceSpeechPlugin>('OnDeviceSpeech')
