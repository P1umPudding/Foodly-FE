// The page „Über / Lizenzen“ (#775): the tag icons' licences. Name, licence and link are shared with
// scripts/build-tag-icons.mjs (licenses.json beside the icons); the texts are the same files it reads, imported at build
// time so the page reads offline. Relative paths: `@tabler/icons` maps `./*` to its icons folder, and both packages are
// devDependencies.
import lucide from '../../node_modules/lucide-static/LICENSE?raw'
import tabler from '../../node_modules/@tabler/icons/LICENSE?raw'
import fluent from '../../assets/fluent-emoji/LICENSE?raw'
import unicode from '../../assets/unicode/LICENSE?raw'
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
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
  const indents = lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)?.[0].length ?? 0)
  // trim() took the first line's indentation already; the rest decides.
  const indent = Math.min(...indents.slice(1), Infinity)
  return indent === Infinity || indent === 0
    ? lines.join('\n')
    : lines.map((line, i) => (i === 0 ? line : line.slice(indent))).join('\n')
}

export const licenses: License[] = meta.map((entry) => ({ ...entry, text: flushLeft(TEXTS[entry.id] ?? '') }))
