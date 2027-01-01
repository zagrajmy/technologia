const MINUTE = 60_000;

/**
 * Counts the requests of each network address in the minute that runs. It keeps the addresses
 * in memory only, and for that minute.
 */
export class MinuteCount {
  readonly #limit: number;
  readonly #asked = new Map<string, number>();
  #end = 0;

  constructor(limit: number) {
    this.#limit = limit;
  }

  /** Counts one request of `address`. False when the address asked more than `limit` times in the minute that runs. */
  allows(address: string, now: Date): boolean {
    if (now.getTime() >= this.#end) {
      this.#asked.clear();
      this.#end = now.getTime() + MINUTE;
    }
    const asked = (this.#asked.get(address) ?? 0) + 1;
    this.#asked.set(address, asked);
    return asked <= this.#limit;
  }
}
