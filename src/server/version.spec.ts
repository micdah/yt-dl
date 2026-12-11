import { describe, expect, it } from 'vitest'
import { appVersion } from './version.ts'

describe('appVersion', () => {
  it('uses the version CI built the image with', () => {
    expect(appVersion({ APP_VERSION: '0.1.42' }, '0.1.0')).toBe('0.1.42')
  })

  it.each([{}, { APP_VERSION: '' }, { APP_VERSION: ' ' }])(
    'marks other builds as dev builds of package.json (%j)',
    (env) => expect(appVersion(env, '0.1.0')).toBe('0.1.0-dev'),
  )
})
