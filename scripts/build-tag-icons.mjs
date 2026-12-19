// Tag icons (#767, spec docs/superpowers/specs/2026-12-18-tag-symbole-design.md, „Icon-Assets (FE)“): builds
// public/tag-icons/ from Lucide and Tabler outline (npm, as sprites, #793) and the vendored Fluent Emoji Flat (one file
// per emoji), plus content-hashed indexes for the picker. Runs as a Vite plugin at buildStart (dev, build, --mode native), never under Vitest; a stamp of the
// inputs' hash (outside the output) skips the work when nothing changed and the output is complete. Budgets abort the build (see BUDGETS).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { optimize } from 'svgo'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export const BUDGETS = {
  distFiles: 15_000,
  iconBytes: 12 * 1024 * 1024,
  searchGzipBytes: 400 * 1024,
  categoryGzipBytes: 200 * 1024,
  // What tag-icons/ adds to the live-update ZIP (scripts/build-apk.sh, `zip -r -X`): at most +4 MB (spec, #793).
  zipBytes: 4_000_000,
}

// Where the real build reads from; tests pass a fixture set of the same shape.
export function defaultSources(root = ROOT) {
  const modules = join(root, 'node_modules')
  return {
    lucideIcons: join(modules, 'lucide-static/icons'),
    lucideTags: join(modules, 'lucide-static/tags.json'),
    lucideLicense: join(modules, 'lucide-static/LICENSE'),
    lucideCategories: join(root, 'assets/lucide/categories.json'),
    tablerIcons: join(modules, '@tabler/icons/icons/outline'),
    tablerMeta: join(modules, '@tabler/icons/icons.json'),
    tablerLicense: join(modules, '@tabler/icons/LICENSE'),
    fluentIcons: join(root, 'assets/fluent-emoji/svg'),
    fluentMeta: join(root, 'assets/fluent-emoji/metadata.json'),
    fluentLicense: join(root, 'assets/fluent-emoji/LICENSE'),
    emojiTest: join(root, 'assets/unicode/emoji-test.txt'),
    cldrDe: join(root, 'assets/unicode/cldr-de.json'),
    unicodeLicense: join(root, 'assets/unicode/LICENSE'),
    categories: join(root, 'scripts/tag-icon-categories.json'),
    licenses: join(root, 'src/content/licenses.json'),
    versions: ['lucide-static', '@tabler/icons', 'svgo'].map((p) => join(modules, p, 'package.json')),
  }
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const shortHash = (content) => createHash('sha256').update(content).digest('hex').slice(0, 10)

// `fluent:<slug>`: the codepoints in lower-case hex, joined by `-`, without the variation selector FE0F. Takes
// codepoints („2764 fe0f“, „1f468-200d-1f373“) or the emoji itself.
export function fluentSlug(input) {
  const hex = /^[0-9a-f]+([ -][0-9a-f]+)*$/i.test(input.trim())
    ? input.trim().toLowerCase().split(/[ -]+/)
    : [...input].map((c) => c.codePointAt(0).toString(16))
  return hex.filter((cp) => cp !== 'fe0f').join('-')
}

// Unicode group and subgroup per slug, from emoji-test.txt (fully-qualified lines).
export function parseEmojiTest(text) {
  const out = new Map()
  let group = null
  let subgroup = null
  for (const line of text.split('\n')) {
    if (line.startsWith('# group: ')) group = line.slice(9).trim()
    else if (line.startsWith('# subgroup: ')) subgroup = line.slice(12).trim()
    else if (/^[0-9A-F]/.test(line) && line.includes('; fully-qualified')) {
      const slug = fluentSlug(line.split(';')[0])
      if (!out.has(slug)) out.set(slug, { group, subgroup })
    }
  }
  return out
}

const LINE_ROOT = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '2',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
}

// Line icons are drawn with <svg><use href="<sprite>#i-<name>"/></svg>: the root needs a stroke in currentColor so the
// icon takes the text colour in light and dark. Lucide and Tabler both draw on 24 with stroke 2; this pins it.
export function normalizeLineSvg(svg) {
  const { data } = optimize(svg, {
    multipass: true,
    plugins: [
      'preset-default',
      'removeDimensions',
      {
        name: 'foodlyLineRoot',
        fn: () => ({
          element: {
            enter: (node, parent) => {
              if (node.name === 'svg' && parent.type === 'root') {
                node.attributes = { ...LINE_ROOT }
                return
              }
              // Tabler's invisible bounding box (stroke none, the full 24×24 square).
              if (
                node.name === 'path' &&
                node.attributes.stroke === 'none' &&
                /^M0 0h24v24H0z$/i.test(node.attributes.d ?? '')
              )
                parent.children = parent.children.filter((c) => c !== node)
            },
          },
        }),
      },
    ],
  })
  return data
}

// Sprites (#793): one file per set and first character of the name (`lucide/a.svg`), each icon a <symbol id="i-<name>">
// with the root's attributes (a <use> clones only the symbol, never the sprite's root). ~9 000 single files cost the
// live-update ZIP ~1,2 MB in headers alone, and small files compress badly. The chunk follows from the name alone, so
// `iconUrl` in src/api/assets.ts finds a symbol without an index: keep both in step.
export const lineSpriteChunk = (name) => name[0]
// Prefixed: Tabler has names that start with a digit (`24-hours`), which is no valid XML id.
export const lineSymbolId = (name) => `i-${name}`

// A line name as `TAG_ICON_REF` (src/api/tags.ts) takes it; anything else could never be referenced.
const LINE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

export function lineSymbol(svg, name) {
  if (!LINE_NAME.test(name)) throw new Error(`line icon ${name}: no valid ref name`)
  const open = '<svg xmlns="http://www.w3.org/2000/svg" '
  if (!svg.startsWith(open) || !svg.endsWith('</svg>')) throw new Error(`line icon ${name}: unexpected root`)
  return `<symbol id="${lineSymbolId(name)}" ${svg.slice(open.length, -'</svg>'.length)}</symbol>`
}

export function lineSprite(symbols) {
  return `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join('')}</svg>`
}

// What a folder adds to a ZIP as scripts/build-apk.sh makes it (`zip -r -X`, deflate): per file and folder a local
// header (30 B) and a central one (46 B), each with the path, plus the data deflated, or stored when that is smaller.
export function zipBytes(dir, prefix = 'tag-icons/') {
  let bytes = 0
  const entry = (path) => 76 + 2 * Buffer.byteLength(prefix + path)
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const path = relative(dir, join(e.parentPath ?? e.path, e.name))
      .split('\\')
      .join('/')
    if (e.isDirectory()) bytes += entry(`${path}/`)
    else {
      const data = readFileSync(join(dir, path))
      bytes += entry(path) + Math.min(deflateRawSync(data).length, data.length)
    }
  }
  return bytes
}

export function optimizeFluentSvg(svg) {
  return optimize(svg, {
    multipass: true,
    plugins: ['preset-default', 'removeDimensions'],
  }).data
}

// The picker category of one icon. Kitchen and cooking icons (the „kochen“ lists, Unicode subgroup „dishware“) go to
// „Kochen“; everything unmapped to the fallback („Symbole“).
export function categoryOf(icon, mapping) {
  if (icon.set === 'fluent') {
    if (icon.subgroup && mapping.unicodeSubgroups[icon.subgroup]) return mapping.unicodeSubgroups[icon.subgroup]
    return mapping.unicodeGroups[icon.group] ?? mapping.fallback
  }
  if (mapping.kochen[icon.set]?.includes(icon.name)) return 'kochen'
  const table = mapping[icon.set] ?? {}
  for (const category of icon.categories ?? []) if (table[category]) return table[category]
  return mapping.fallback
}

// Lucide lists `$extends:<base>` for icons that inherit the base icon's categories.
function lucideCategories(name, all, seen = new Set()) {
  if (seen.has(name)) return []
  seen.add(name)
  return (all[name] ?? []).flatMap((c) =>
    c.startsWith('$extends:') ? lucideCategories(c.slice('$extends:'.length), all, seen) : [c],
  )
}

export function checkBudgets({ iconBytes, searchGzip, categoryGzip, zip = 0 }, budgets = BUDGETS) {
  const over = []
  if (iconBytes > budgets.iconBytes) over.push(`tag-icons/ ${iconBytes} B > ${budgets.iconBytes} B`)
  if (zip > budgets.zipBytes) over.push(`tag-icons/ adds ${zip} B to the live-update ZIP > ${budgets.zipBytes} B`)
  if (searchGzip > budgets.searchGzipBytes)
    over.push(`search index ${searchGzip} B gzip > ${budgets.searchGzipBytes} B`)
  for (const [id, size] of Object.entries(categoryGzip))
    if (size > budgets.categoryGzipBytes) over.push(`category ${id} ${size} B gzip > ${budgets.categoryGzipBytes} B`)
  if (over.length > 0) throw new Error(`tag icons over budget: ${over.join('; ')}`)
}

export function checkDistFiles(count, budgets = BUDGETS) {
  if (count > budgets.distFiles) throw new Error(`dist has ${count} files > ${budgets.distFiles} (Pages limit 20 000)`)
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  )
}

export function countFiles(dir) {
  return existsSync(dir) ? walk(dir).length : 0
}

// Hash of everything the output depends on: this script, the mapping, the package versions and every vendored file.
export function inputHash(sources) {
  const hash = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url)))
  for (const [key, value] of Object.entries(sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    for (const path of Array.isArray(value) ? value : [value]) {
      hash.update(key)
      if (!existsSync(path)) continue
      if (statSync(path).isDirectory()) {
        // npm packages are immutable per version (in `versions`); vendored folders are hashed by content.
        if (path.includes('node_modules')) continue
        for (const file of walk(path).sort()) hash.update(relative(path, file)).update(readFileSync(file))
      } else hash.update(readFileSync(path))
    }
  }
  return hash.digest('hex').slice(0, 16)
}

// The manifest and every file it points at exist (a folder deleted by hand or an aborted run means: rebuild).
function outputComplete(outDir) {
  const manifestFile = join(outDir, 'manifest.json')
  if (!existsSync(manifestFile)) return false
  try {
    const manifest = readJson(manifestFile)
    const files = [manifest.search, manifest.licenses, ...manifest.categories.map((c) => c.index), ...manifest.sprites]
    // One SVG per emoji, the sprites, the indexes and the manifest.
    return (
      files.every((file) => typeof file === 'string' && existsSync(join(outDir, file))) &&
      countFiles(outDir) === manifest.emoji + files.length + 1
    )
  } catch {
    return false
  }
}

const label = (name) => name.replace(/-/g, ' ')
const keywords = (...lists) =>
  [
    ...new Set(
      lists
        .flat()
        .filter((k) => k !== null && k !== undefined && k !== '')
        .map((k) => String(k).toLowerCase()),
    ),
  ].join(' ')

// Builds `outDir`; returns { skipped, files, bytes, … }. `force` ignores the stamp.
export function buildTagIcons({
  sources = defaultSources(),
  outDir = join(ROOT, 'public/tag-icons'),
  budgets = BUDGETS,
  // Outside `outDir`, so it isn't shipped (Pages, APK, live-update ZIP).
  stampFile = join(ROOT, 'node_modules/.cache/foodly-tag-icons.stamp'),
  force = false,
} = {}) {
  const hash = inputHash(sources)
  if (!force && existsSync(stampFile) && readFileSync(stampFile, 'utf8') === hash && outputComplete(outDir))
    return { skipped: true, hash }

  const mapping = readJson(sources.categories)
  const emoji = parseEmojiTest(readFileSync(sources.emojiTest, 'utf8'))
  const cldrDe = readJson(sources.cldrDe)
  const icons = []

  const lucideTags = readJson(sources.lucideTags)
  const lucideCats = readJson(sources.lucideCategories)
  // tags.json names the icons without the alias files.
  for (const name of Object.keys(lucideTags).sort()) {
    const file = join(sources.lucideIcons, `${name}.svg`)
    if (!existsSync(file)) continue
    icons.push({
      set: 'lucide',
      name,
      svg: normalizeLineSvg(readFileSync(file, 'utf8')),
      label: label(name),
      tags: lucideTags[name],
      categories: lucideCategories(name, lucideCats),
    })
  }

  const tablerMeta = readJson(sources.tablerMeta)
  for (const [name, meta] of Object.entries(tablerMeta).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    // Brand icons are trademarks, not food symbols.
    if (meta.category === 'Brand' || !meta.styles?.outline) continue
    const file = join(sources.tablerIcons, `${name}.svg`)
    if (!existsSync(file)) continue
    icons.push({
      set: 'tabler',
      name,
      svg: normalizeLineSvg(readFileSync(file, 'utf8')),
      label: label(name),
      tags: meta.tags ?? [],
      categories: meta.category ? [meta.category] : [],
    })
  }

  const fluentMeta = readJson(sources.fluentMeta)
  for (const [slug, meta] of Object.entries(fluentMeta).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const file = join(sources.fluentIcons, `${slug}.svg`)
    if (!existsSync(file)) continue
    const unicode = emoji.get(slug)
    const de = cldrDe[meta.glyph] ?? cldrDe[meta.glyph?.replace(/\uFE0F/g, '')]
    icons.push({
      set: 'fluent',
      name: slug,
      svg: optimizeFluentSvg(readFileSync(file, 'utf8')),
      label: meta.cldr ?? slug,
      labelDe: de?.tts ?? undefined,
      tags: [...(meta.keywords ?? []), ...(de?.k ?? [])],
      group: unicode?.group ?? meta.group,
      subgroup: unicode?.subgroup,
    })
  }

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(join(outDir, 'index'), { recursive: true })
  let iconBytes = 0
  let emojiCount = 0
  const sprites = new Map() // `lucide/a.svg` → symbols
  const byCategory = new Map(mapping.order.map((c) => [c.id, []]))
  const search = []
  for (const icon of icons) {
    if (icon.set === 'fluent') {
      mkdirSync(join(outDir, icon.set), { recursive: true })
      writeFileSync(join(outDir, icon.set, `${icon.name}.svg`), icon.svg)
      iconBytes += Buffer.byteLength(icon.svg)
      emojiCount++
    } else {
      const sprite = `${icon.set}/${lineSpriteChunk(icon.name)}.svg`
      if (!sprites.has(sprite)) sprites.set(sprite, [])
      sprites.get(sprite).push(lineSymbol(icon.svg, icon.name))
    }
    const ref = `${icon.set}:${icon.name}`
    const category = categoryOf(icon, mapping)
    if (!byCategory.has(category)) throw new Error(`unknown category ${category} for ${ref}`)
    byCategory.get(category).push({
      ref,
      label: icon.label,
      ...(icon.labelDe ? { labelDe: icon.labelDe } : {}),
      ...(icon.subgroup ? { sub: icon.subgroup } : {}),
    })
    // `l`: the name the picker shows for a hit (#770); `k`: everything a search matches, English and German.
    search.push({ ref, l: icon.labelDe ?? icon.label, k: keywords(icon.label, icon.labelDe, icon.tags) })
  }

  for (const [file, symbols] of sprites) {
    const sprite = lineSprite(symbols)
    mkdirSync(dirname(join(outDir, file)), { recursive: true })
    writeFileSync(join(outDir, file), sprite)
    iconBytes += Buffer.byteLength(sprite)
  }

  const categoryGzip = {}
  const categories = []
  for (const { id, label: categoryLabel } of mapping.order) {
    const entries = byCategory.get(id)
    // An empty category has no index and is no picker section.
    if (entries.length === 0) continue
    const json = JSON.stringify(entries)
    const file = `index/${id}.${shortHash(json)}.json`
    writeFileSync(join(outDir, file), json)
    categoryGzip[id] = gzipSync(json).length
    categories.push({ id, label: categoryLabel, count: entries.length, index: file })
  }
  const searchJson = JSON.stringify(search)
  const searchFile = `search.${shortHash(searchJson)}.json`
  writeFileSync(join(outDir, searchFile), searchJson)
  const searchGzip = gzipSync(searchJson).length

  // Name, licence and link are shared with the page „Über / Lizenzen“ (src/content/licenses.json, #775).
  const licenses = readJson(sources.licenses).map(({ id, ...meta }) => ({
    ...meta,
    text: readFileSync(sources[`${id}License`], 'utf8'),
  }))
  writeFileSync(join(outDir, 'licenses.json'), JSON.stringify(licenses))

  const manifest = {
    set: hash,
    categories,
    search: searchFile,
    licenses: 'licenses.json',
    sprites: [...sprites.keys()].sort(),
    emoji: emojiCount,
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest))
  const zip = zipBytes(outDir)
  checkBudgets({ iconBytes, searchGzip, categoryGzip, zip }, budgets)
  mkdirSync(dirname(stampFile), { recursive: true })
  writeFileSync(stampFile, hash)
  return {
    skipped: false,
    hash,
    icons: icons.length,
    files: countFiles(outDir),
    iconBytes,
    zip,
    searchGzip,
    categoryGzip,
  }
}

// Vite plugin: icons before the build or dev server start, the file budget on the finished `dist`.
export function tagIconsPlugin() {
  let outDir = 'dist'
  let command = 'serve'
  return {
    name: 'foodly-tag-icons',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      command = config.command
    },
    buildStart() {
      // Tests use the fixture set (scripts/build-tag-icons.test.ts), never the real build.
      if (process.env.VITEST) return
      const result = buildTagIcons()
      if (!result.skipped)
        this.info?.(
          `tag icons: ${result.icons} icons, ${result.files} files, ${(result.iconBytes / 1048576).toFixed(1)} MB, ZIP +${(result.zip / 1048576).toFixed(1)} MB, search ${(result.searchGzip / 1024).toFixed(0)} KB gzip`,
        )
    },
    closeBundle() {
      if (process.env.VITEST || command !== 'build') return
      checkDistFiles(countFiles(outDir))
    },
  }
}

// `node scripts/build-tag-icons.mjs [--force]`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = buildTagIcons({ force: process.argv.includes('--force') })
  console.log(JSON.stringify(result, null, 2))
}
