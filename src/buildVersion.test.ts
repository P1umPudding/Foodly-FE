import { buildVersion } from './buildVersion'

const SHA = 'abc1234def5678abc1234def5678abc1234def56'

describe('buildVersion', () => {
  it('joins the commit date and the short commit', () => {
    expect(buildVersion(() => `2026.12.15 ${SHA}\n`)).toBe('2026.12.15-abc1234')
  })

  it('falls back to dev when git fails or answers something else', () => {
    expect(
      buildVersion(() => {
        throw new Error('not a git repository')
      }),
    ).toBe('dev')
    expect(buildVersion(() => '')).toBe('dev')
    expect(buildVersion(() => 'fatal: bad revision')).toBe('dev')
  })

  it('asks git for the commit date in its local format', () => {
    const git = vi.fn(() => `2026.12.15 ${SHA}`)
    buildVersion(git)
    expect(git).toHaveBeenCalledWith(['log', '-1', '--date=format-local:%Y.%m.%d', '--format=%cd %H'])
  })
})
