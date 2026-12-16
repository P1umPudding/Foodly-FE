// Reads design-token values from theme.css for the contrast tests (focusRing.test, themeContrast.test).
import themeCss from '../styles/theme.css?raw'
import { oklchToHex } from '../lib/categoryColor'

export function block(selector: ':root' | '.dark'): string {
  const match = themeCss.match(new RegExp(`^${selector.replace('.', '\\.')} \\{([^}]*)\\}`, 'm'))
  if (!match) throw new Error(`no ${selector} block in theme.css`)
  return match[1]
}

// Only greyscale `oklch(L 0 0[ / a])` and `#fff` exist today; anything else must fail loudly, not be skipped.
export function token(css: string, name: string): { hex: string; alpha: number } {
  // CSS applies the last declaration, so a duplicate must not let the test check a stale one.
  const values = [...css.matchAll(new RegExp(`--${name}:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim())
  if (values.length !== 1) throw new Error(`--${name}: expected one declaration, found ${values.length}`)
  const value = values[0]
  // `--background` points at `--background-light`/`-dark` (both in :root, for the theme reveal, #511).
  const alias = value.match(/^var\(--([\w-]+)\)$/)
  if (alias) return token(block(':root'), alias[1])
  if (value === '#fff') return { hex: '#ffffff', alpha: 1 }
  const oklch = value.match(/^oklch\(([\d.]+) 0 0(?: \/ ([\d.]+))?\)$/)
  if (!oklch) throw new Error(`--${name}: unsupported value ${value}`)
  return { hex: oklchToHex(Number(oklch[1]), 0, 0), alpha: oklch[2] ? Number(oklch[2]) : 1 }
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

// Browsers composite in gamma-encoded sRGB and paint 8-bit channels, so mix and round the same way.
export function over(top: string, alpha: number, bottom: string): string {
  const [t, b] = [channels(top), channels(bottom)]
  return (
    '#' +
    t
      .map((v, i) =>
        Math.round(alpha * v + (1 - alpha) * b[i])
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
