import { buildLabel, buildVersion, releaseVersion } from './buildVersion'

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

describe('releaseVersion', () => {
  it('takes X.Y.Z', () => {
    expect(releaseVersion('0.5.0')).toBe('0.5.0')
    expect(releaseVersion('12.0.31')).toBe('12.0.31')
  })

  it('has none for the placeholder 0.0.0, an empty or another version', () => {
    for (const version of ['0.0.0', '', '0.5', '1.0.0-beta.1', 'v0.5.0']) expect(releaseVersion(version)).toBeNull()
  })
})

describe('buildLabel', () => {
  it('splits date and commit with a dot', () => {
    expect(buildLabel('2026.12.17-de461f2')).toBe('Build 2026.12.17 · de461f2')
  })

  it('keeps dev', () => {
    expect(buildLabel('dev')).toBe('Build dev')
  })
})
