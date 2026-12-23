import {
  PasskeyError,
  TooManyOwnersError,
  type Id,
  type LoginDTO,
  type OwnerDTO,
  type OwnerServiceProtocol,
  type OwnerStoreProtocol,
  type PasskeyPortProtocol,
} from "../pacts";
import { CHALLENGE_MINUTES, LOGIN_DAYS, OWNER_CREATIONS_PER_HOUR, PASSKEY_LABEL } from "../specs";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The address of the browser, as the save service sees it behind `hops` proxies.
 * Each proxy adds the address it heard from to the end of `forwarded`, so the
 * entry `hops` from the end is the first one that no client could write.
 */
export function clientAddress(socket: string, forwarded: string | undefined, hops: number): string {
  if (hops === 0) return socket;
  const heard = (forwarded ?? "").split(",").map((address) => address.trim());
  return heard.at(-hops) || socket;
}

async function hash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class OwnerService implements OwnerServiceProtocol {
  readonly #store: OwnerStoreProtocol;
  readonly #passkeys: PasskeyPortProtocol;
  readonly #now: () => Date;

  constructor(
    store: OwnerStoreProtocol,
    passkeys: PasskeyPortProtocol,
    now: () => Date = () => new Date(),
  ) {
    this.#store = store;
    this.#passkeys = passkeys;
    this.#now = now;
  }

  async beginCreation(address: string): Promise<object> {
    const now = this.#now();
    await this.#store.prune(now, new Date(now.getTime() - HOUR));
    // Refused here too, so the person makes no passkey that the service then turns down.
    await this.#refuseBusy(address, now);
    const ownerId = crypto.randomUUID();
    const label = `${PASSKEY_LABEL} ${now.toISOString().slice(0, 10)}`;
    return this.#prompt(await this.#passkeys.creationPrompt(ownerId, label), ownerId, now);
  }

  async finishCreation(address: string, response: unknown): Promise<LoginDTO> {
    const now = this.#now();
    await this.#refuseBusy(address, now);
    const { challenge } = this.#passkeys.claim(response);
    const pending = await this.#store.takeChallenge(challenge, now);
    if (!pending?.ownerId) throw new PasskeyError("The passkey prompt ended. Start again.");
    const passkey = await this.#passkeys.verifyCreation(response, challenge);
    await this.#store.createOwner({ ...passkey, ownerId: pending.ownerId }, address, now);
    return this.#login(pending.ownerId, now);
  }

  async beginLogin(): Promise<object> {
    const now = this.#now();
    await this.#store.prune(now, new Date(now.getTime() - HOUR));
    return this.#prompt(await this.#passkeys.loginPrompt(), null, now);
  }

  async finishLogin(response: unknown): Promise<LoginDTO> {
    const now = this.#now();
    const { challenge, credentialId } = this.#passkeys.claim(response);
    if (!(await this.#store.takeChallenge(challenge, now))) {
      throw new PasskeyError("The passkey prompt ended. Start again.");
    }
    const passkey = await this.#store.passkey(credentialId);
    if (!passkey) throw new PasskeyError("Nobody signed up with this passkey. Sign up first.");
    const counter = await this.#passkeys.verifyLogin(response, challenge, passkey);
    await this.#store.saveCounter(credentialId, counter);
    return this.#login(passkey.ownerId, now);
  }

  async owner(token: string): Promise<OwnerDTO | null> {
    const id = await this.#store.loginOwner(await hash(token), this.#now());
    return id === null ? null : { id };
  }

  async logout(token: string): Promise<void> {
    await this.#store.deleteLogin(await hash(token));
  }

  async #refuseBusy(address: string, now: Date): Promise<void> {
    const created = await this.#store.creationsSince(address, new Date(now.getTime() - HOUR));
    if (created >= OWNER_CREATIONS_PER_HOUR) {
      throw new TooManyOwnersError(
        "Too many people signed up from this network. Try again in an hour.",
      );
    }
  }

  async #prompt(
    prompt: { options: object; challenge: string },
    ownerId: Id | null,
    now: Date,
  ): Promise<object> {
    const expires = new Date(now.getTime() + CHALLENGE_MINUTES * MINUTE);
    await this.#store.saveChallenge(prompt.challenge, ownerId, expires);
    return prompt.options;
  }

  async #login(ownerId: Id, now: Date): Promise<LoginDTO> {
    // Two random UUIDs hold 244 random bits.
    const token = crypto.randomUUID() + crypto.randomUUID();
    const expires = new Date(now.getTime() + LOGIN_DAYS * DAY);
    await this.#store.saveLogin(await hash(token), ownerId, expires);
    return { owner: { id: ownerId }, token, expires };
  }
}
