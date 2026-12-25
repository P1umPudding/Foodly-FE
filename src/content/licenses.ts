// The page „Über / Lizenzen“ (#775): Foodly's own licence (#895), the tag icons' and the QR code library's (#875). Name, licence and link of
// the icons are shared with scripts/build-tag-icons.mjs (licenses.json beside the icons); the texts are the same files it
// reads, imported at build time so the page reads offline. Relative paths: `@tabler/icons` maps `./*` to its icons
// folder, and both packages are devDependencies.
import lucide from '../../node_modules/lucide-static/LICENSE?raw'
import tabler from '../../node_modules/@tabler/icons/LICENSE?raw'
import fluent from '../../assets/fluent-emoji/LICENSE?raw'
import unicode from '../../assets/unicode/LICENSE?raw'
import uqr from '../../node_modules/uqr/LICENSE?raw'
import foodly from '../../LICENSE?raw'
import meta from './licenses.json'

export interface License {
  id: string
  name: string
  license: string
  url: string
  text: string
}

const TEXTS: Record<string, string> = { lucide, tabler, fluent, unicode }

// Without the indentation all lines share (Fluent's file is indented by four spaces) and the blank lines around it.
export function flushLeft(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)![0].length))
  if (!Number.isFinite(indent)) return ''
  return lines
    .map((line) => line.slice(indent).trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
}

export const licenses: License[] = meta.map((entry) => ({ ...entry, text: flushLeft(TEXTS[entry.id] ?? '') }))
// An entry without a text import above shows an empty text: Licenses.test checks every one has some.

// These two are not in licenses.json: the build script writes that one beside the tag icons.
export const foodlyLicense: License = {
  id: 'foodly',
  name: 'Foodly',
  license: 'PolyForm Noncommercial 1.0.0',
  url: 'https://polyformproject.org/licenses/noncommercial/1.0.0',
  text: flushLeft(foodly),
}

export const qrCodeLicense: License = {
  id: 'uqr',
  name: 'uqr',
  license: 'MIT',
  url: 'https://github.com/unjs/uqr',
  text: flushLeft(uqr),
}
