import { afterAll, vi } from 'vitest'
import { resetFailedImages } from '../components/recipe/failedImages'
import { resetCheckedIngredients } from '../cook/checkedIngredients'
import { createMediaQueryList } from './viewport'

// jsdom lacks ResizeObserver, which Radix primitives (e.g. Slider) touch on mount.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
}

// jsdom also lacks IntersectionObserver, which the recipe list's infinite-scroll
// sentinel constructs on mount. Without this stub any test that mounts the list
// with more pages to load (non-null cursor) crashes with a ReferenceError.
class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

if (!('IntersectionObserver' in globalThis)) {
  globalThis.IntersectionObserver = IntersectionObserverStub as unknown as typeof IntersectionObserver
}

// jsdom also lacks scrollIntoView, which cmdk (the Command palette used by
// IngredientPicker) calls when the highlighted item changes.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}

// jsdom also lacks pointer capture: vaul (BottomSheet) takes it on every press in a sheet, Radix' Slider asks for it.
if (!Element.prototype.setPointerCapture) {
  const captured = new WeakMap<Element, number>()
  Element.prototype.setPointerCapture = function (id) {
    captured.set(this, id)
  }
  Element.prototype.releasePointerCapture = function () {
    captured.delete(this)
  }
  Element.prototype.hasPointerCapture = function (id) {
    return captured.has(this) && captured.get(this) === id
  }
}

// vaul brings its own style sheet, but jsdom plays no animations: Radix would wait forever for a closing sheet's to end.
const noSheetAnimation = document.createElement('style')
noSheetAnimation.textContent = '[data-vaul-drawer], [data-vaul-overlay] { animation-name: none !important; }'
document.head.append(noSheetAnimation)

// jsdom defines scrollBy but only reports "Not implemented"; the category drag scrolls per frame near the edges
// (#380). Replaced unconditionally, since a guard like the one above would keep jsdom's version.
window.scrollBy = () => {}
// Same for scrollTo: the shell scrolls every pushed page to the top (#526), so each navigation would log it.
window.scrollTo = () => {}

// jsdom lacks matchMedia. The shell picks its desktop/phone layout from a width query, so width queries
// are evaluated live against window.innerWidth (jsdom default 1024 = desktop); `(pointer: coarse)` follows
// setCoarsePointer() (default false = mouse); every other query (prefers-color-scheme, prefers-reduced-motion) never
// matches. Resize with setViewport() from ./viewport; both fire the change listeners.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => createMediaQueryList(query)
}

// Image load failures are remembered module-wide (failedImages.ts); each test starts without them.
afterEach(() => resetFailedImages())

// The ticked-ingredients store lives at module level too; each test starts without ticks.
afterEach(() => resetCheckedIngredients())

// vmThreads runs several test files one after another in the same worker, and they share its process.env. A file that
// pins the mode with vi.stubEnv('VITE_MOCK', …) and doesn't unstub it would load the next file's src/api in that mode
// (#682: REST tests got mock image URLs, sign-out tests the always-signed-in mock session). Reset at every file's end.
afterAll(() => vi.unstubAllEnvs())
