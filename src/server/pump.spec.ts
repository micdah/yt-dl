import { describe, expect, it } from 'vitest'
import { Pump } from './pump.ts'

/** A pump over named items whose work the test finishes one by one. */
function harness(limit: number, names: string[] = []) {
  const waiting = [...names]
  const started: string[] = []
  const finishers = new Map<string, () => void>()
  const pump = new Pump<string>({
    limit,
    next: () => waiting[0],
    run: (name) => {
      waiting.splice(waiting.indexOf(name), 1)
      started.push(name)
      const { promise, resolve } = Promise.withResolvers<void>()
      finishers.set(name, resolve)
      return promise
    },
  })
  /** Finishes an item's work and lets the pump react to it. */
  const finish = async (name: string) => {
    finishers.get(name)?.()
    // A macrotask runs only once every pending microtask, the pump's `finally` included, has run.
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { pump, waiting, started, finish }
}

describe('Pump', () => {
  it('starts nothing until resumed', () => {
    const { pump, started } = harness(2, ['a', 'b'])
    pump.pump()
    expect(started).toEqual([])
    expect(pump.active).toBe(0)

    pump.resume()
    expect(started).toEqual(['a', 'b'])
  })

  it('runs at most `limit` items, in priority order, and starts the next when one settles', async () => {
    const { pump, started, finish } = harness(2, ['a', 'b', 'c', 'd'])
    pump.resume()
    expect(started).toEqual(['a', 'b'])
    expect(pump.active).toBe(2)

    await finish('b')
    expect(started).toEqual(['a', 'b', 'c'])
    expect(pump.active).toBe(2)

    await finish('a')
    await finish('c')
    expect(started).toEqual(['a', 'b', 'c', 'd'])
    await finish('d')
    expect(pump.active).toBe(0)
  })

  it('asks for the next item each time, so waiting items can leave or arrive', async () => {
    const { pump, waiting, started, finish } = harness(1, ['a', 'b', 'c'])
    pump.resume()
    expect(started).toEqual(['a'])

    waiting.splice(waiting.indexOf('b'), 1)
    waiting.unshift('urgent')
    await finish('a')
    expect(started).toEqual(['a', 'urgent'])
    await finish('urgent')
    expect(started).toEqual(['a', 'urgent', 'c'])
  })

  it('starts an item added while idle only when pumped', () => {
    const { pump, waiting, started } = harness(1)
    pump.resume()
    waiting.push('late')
    expect(started).toEqual([])

    pump.pump()
    expect(started).toEqual(['late'])
  })

  it('releases the capacity of a run that throws synchronously, and rethrows', () => {
    const items = ['bad', 'good']
    const started: string[] = []
    const pump = new Pump<string>({
      limit: 1,
      next: () => items[0],
      run: (name) => {
        items.shift()
        if (name === 'bad') throw new Error('broken')
        started.push(name)
        return new Promise(() => {})
      },
    })
    expect(() => pump.resume()).toThrow('broken')
    expect(pump.active).toBe(0)

    pump.pump()
    expect(started).toEqual(['good'])
    expect(pump.active).toBe(1)
  })

  it('lets running work finish after a pause, but starts nothing more', async () => {
    const { pump, started, finish } = harness(1, ['a', 'b'])
    pump.resume()
    pump.pause()
    expect(pump.active).toBe(1)

    await finish('a')
    expect(pump.active).toBe(0)
    pump.pump()
    expect(started).toEqual(['a'])

    pump.resume()
    expect(started).toEqual(['a', 'b'])
  })
})
