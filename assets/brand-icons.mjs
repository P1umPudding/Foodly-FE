// Renders every raster icon from public/favicon.svg (the BrandMark: ChefHat on a dark square, #525, #839):
// the PWA and Apple touch icons in public/icons/ and the native sources in assets/ (icon, adaptive-icon layers, splash).
// Run `node assets/brand-icons.mjs`, then `npm run cap:assets` for android/ and ios/ (docs/native.md).
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const favicon = await readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8')
// The glyph's paths in lucide's 24-unit box; the colours come from the favicon's light and dark rules.
const paths = [...favicon.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1])
const color = (re) => favicon.match(re)?.slice(1)
const [lightMark, darkMark] = color(/\.mark \{ fill: (#\w+) \}[\s\S]*\.mark \{ fill: (#\w+) \}/) ?? []
const [lightGlyph, darkGlyph] = color(/\.glyph \{ stroke: (#\w+) \}[\s\S]*\.glyph \{ stroke: (#\w+) \}/) ?? []
const [, box, , rx] = favicon.match(/<rect class="mark" width="(\d+)" height="(\d+)" rx="([\d.]+)"/) ?? []
const [, glyphScale] = favicon.match(/translate\([\d.]+ [\d.]+\) scale\(([\d.]+)\)/) ?? []
if (paths.length === 0 || !darkMark || !darkGlyph || !rx || !glyphScale) throw new Error('unexpected favicon.svg')

const light = { mark: lightMark, glyph: lightGlyph, page: '#fafafa' }
const dark = { mark: darkMark, glyph: darkGlyph, page: '#0f0f0f' }
// Share of the canvas the 24-unit glyph box takes in the favicon (the BrandMark proportion, 16 of 26 px).
const brandGlyph = (24 * Number(glyphScale)) / Number(box)
const brandRadius = Number(rx) / Number(box)

// size: canvas px. mark: size of the square (0 = no square, glyph on transparent). rounded: corner radius as in the
// favicon (false = full-bleed square, the platform masks it). glyph: glyph box as a share of the canvas.
function svg({ size, theme, mark = size, rounded = false, glyph = brandGlyph, page }) {
  const g = glyph * size
  const offset = (size - g) / 2
  const markOffset = (size - mark) / 2
  const square = mark
    ? `<rect x="${markOffset}" y="${markOffset}" width="${mark}" height="${mark}" rx="${rounded ? brandRadius * mark : 0}" fill="${theme.mark}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${page ? `<rect width="${size}" height="${size}" fill="${page}"/>` : ''}
  ${square}
  <g transform="translate(${offset} ${offset}) scale(${g / 24})" fill="none" stroke="${theme.glyph}" stroke-width="2"
     stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>
</svg>`
}

async function render(file, options, { opaque = false } = {}) {
  let image = sharp(Buffer.from(svg(options)))
  if (opaque) image = image.flatten({ background: options.theme.mark }).removeAlpha()
  await image.png().toFile(fileURLToPath(new URL(file, import.meta.url)))
}

const splashMark = 546 // about 20 % of the 2732 px splash, as before

await render('../public/icons/icon-192.png', { size: 192, theme: light, rounded: true })
await render('../public/icons/icon-512.png', { size: 512, theme: light, rounded: true })
// Maskable: the platform crops to a shape inside the central 80 % circle, so the glyph stays a little smaller.
await render('../public/icons/icon-512-maskable.png', { size: 512, theme: light, glyph: 0.5 }, { opaque: true })
await render('../public/icons/apple-touch-icon.png', { size: 180, theme: light }, { opaque: true })
await render('icon-only.png', { size: 1024, theme: light }, { opaque: true })
// Adaptive icon: adaptive-icon.mjs draws the foreground into the visible 72 of 108 dp, so it keeps the favicon share.
await render('icon-foreground.png', { size: 1024, theme: light, mark: 0 })
await render('icon-background.png', { size: 1024, theme: light, mark: 1024, glyph: 0 }, { opaque: true })
await render('splash.png', {
  size: 2732,
  theme: light,
  mark: splashMark,
  rounded: true,
  glyph: brandGlyph * (splashMark / 2732),
  page: light.page,
})
await render('splash-dark.png', {
  size: 2732,
  theme: dark,
  mark: splashMark,
  rounded: true,
  glyph: brandGlyph * (splashMark / 2732),
  page: dark.page,
})
