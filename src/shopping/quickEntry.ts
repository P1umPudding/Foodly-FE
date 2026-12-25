// „Mehrere auf einmal“ (#838): typed or dictated text („500 Gramm Mehl, Butter und 3 Eier“) → items of a shopping list.
// Only for shopping: numbers in words and spelled-out units go beyond what the recipe editor's lines take
// (`ingredientLine.ts`), of which this uses the catalog match.
import type { Ingredient, ShoppingItemInput } from '../api/protocol'
import { SHOPPING_ITEM_NAME_MAX, SHOPPING_NOTE_MAX, fitsAmount, roundAmount } from '../api/shopping'
import { amountUpper } from '../api/views'
import { matchCatalog } from '../editor/ingredientLine'
import { UNITS } from '../editor/units'
import { catalogForms } from '../glossary/plural'
import { cut } from './takeover'

/** `key` stays the same while other parts of the text change. */
export type QuickItem = { key: string; input: ShoppingItemInput }

type CatalogEntry = Pick<Ingredient, 'id' | 'name' | 'plural' | 'aliases'>
/** `fixed`: part of a catalog name or in brackets, so neither a separator nor an amount. */
type Token = { text: string; lower: string; fixed: boolean; start: number; end: number }

const POUND = 'Pfund'
const SPELLED_UNITS: Record<string, string[]> = {
  g: ['gramm', 'gr'],
  kg: ['kilo', 'kilos', 'kilogramm'],
  ml: ['milliliter', 'millilitern'],
  l: ['liter', 'litern'],
  EL: ['esslöffel', 'esslöffeln'],
  TL: ['teelöffel', 'teelöffeln'],
  Prise: ['prisen'],
  Stück: ['stücke', 'stücken', 'stk', 'stck'],
  Dose: ['dosen'],
  Bund: ['bunde', 'bünde'],
  Packung: ['packung', 'packungen', 'pck', 'pkg', 'pckg'],
  Glas: ['glas', 'gläser', 'gläsern'],
  Flasche: ['flasche', 'flaschen'],
  Becher: ['becher', 'bechern'],
  Tüte: ['tüte', 'tüten'],
  Kasten: ['kasten', 'kästen'],
  [POUND]: ['pfund'],
}
const UNIT_BY_WORD = new Map([
  ...UNITS.map((unit): [string, string] => [unit.toLowerCase(), unit]),
  ...Object.entries(SPELLED_UNITS).flatMap(([unit, words]) => words.map((word): [string, string] => [word, unit])),
])

const ONE = /^ein(?:e|en|em|er|es|s)?$/
const COUNTS = ['ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf']
const HALF = /^halb(?:e|en|er|es)?$/
const ONE_AND_A_HALF = /^anderthalb(?:e|en)?$/

const countOf = (word: string | undefined) =>
  word === undefined ? null : ONE.test(word) ? 1 : COUNTS.indexOf(word) + 1 || null
const fractionOf = (word: string | undefined) =>
  word === undefined ? null : HALF.test(word) ? 0.5 : word === 'viertel' ? 0.25 : word === 'dreiviertel' ? 0.75 : null

const DIGITS = String.raw`[\p{Nd}\p{No}]+(?:[.,/][\p{Nd}\p{No}]+)*`
// „500“, „1,5“, „2-3“, „3x“, and „500g“ with the unit attached.
const NUMBER = new RegExp(`^(${DIGITS}(?:[-–]${DIGITS})?)(\\p{L}*|×)$`, 'u')
const FRACTION = /^(?:\p{No}|\d+\/\d+)$/u

// „ein paar Äpfel“ counts nothing.
const NO_COUNT_AFTER_ONE = ['paar', 'bisschen', 'wenig']
// An amount after these belongs to the name („Kaffee für eine Woche“, „Mehl Type 405“).
const NAME_GOES_ON = [
  'für',
  'mit',
  'ohne',
  'aus',
  'in',
  'im',
  'von',
  'pro',
  'je',
  'zu',
  'à',
  'type',
  'typ',
  'nr',
  'nr.',
  'größe',
]
const ABOUT = ['ca', 'ca.', 'circa', 'etwa', 'ungefähr', 'knapp']
// Dictation may put a full stop between items; short words are abbreviations („Dr. Oetker“).
const SENTENCE_END = /\p{L}{4,}\.$/u
const LONG_ABBREVIATIONS = ['getr.', 'gefr.', 'gesch.', 'versch.', 'verp.', 'entk.', 'evtl.', 'stck.', 'pckg.']
const TIMES = ['x', '×', 'mal']

const isDigit = (char: string | undefined) => char !== undefined && /\p{Nd}/u.test(char)
const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)

// Where names of the catalog stand whose words would be taken apart („Mehl (Type 405)“, „Essig, weiß“).
function catalogRanges(line: string, names: string[]): [number, number][] {
  const lower = line.toLowerCase()
  const ranges: [number, number][] = []
  for (const name of names)
    for (let at = lower.indexOf(name); at !== -1; at = lower.indexOf(name, at + name.length))
      if (!isWordChar(lower[at - 1]) && !isWordChar(lower[at + name.length])) ranges.push([at, at + name.length])
  return ranges
}

// Words and separating commas; a comma between digits is a decimal one.
function tokenize(line: string, names: string[]): Token[] {
  const ranges = catalogRanges(line, names)
  const tokens: Token[] = []
  let start = -1
  let depth = 0
  let fixed = false
  const push = (from: number, end: number, isFixed: boolean) => {
    const text = line.slice(from, end)
    tokens.push({ text, lower: text.toLowerCase(), fixed: isFixed, start: from, end })
  }
  const endWord = (at: number) => {
    if (start === -1) return
    const word = line.slice(start, at)
    const stop = !fixed && SENTENCE_END.test(word) && !LONG_ABBREVIATIONS.includes(word.toLowerCase())
    push(start, stop || (!fixed && /.:$/.test(word)) ? at - 1 : at, fixed)
    if (stop) tokens.push({ text: ',', lower: ',', fixed: false, start: at - 1, end: at })
    start = -1
  }
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '(') depth++
    const inside = depth > 0 || ranges.some(([from, to]) => i >= from && i < to)
    if (char === ')' && depth > 0) depth--
    if (/\s/.test(char)) endWord(i)
    else if (char === ',' && !inside && !(isDigit(line[i - 1]) && isDigit(line[i + 1]))) {
      endWord(i)
      push(i, i + 1, false)
    } else if (start === -1) {
      start = i
      fixed = inside
    } else fixed ||= inside
  }
  endWord(line.length)
  return tokens.flatMap((token, i) => {
    // „1 kg. Zwei Eier“ ends a sentence, „2 EL. Zucker“ does not.
    const stop = !token.fixed && UNIT_BY_WORD.has(token.lower.replace(/\.$/, '')) && /\.$/.test(token.text)
    if (!stop || !numberAt(tokens, i + 1)) return [token]
    const at = token.end - 1
    return [
      { ...token, text: token.text.slice(0, -1), lower: token.lower.slice(0, -1), end: at },
      { text: ',', lower: ',', fixed: false, start: at, end: token.end },
    ]
  })
}

/** `times`: written as „3x“. */
type Amount = { value: number; unit: string | null; next: number; times?: boolean }

function numberAt(tokens: Token[], at: number): Amount | null {
  const word = (i: number) => (tokens[i] && !tokens[i].fixed ? tokens[i].lower : undefined)
  const first = word(at)
  if (first === undefined) return null

  const digits = NUMBER.exec(first)
  if (digits) {
    const [, number, suffix] = digits
    const unit = UNIT_BY_WORD.get(suffix) ?? null
    if (suffix !== '' && unit === null && !TIMES.includes(suffix)) return null
    const second = word(at + 1)
    const mixed =
      suffix === '' && second !== undefined && FRACTION.test(second) ? amountUpper(`${number} ${second}`) : null
    const value = mixed ?? amountUpper(number)
    if (value === null) return null
    return addFraction({ value, unit, next: at + (mixed === null ? 1 : 2), times: TIMES.includes(suffix) })
  }

  if (ONE_AND_A_HALF.test(first)) return { value: 1.5, unit: null, next: at + 1 }
  const fraction = fractionOf(first)
  if (fraction !== null) return { value: fraction, unit: null, next: at + 1 }
  // „zweieinhalb“, „einundeinhalb“
  const joined = /^(.+?)(?:und)?einhalb$/.exec(first)
  const whole = joined && countOf(joined[1])
  if (whole) return { value: whole + 0.5, unit: null, next: at + 1 }

  const count = countOf(first)
  if (count === null) return null
  const second = word(at + 1)
  if (count === 1) {
    if (second !== undefined && NO_COUNT_AFTER_ONE.includes(second)) return null
    const part = fractionOf(second)
    if (part !== null) return { value: part, unit: null, next: at + 2 }
  }
  if (second === 'viertel') return { value: count / 4, unit: null, next: at + 2 }
  return addFraction({ value: count, unit: null, next: at + 1 })

  // „ein und ein halb“, „zwei einhalb“, „1 und dreiviertel“
  function addFraction(amount: Amount): Amount {
    if (amount.unit !== null) return amount
    const i = word(amount.next) === 'und' ? amount.next + 1 : amount.next
    if (word(i) === 'einhalb') return { ...amount, value: amount.value + 0.5, next: i + 1 }
    if (i === amount.next) return amount
    const article = ONE.test(word(i) ?? '') ? 1 : 0
    const part = fractionOf(word(i + article))
    return part === null ? amount : { ...amount, value: amount.value + part, next: i + article + 1 }
  }
}

/** `packs`: „2 x 1,5 l“, whose `value` is all of it. */
function amountAt(tokens: Token[], at: number): (Amount & { packs?: boolean }) | null {
  const number = numberAt(tokens, at)
  if (!number) return null
  let { value, next } = number
  if (tokens[next] && ['-', '–', 'bis'].includes(tokens[next].lower)) {
    const upper = numberAt(tokens, next + 1)
    if (upper) {
      value = Math.max(value, upper.value)
      next = upper.next
      number.unit ??= upper.unit
    }
  }
  value = roundAmount(value)
  // „3,5 % Fett“ is no amount to buy.
  if (!fitsAmount(value) || tokens[next]?.lower === '%') return null
  if (number.unit !== null) return { value, unit: number.unit, next }
  let times = number.times === true
  if (tokens[next] && TIMES.includes(tokens[next].lower)) {
    times = true
    next++
  }
  const each = times ? amountAt(tokens, next) : null
  if (each && fitsAmount(roundAmount(value * each.value)))
    return { ...each, value: roundAmount(value * each.value), packs: true }
  const unitToken = tokens[next]
  const unit = (unitToken && !unitToken.fixed && UNIT_BY_WORD.get(unitToken.lower.replace(/\.$/, ''))) || null
  // In grams, so it adds up with „500 g“ of the same item.
  if (unit === POUND) return { value: roundAmount(value * 500), unit: 'g', next: next + 1 }
  return { value, unit, next: unit === null ? next : next + 1 }
}

type Part = {
  amount: Pick<Amount, 'value' | 'unit'> | null
  /** What of the amount goes into the note: „ca.“, „2 x 1,5 l“. */
  about: string
  from: number
  to: number
  whole: number
}

// „Butter 250 g Mehl 1 kg“: a first name without an amount and a last amount without a name say that the amounts follow
// their names.
function amountsAfterNames(parts: Part[]): Part[] {
  const last = parts[parts.length - 1]
  if (parts.length < 3 || parts[0].amount !== null || last.to > last.from) return parts
  return parts.slice(0, -1).map((part, i) => ({ ...part, amount: parts[i + 1].amount, about: parts[i + 1].about }))
}

// The parts of one line as token ranges: `from`–`to` is the name, `whole` where the part starts with its amount.
function splitLine(tokens: Token[], textOf: (from: number, to: number) => string): Part[] {
  const all: Part[] = []
  // Those since the last comma or „und“.
  let parts: Part[] = []
  // As a cast: `close` changes it, which narrowing would not see.
  let part = null as Part | null
  const close = (at: number) => {
    if (part) parts.push({ ...part, to: at })
    part = null
  }
  for (let i = 0; i < tokens.length; ) {
    const { lower, fixed } = tokens[i]
    const before = tokens[i - 1]
    // „Obst- und Gemüsereiniger“ is one thing.
    if (!fixed && (lower === ',' || (lower === 'und' && !before?.text.endsWith('-')))) {
      close(i++)
      all.push(...amountsAfterNames(parts))
      parts = []
      continue
    }
    const open = part
    const about: number = ABOUT.includes(lower) && !fixed ? 1 : 0
    const named: boolean = open !== null && i > open.from
    const amount = named && NAME_GOES_ON.includes(before.lower) ? null : amountAt(tokens, i + about)
    if (amount) {
      const aside = amount.packs ? textOf(i, amount.next) : about ? tokens[i].text : ''
      const after = tokens[amount.next]
      const ends = after === undefined || (!after.fixed && (after.lower === ',' || after.lower === 'und'))
      if (open && named && ends && open.amount === null) {
        // „Mehl 500 g“: the amount follows its item.
        parts.push({ ...open, amount, about: aside, to: i })
        part = null
      } else {
        close(i)
        part = { amount, about: aside, from: amount.next, to: amount.next, whole: i }
      }
      i = amount.next
      continue
    }
    part ??= { amount: null, about: '', from: i, to: i, whole: i }
    i++
  }
  close(tokens.length)
  return [...all, ...amountsAfterNames(parts)]
}

/** What was just said, after the text before the recording (#837): on its own line, so nothing runs together. */
export const appendSpoken = (before: string, spoken: string) => [before.trimEnd(), spoken].filter(Boolean).join('\n')

export function parseQuickEntry(text: string, catalog: readonly CatalogEntry[]): QuickItem[] {
  const names = catalog
    .flatMap(catalogForms)
    .map((form) => form.trim().toLowerCase())
    .filter((form) => /[\s,\d]/.test(form))
  const seen = new Map<string, number>()

  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  // „2. Eier“ alone might mean two; with every line numbered it is a list.
  const numbered = lines.length > 1 && lines.every((line) => /^\s*\d+\.\s/.test(line))

  return lines.flatMap((raw) => {
    // Bullets of a copied list, and the full stop dictation ends with.
    const line = (numbered ? raw.replace(/^\s*\d+\./, '') : raw)
      .replace(/^\s*(?:(?:[-–*•·]|\d+\))\s+)+/, '')
      .replace(/[\s.!?]+$/, '')
    const tokens = tokenize(line, names)
    const textOf = (from: number, to: number) =>
      to > from
        ? line
            .slice(tokens[from].start, tokens[to - 1].end)
            .replace(/\s+/g, ' ')
            .trim()
        : ''
    return splitLine(tokens, textOf).map(({ amount, about, from, to, whole }): QuickItem => {
      const typed = textOf(from, to)
      // „500 Gramm“, still without a name: shown as typed, so nothing gets lost.
      const { ingredient, text: rest } = matchCatalog(typed || textOf(whole, to), catalog)
      const entry = catalog.find((c) => c.id === ingredient)
      const note = [about, entry ? rest : ''].filter(Boolean).join(', ')
      const name = cut(entry?.name ?? rest, SHOPPING_ITEM_NAME_MAX)
      const nth = (seen.get(name.toLowerCase()) ?? 0) + 1
      seen.set(name.toLowerCase(), nth)
      return {
        key: `${name.toLowerCase()}#${nth}`,
        input: {
          name,
          ...(entry && { ingredientId: entry.id }),
          ...(typed !== '' && amount && { amount: amount.value, ...(amount.unit !== null && { unit: amount.unit }) }),
          ...(typed !== '' && note && { note: cut(note, SHOPPING_NOTE_MAX) }),
        },
      }
    })
  })
}
