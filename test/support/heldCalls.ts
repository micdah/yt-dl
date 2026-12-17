/**
 * Items in arrival order. `next()` is a "started" signal: it resolves with the next item not yet
 * taken, as soon as it has arrived.
 */
export class Arrivals<T> {
  readonly all: T[] = []
  readonly #signals: PromiseWithResolvers<T>[] = []
  #taken = 0

  add(item: T): void {
    this.#signal(this.all.length).resolve(item)
    this.all.push(item)
  }

  next(): Promise<T> {
    return this.#signal(this.#taken++).promise
  }

  #signal(index: number): PromiseWithResolvers<T> {
    this.#signals[index] ??= Promise.withResolvers<T>()
    return this.#signals[index]
  }
}

/** One call of a `HeldCalls` function, waiting for the test to settle it. */
export interface HeldCall<A extends unknown[], R> {
  readonly args: A
  resolve(value: R): void
  reject(error: unknown): void
}

/**
 * Stands in for an async function: each call is held until the test resolves or rejects it, so the
 * test decides the order of events. `next()` waits until the next call has been made.
 */
export class HeldCalls<A extends unknown[], R> {
  readonly #arrivals = new Arrivals<HeldCall<A, R>>()

  readonly fn = (...args: A): Promise<R> => {
    const { promise, resolve, reject } = Promise.withResolvers<R>()
    this.#arrivals.add({ args, resolve, reject })
    return promise
  }

  get calls(): readonly HeldCall<A, R>[] {
    return this.#arrivals.all
  }

  next(): Promise<HeldCall<A, R>> {
    return this.#arrivals.next()
  }
}
