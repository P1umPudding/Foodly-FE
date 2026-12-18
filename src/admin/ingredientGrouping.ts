// The admin's free-text analysis (#529, spec docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md,
// „Gruppierung“): free-text ingredient lines → groups of similar spellings, each with a catalog suggestion.
// Pure and deterministic: the same texts in any order give the same groups.
import { leadingUnit, matchCatalog, stripLeadingAmount } from '../editor/ingredientLine'
import { catalogForms } from '../glossary/plural'
import type { AdminIngredientText, Ingredient, IngredientId } from '../api/protocol'

type CatalogEntry = Pick<Ingredient, 'id' | 'name' | 'plural' | 'aliases'>

export type IngredientGroupMember = {
  key: string
  text: string
  lines: number
  recipes: number
  // the text without amount and Zusatz, as written
  core: string
  // what was cut off (after a comma, in brackets, preparation words, the rest after a catalog prefix), or null
  suffix: string | null
  // the text starts with a number or a unit: suggested, but never linked automatically (spec, „Mengenresten“)
  hasAmount: boolean
}

export type IngredientSuggestion =
  | { kind: 'existing'; name: string; certain: boolean }
  | { kind: 'new'; name: string; plural: string | null }

export type IngredientGroup = {
  // the lead member's key, stable for one input
  key: string
  // which group this is across a regrouping (#709): `g:<lead key>` of the automatic group, else the placement's bucket.
  // Stays when the lead changes, so a row keeps its state.
  bucket: string
  lead: IngredientGroupMember
  members: IngredientGroupMember[]
  lines: number
  // a sum over the keys: a recipe with two spellings counts twice, hence „bis zu“
  recipesUpTo: number
  topUnit: string | null
  suggestion: IngredientSuggestion
}

// Preparation words cut off as Zusatz, with their inflections. Multi-word ones first, so „in Ringen“ goes as a whole.
export const PREPARATION_WORDS = [
  'in ringen',
  'in scheiben',
  'in streifen',
  'in würfeln',
  'in stücken',
  'nach belieben',
  'zum bestreuen',
  'zum garnieren',
  'gehackt',
  'gewürfelt',
  'gerieben',
  'geschält',
  'geschnitten',
  'gemahlen',
  'getrocknet',
  'entkernt',
  'halbiert',
  'geviertelt',
  'zerkleinert',
  'gepresst',
  'geröstet',
  'tiefgekühlt',
  'frisch',
  'fein',
  'grob',
  'optional',
]

const INFLECTED = /(?:e|er|es|en|em)?/.source
const PREPARATION = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${PREPARATION_WORDS.map((w) => w.replace(/ /g, '\\s+') + INFLECTED).join('|')})(?![\p{L}\p{N}])`,
  'giu',
)

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim()
// Brackets left without their partner („Zwiebel rot)“) go with the punctuation at the ends.
const tidy = (s: string) =>
  collapse(s.replace(/[()]/g, (b, i: number, all: string) => (pairedBracket(all, i) ? b : ' '))).replace(
    /^[\s,.;:-]+|[\s,.;:-]+$/g,
    '',
  )
const length = (s: string) => [...s].length

// Whether the bracket at `index` has its partner: a „(“ a later „)“, a „)“ an earlier „(“.
function pairedBracket(s: string, index: number): boolean {
  return s[index] === '(' ? s.indexOf(')', index) > index : s.lastIndexOf('(', index) >= 0
}
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// The distance and trigram thresholds of the spec: ≤ 2 edits from 5 characters on, ≤ 1 below, or trigrams ≥ 0.5.
export function similar(a: string, b: string): boolean {
  const max = Math.min(length(a), length(b)) >= 5 ? 2 : 1
  return damerauLevenshtein(a, b) <= max || trigramSimilarity(a, b) >= 0.5
}

// Optimal string alignment: insertions, deletions, substitutions and swaps of neighbours, by code point.
export function damerauLevenshtein(a: string, b: string): number {
  const s = [...a]
  const t = [...b]
  const d = Array.from({ length: s.length + 1 }, (_, i) => Array.from({ length: t.length + 1 }, (_, j) => i + j))
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[s.length][t.length]
}

// Like pg_trgm: each word padded with two spaces in front and one behind; shared trigrams over all trigrams.
export function trigramSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const out = new Set<string>()
    for (const word of s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)) {
      const chars = [' ', ' ', ...word, ' ']
      for (let i = 0; i + 3 <= chars.length; i++) out.add(chars.slice(i, i + 3).join(''))
    }
    return out
  }
  const x = grams(a)
  const y = grams(b)
  if (x.size === 0 || y.size === 0) return 0
  let shared = 0
  for (const g of x) if (y.has(g)) shared++
  return shared / (x.size + y.size - shared)
}

type Match = { id: IngredientId; certain: boolean }
type Parsed = { core: string; suffix: string | null; match: Match | null }

// Cut a text (amount already gone) into core and Zusatz, and find its catalog entry. Only an exact hit on name,
// plural or alias is certain; each cut is tried in turn, so a catalog name with brackets („Tomaten (gehackt)“) still
// matches whole. The prefix hit of the editor's matching only separates the Zusatz; a near spelling is a guess.
function parse(rest: string, catalog: readonly CatalogEntry[]): Parsed {
  const exact = (core: string) => {
    const hit = matchCatalog(core, catalog)
    return hit.ingredient !== null && hit.text === '' ? hit.ingredient : null
  }
  const cut: string[] = []
  let core = tidy(rest)
  const attempt = () => {
    const id = core === '' ? null : exact(core)
    return id === null ? null : { core, suffix: cut.length ? cut.join(', ') : null, match: { id, certain: true } }
  }

  const steps: (() => void)[] = [
    () => {
      const comma = core.indexOf(',')
      if (comma < 0) return
      cut.push(tidy(core.slice(comma + 1)))
      core = tidy(core.slice(0, comma))
    },
    () => {
      core = tidy(
        core.replace(/\(([^)]*)\)?/g, (_, inner: string) => {
          if (tidy(inner)) cut.push(tidy(inner))
          return ' '
        }),
      )
    },
    () => {
      const words: string[] = []
      const stripped = tidy(core.replace(PREPARATION, (word) => (words.push(collapse(word)), ' ')))
      // A text of nothing but preparation words keeps them as its core.
      if (stripped === '') return
      core = stripped
      cut.push(...words)
    },
  ]
  let found = attempt()
  for (const step of steps) {
    if (found) return found
    step()
    found = attempt()
  }
  if (found) return found

  const suffixOf = () => (cut.filter(Boolean).length ? cut.filter(Boolean).join(', ') : null)
  const prefix = matchCatalog(core, catalog)
  if (prefix.ingredient !== null) {
    const kept = tidy(core.slice(0, core.length - prefix.text.length))
    cut.unshift(prefix.text)
    return { core: kept, suffix: suffixOf(), match: { id: prefix.ingredient, certain: false } }
  }
  return { core, suffix: suffixOf(), match: nearest(core, catalog) }
}

// The closest catalog spelling within the thresholds: fewest edits, then most shared trigrams, then the entry's name.
function nearest(core: string, catalog: readonly CatalogEntry[]): Match | null {
  const lower = core.toLowerCase()
  if (lower === '') return null
  let best: { id: IngredientId; name: string; distance: number; trigrams: number } | null = null
  for (const entry of catalog) {
    for (const form of catalogForms(entry)) {
      const f = collapse(form).toLowerCase()
      if (!similar(lower, f)) continue
      const candidate = {
        id: entry.id,
        name: entry.name,
        distance: damerauLevenshtein(lower, f),
        trigrams: trigramSimilarity(lower, f),
      }
      if (
        !best ||
        candidate.distance < best.distance ||
        (candidate.distance === best.distance &&
          (candidate.trigrams > best.trigrams ||
            (candidate.trigrams === best.trigrams && byText(candidate.name, best.name) < 0)))
      )
        best = candidate
    }
  }
  return best && { id: best.id, certain: false }
}

// The admin's own regrouping for the running view (#709): spelling key → bucket (any string but the `g:` ones of the
// automatic groups, or one of those). Not stored; a reload groups anew.
export type Placement = ReadonlyMap<string, string>

export function groupIngredientTexts(
  texts: readonly AdminIngredientText[],
  catalog: readonly CatalogEntry[],
  placement: Placement = new Map(),
): IngredientGroup[] {
  const sorted = [...texts].sort((a, b) => byText(a.key, b.key))
  const parsed = sorted.map((t) => {
    const stripped = stripLeadingAmount(t.text)
    // A unit without a number („EL Zucker“, „Prise Salz“) counts as well: linking would lose it (#701, Clarifications).
    const unitOnly = stripped.amount === '' ? leadingUnit(stripped.rest) : null
    const p = parse(unitOnly ? unitOnly.rest : stripped.rest, catalog)
    const member: IngredientGroupMember = {
      key: t.key,
      text: t.text,
      lines: t.lines,
      recipes: t.recipes,
      core: p.core,
      suffix: p.suffix,
      hasAmount: stripped.amount !== '' || unitOnly !== null,
    }
    return { member, match: p.match, coreKey: p.core.toLowerCase(), units: t.units }
  })

  // Union-find over the sorted members: the same core, or the same catalog entry. An empty core (only a Zusatz or
  // an amount) stays on its own.
  const parent = parsed.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const union = (i: number, j: number) => {
    const [a, b] = [find(i), find(j)].sort((x, y) => x - y)
    parent[b] = a
  }
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const a = parsed[i]
      const b = parsed[j]
      if (a.coreKey !== '' && a.coreKey === b.coreKey) union(i, j)
      else if (a.match && b.match && a.match.id === b.match.id) union(i, j)
    }
  }
  // Cores without a catalog entry join the first similar anchor, the most used core first, instead of every similar
  // pair: pairwise merging chains unrelated words („Lachs“ ~ „Lauch“ ~ „Rauch“ ~ „Bauch“) into one group.
  const unmatched = new Map<string, { lines: number; first: number }>()
  parsed.forEach((p, i) => {
    if (p.match || p.coreKey === '') return
    const seen = unmatched.get(p.coreKey)
    unmatched.set(p.coreKey, { lines: (seen?.lines ?? 0) + p.member.lines, first: seen?.first ?? i })
  })
  const anchors: { core: string; first: number }[] = []
  for (const [core, { first }] of [...unmatched].sort(([a, x], [b, y]) => y.lines - x.lines || byText(a, b))) {
    const anchor = anchors.find((candidate) => similar(candidate.core, core))
    if (anchor) union(anchor.first, first)
    else anchors.push({ core, first })
  }

  const byRoot = new Map<number, typeof parsed>()
  parsed.forEach((p, i) => {
    const root = find(i)
    byRoot.set(root, [...(byRoot.get(root) ?? []), p])
  })
  // The automatic group's bucket is its lead's key; a placed spelling goes to its own bucket instead. A bucket nobody
  // is left in (the group's last spelling moved away) simply has no group.
  const byBucket = new Map<string, typeof parsed>()
  for (const part of byRoot.values()) {
    const auto = `g:${byLines(part.map((p) => p.member))[0].key}`
    for (const p of part) {
      const bucket = placement.get(p.member.key) ?? auto
      byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), p])
    }
  }

  const nameOf = new Map(catalog.map((entry) => [entry.id, entry.name]))
  const groups = [...byBucket].map(([bucket, part]): IngredientGroup => {
    const members = byLines(part.map((p) => p.member))
    const lead = members[0]
    return {
      key: lead.key,
      bucket,
      lead,
      members,
      lines: members.reduce((sum, m) => sum + m.lines, 0),
      recipesUpTo: members.reduce((sum, m) => sum + m.recipes, 0),
      topUnit: topUnit(part.flatMap((p) => p.units)),
      suggestion: suggestion(part, lead, nameOf),
    }
  })
  return groups.sort((a, b) => b.recipesUpTo - a.recipesUpTo || b.lines - a.lines || byText(a.key, b.key))
}

const byLines = (members: IngredientGroupMember[]) =>
  [...members].sort((a, b) => b.lines - a.lines || byText(a.text, b.text) || byText(a.key, b.key))

// The unit with the most lines over all members; ties by unit, „no unit“ last (as the backend orders them).
function topUnit(units: AdminIngredientText['units']): string | null {
  const totals = new Map<string | null, number>()
  for (const { unit, lines } of units) totals.set(unit, (totals.get(unit) ?? 0) + lines)
  const ranked = [...totals].sort(([u, a], [v, b]) => b - a || (u === null ? 1 : v === null ? -1 : byText(u, v)))
  return ranked.length ? ranked[0][0] : null
}

// The catalog entry most lines point at; certain when one member names it exactly. Without one, a new entry named
// after the lead's core; a member whose core is the lead's plus a plural ending gives the plural.
function suggestion(
  part: { member: IngredientGroupMember; match: Match | null; coreKey: string }[],
  lead: IngredientGroupMember,
  nameOf: Map<IngredientId, string>,
): IngredientSuggestion {
  const votes = new Map<IngredientId, number>()
  for (const p of part) if (p.match) votes.set(p.match.id, (votes.get(p.match.id) ?? 0) + p.member.lines)
  const [best] = [...votes].sort(([a, x], [b, y]) => y - x || byText(nameOf.get(a) ?? '', nameOf.get(b) ?? ''))
  if (best) {
    const id = best[0]
    return {
      kind: 'existing',
      name: nameOf.get(id) ?? '',
      certain: part.some((p) => p.match?.id === id && p.match.certain),
    }
  }
  const cores = [...new Set(part.map((p) => p.member.core).filter((c) => c !== ''))].sort(
    (a, b) => length(a) - length(b) || byText(a, b),
  )
  const leadCore = lead.core || cores[0] || lead.text
  const singular =
    cores.find((c) => cores.some((o) => isPluralOf(o, c))) ?? cores.find((c) => isPluralOf(leadCore, c)) ?? leadCore
  const plural = cores.find((o) => isPluralOf(o, singular)) ?? null
  return { kind: 'new', name: capitalise(singular), plural: plural && capitalise(plural) }
}

const isPluralOf = (plural: string, singular: string) => {
  const p = plural.toLowerCase()
  const s = singular.toLowerCase()
  return p !== s && ['n', 'en', 'e', 's', 'er'].some((ending) => p === s + ending)
}

const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase('de-DE') + s.slice(1)
