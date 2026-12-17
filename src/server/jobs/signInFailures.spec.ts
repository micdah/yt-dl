import { rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { silentLogger } from '../logging/logger.ts'
import { SignInFailures } from './signInFailures.ts'

let dirs: TempDirs
let db: DatabaseSync
let failures: SignInFailures
let cookiesFile: string

beforeEach(async () => {
  dirs = await createTempDirs()
  db = openDatabase(':memory:', silentLogger)
  cookiesFile = join(dirs.config, 'cookies.txt')
  failures = new SignInFailures({ db, cookiesFile })
})
afterEach(() => dirs.cleanup())

const rowCount = (): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM sign_in_failures').get() as { n: number }).n

describe('SignInFailures', () => {
  it('remembers a failure by sanitised id until it is forgotten', () => {
    failures.record('abc[1]', 'Age-restricted', failures.fingerprint())
    failures.record('def', 'Members only', failures.fingerprint())
    expect(failures.current()).toEqual(
      new Map([
        ['abc［1］', 'Age-restricted'],
        ['def', 'Members only'],
      ]),
    )
    failures.forget('abc[1]')
    expect([...failures.current().keys()]).toEqual(['def'])
  })

  it('hides failures once the cookie jar is added, changed or removed', async () => {
    failures.record('abc', 'Age-restricted', failures.fingerprint())
    await writeFile(cookiesFile, 'jar one')
    expect(failures.current().size).toBe(0)

    failures.record('def', 'Age-restricted', failures.fingerprint())
    await utimes(cookiesFile, new Date(), new Date(2030, 0, 1))
    expect([...failures.current().keys()]).toEqual(['def'])

    await writeFile(cookiesFile, 'jar two')
    expect(failures.current().size).toBe(0)

    await rm(cookiesFile)
    expect(failures.current().size).toBe(0)
  })

  it('drops failures recorded with another cookie jar when recording a new one', async () => {
    failures.record('abc', 'Age-restricted', failures.fingerprint())
    await writeFile(cookiesFile, 'jar')
    failures.record('def', 'Age-restricted', failures.fingerprint())
    expect(rowCount()).toBe(1)
  })

  it('records nothing for a process whose cookie jar has since been replaced', async () => {
    const before = failures.fingerprint()
    failures.record('abc', 'Age-restricted', before)
    await writeFile(cookiesFile, 'jar')
    expect(failures.record('def', 'Age-restricted', before)).toBe(false)
    expect(failures.current().size).toBe(0)
    await rm(cookiesFile)
    expect([...failures.current().keys()]).toEqual(['abc'])
  })
})
