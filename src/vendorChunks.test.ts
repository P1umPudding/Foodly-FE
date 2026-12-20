import { describe, expect, it } from 'vitest'
import { vendorChunk, type ModuleGraph } from './vendorChunks'

const NM = '/app/node_modules'
// main.tsx imports react-dom, react-router and postxl; postxl imports react-day-picker. Only the scanner page
// (lazy) imports jsQR, and only the editor (lazy) the dnd-kit copy.
const graph: Record<string, { isEntry?: boolean; importers: string[] }> = {
  '/app/src/main.tsx': { isEntry: true, importers: [] },
  '/app/src/pages/Scan.tsx': { importers: [] },
  '/app/src/pages/RecipeEditor.tsx': { importers: [] },
  [`${NM}/react/index.js`]: { importers: [`${NM}/react-dom/index.js`, '/app/src/main.tsx'] },
  [`${NM}/react-dom/index.js`]: { importers: ['/app/src/main.tsx'] },
  [`${NM}/scheduler/index.js`]: { importers: [`${NM}/react-dom/index.js`] },
  [`${NM}/react-router/dist/index.mjs`]: { importers: ['/app/src/main.tsx'] },
  [`${NM}/@postxl/ui-components/dist/index.js`]: { importers: ['/app/src/main.tsx'] },
  [`${NM}/react-day-picker/dist/index.js`]: { importers: [`${NM}/@postxl/ui-components/dist/index.js`] },
  [`${NM}/jsqr/dist/jsQR.js`]: { importers: ['/app/src/pages/Scan.tsx'] },
  [`${NM}/@dnd-kit/core/dist/core.esm.js?foodly-editor`]: { importers: ['/app/src/pages/RecipeEditor.tsx'] },
  // An import cycle among lazy-only modules must not loop.
  [`${NM}/cyclic-a/index.js`]: { importers: [`${NM}/cyclic-b/index.js`] },
  [`${NM}/cyclic-b/index.js`]: { importers: [`${NM}/cyclic-a/index.js`] },
}
const getModuleInfo: ModuleGraph = (id) => {
  const info = graph[id]
  return info ? { isEntry: !!info.isEntry, importers: info.importers } : null
}

describe('vendorChunk', () => {
  it.each([`${NM}/react/index.js`, `${NM}/react-dom/index.js`, `${NM}/scheduler/index.js`])(
    'puts %s into vendor-react',
    (id) => expect(vendorChunk(id, getModuleInfo)).toBe('vendor-react'),
  )

  it('puts the router into vendor-react', () => {
    expect(vendorChunk(`${NM}/react-router/dist/index.mjs`, getModuleInfo)).toBe('vendor-react')
  })

  it('puts other libraries the entry reaches, also through a library, into vendor', () => {
    expect(vendorChunk(`${NM}/@postxl/ui-components/dist/index.js`, getModuleInfo)).toBe('vendor')
    expect(vendorChunk(`${NM}/react-day-picker/dist/index.js`, getModuleInfo)).toBe('vendor')
  })

  it.each([
    ['a library only a lazy page imports', `${NM}/jsqr/dist/jsQR.js`],
    ["the editor's dnd-kit copy", `${NM}/@dnd-kit/core/dist/core.esm.js?foodly-editor`],
    ['an import cycle outside the entry', `${NM}/cyclic-a/index.js`],
    ['the app itself', '/app/src/main.tsx'],
    ['an unknown module', `${NM}/unknown/index.js`],
  ])('leaves %s alone', (_, id) => {
    expect(vendorChunk(id, getModuleInfo)).toBeUndefined()
  })

  it('reads Windows paths', () => {
    const win = 'C:\\app\\node_modules\\react-dom\\index.js'
    expect(vendorChunk(win, () => ({ isEntry: true, importers: [] }))).toBe('vendor-react')
  })
})
