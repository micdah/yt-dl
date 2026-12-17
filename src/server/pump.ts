export interface PumpOptions<T> {
  limit: number
  /** The first item ready to start. `run` must make it ineligible before its first await. */
  next: () => T | undefined
  /** The item's work; it holds capacity until it settles. Handles its own errors (never rejects). */
  run: (item: T) => Promise<void>
}

/**
 * Starts waiting work in priority order, at most `limit` at a time. Pull-based: it asks for the
 * next item whenever capacity frees, so items can leave or change while they wait. Starts paused.
 */
export class Pump<T> {
  readonly #limit: number
  readonly #next: () => T | undefined
  readonly #run: (item: T) => Promise<void>
  #active = 0
  #paused = true

  constructor(options: PumpOptions<T>) {
    this.#limit = options.limit
    this.#next = options.next
    this.#run = options.run
  }

  /** Items whose work hasn't settled yet. */
  get active(): number {
    return this.#active
  }

  get limit(): number {
    return this.#limit
  }

  resume(): void {
    this.#paused = false
    this.pump()
  }

  /** Starts nothing more; work already running carries on. */
  pause(): void {
    this.#paused = true
  }

  /** Starts items until the limit is reached or none is ready. Call whenever one may be ready. */
  pump(): void {
    while (!this.#paused && this.#active < this.#limit) {
      const item = this.#next()
      if (item === undefined) return
      this.#active += 1
      let work: Promise<void>
      try {
        work = this.#run(item)
      } catch (error) {
        this.#active -= 1
        throw error
      }
      void work.finally(() => {
        this.#active -= 1
        this.pump()
      })
    }
  }
}
