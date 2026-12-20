import { describe, expect, it } from 'vitest'
import { firstSharedLink } from './sharedLink'

describe('firstSharedLink', () => {
  it('takes the url field first', () => {
    expect(firstSharedLink('https://a.example/r', 'https://b.example/r')).toBe('https://a.example/r')
  })

  it('finds a link inside a sentence', () => {
    expect(firstSharedLink(null, 'Schau mal https://www.chefkoch.de/rezepte/123/carbonara.html, lecker!')).toBe(
      'https://www.chefkoch.de/rezepte/123/carbonara.html',
    )
  })

  it('drops sentence punctuation and an unmatched closing bracket, keeps a matched one', () => {
    expect(firstSharedLink('(siehe https://a.example/r?x=1).')).toBe('https://a.example/r?x=1')
    expect(firstSharedLink('https://de.wikipedia.org/wiki/Pasta_(Gericht)')).toBe(
      'https://de.wikipedia.org/wiki/Pasta_(Gericht)',
    )
  })

  it('returns null without a web address', () => {
    expect(firstSharedLink('Nur Text', '', undefined, 'ftp://x.example/a', 'https://')).toBeNull()
  })
})
