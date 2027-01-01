import { TooManyRequestsError } from "../pacts/common";

const MINUTE = 60_000;

/**
 * Counts the requests of each network address in the minute that runs. It keeps the addresses
 * in memory only, and for that minute.
 */
export class MinuteCount {
  readonly #limit: number;
  readonly #refusal: string;
  readonly #asked = new Map<string, number>();
  #end = 0;

  constructor(limit: number, refusal: string) {
    this.#limit = limit;
    this.#refusal = refusal;
  }

  /**
   * Counts one request of `address`. Raises `TooManyRequestsError` with `refusal` when the address
   * asked more than `limit` times in the minute that runs.
   */
  count(address: string, now: Date): void {
    if (now.getTime() >= this.#end) {
      this.#asked.clear();
      this.#end = now.getTime() + MINUTE;
    }
    const asked = (this.#asked.get(address) ?? 0) + 1;
    this.#asked.set(address, asked);
    if (asked > this.#limit) throw new TooManyRequestsError(this.#refusal);
  }
}
