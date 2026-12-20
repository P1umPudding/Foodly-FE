// „Teilen an Foodly“ (#645): the first web address in what another app shared. Apps put the link in `url`, in `text`
// (often after a sentence: „Schau mal https://…“) or rarely in `title`, so all three are searched in that order.
const LINK = /https?:\/\/[^\s<>"']+/i

// Punctuation that ends the sentence around a link, not the link. A closing bracket stays when the link opened one
// (Wikipedia-style addresses).
function trimTail(link: string): string {
  let end = link.length
  while (end > 0) {
    const c = link[end - 1]
    if ('.,;:!?'.includes(c)) end--
    else if (
      c === ')' &&
      (link.slice(0, end).match(/\(/g)?.length ?? 0) < (link.slice(0, end).match(/\)/g)?.length ?? 0)
    )
      end--
    else break
  }
  return link.slice(0, end)
}

export function firstSharedLink(...values: (string | null | undefined)[]): string | null {
  for (const value of values) {
    const match = value ? LINK.exec(value) : null
    if (match) {
      const link = trimTail(match[0])
      if (/^https?:\/\/[^/?#]+/i.test(link)) return link
    }
  }
  return null
}
