import { type Id } from "../pacts/common";
import {
  LastPasskeyError,
  NicknameError,
  PasskeyError,
  RecoveryCodeError,
  StaleLoginError,
  TooManyOwnersError,
  type HeldLoginDTO,
  type LoginDTO,
  type LoginRecordDTO,
  type NewOwnerDTO,
  type OwnerAccessDTO,
  type OwnerStoreProtocol,
  type PasskeyPortProtocol,
  type PasskeyPromptDTO,
  type OwnerServiceProtocol,
} from "../pacts/owners";
import {
  CHALLENGE_MINUTES,
  FRESH_LOGIN_MINUTES,
  LOGIN_DAYS,
  OWNER_CREATIONS_PER_HOUR,
  PASSKEY_PROMPTS_PER_MINUTE,
  PASSKEY_LABEL,
  PASSKEY_LABEL_LETTERS,
  PUBLIC_NAME_MAX_LETTERS,
  PUBLIC_NAME_MIN_LETTERS,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LETTERS,
  RECOVERY_CODES,
} from "../specs";
import { MinuteCount } from "./addresses";
import { publicNameProblem, type PublicNameProblem } from "./names";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const TOO_MANY_OWNERS = "Too many people signed up from this network. Try again in an hour.";
const TOO_MANY_PROMPTS = "Too many passkey prompts from your network. Try again in a minute.";
const PASSKEY_TAKEN = "This passkey is in use already. Make a new one.";

const STALE_LOGIN =
  "Log in again to change your passkeys or your recovery codes. If you have no passkey, log out, then log in with a recovery code.";

const NICKNAME_PROBLEMS: Record<PublicNameProblem, string> = {
  shape: `A nickname has ${PUBLIC_NAME_MIN_LETTERS} to ${PUBLIC_NAME_MAX_LETTERS} characters: the letters a to z, digits and hyphens. It starts and ends with a letter or a digit.`,
  reserved: "This nickname is reserved. Choose another one.",
};

/** Where the one-hour sign-up window starts. The cleanup and the limit both count from here. */
const hourBefore = (now: Date): Date => new Date(now.getTime() - HOUR);

async function hash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** New codes with their hashes. The service keeps only the hashes. */
async function freshCodes(): Promise<{ codes: string[]; hashes: string[] }> {
  const codes = Array.from({ length: RECOVERY_CODES }, newCode);
  return { codes, hashes: await Promise.all(codes.map((code) => hash(typedCode(code)))) };
}

/** A code in groups of five letters, such as `ABCDE-FGHJK-LMNPQ-RSTUV`. */
function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_LETTERS));
  // The length of the alphabet divides 256, the values of a byte, so every letter is as likely as another.
  const letters = Array.from(
    bytes,
    (byte) => RECOVERY_CODE_ALPHABET[byte % RECOVERY_CODE_ALPHABET.length],
  ).join("");
  return letters.replace(/(.{5})(?=.)/g, "$1-");
}

/** The code as the service hashes it: the letters alone. A person may type small letters, spaces or no hyphens. */
const typedCode = (code: string): string => code.toUpperCase().replace(/[^\dA-Z]/g, "");

/** The label of an owner as the service keeps it. PostgreSQL fails on a NUL character. */
const keptLabel = (label: string): string =>
  label
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, PASSKEY_LABEL_LETTERS);

/** A person who holds only a copy of the cookie must not take the account from its owner. */
function requireFresh(login: HeldLoginDTO): void {
  if (!login.fresh) throw new StaleLoginError(STALE_LOGIN);
}

const passkeyLabel = (now: Date): string => `${PASSKEY_LABEL} ${now.toISOString().slice(0, 10)}`;

export class OwnerService implements OwnerServiceProtocol {
  readonly #store: OwnerStoreProtocol;
  readonly #passkeys: PasskeyPortProtocol;
  readonly #now: () => Date;
  readonly #prompts = new MinuteCount(PASSKEY_PROMPTS_PER_MINUTE);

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
    this.#countPrompt(address, now);
    await this.#store.prune(now, hourBefore(now));
    // Refused here too, so the person makes no passkey that the service then turns down.
    const created = await this.#store.creationsSince(address, hourBefore(now));
    if (created >= OWNER_CREATIONS_PER_HOUR) {
      throw new TooManyOwnersError(TOO_MANY_OWNERS);
    }
    const ownerId = crypto.randomUUID();
    const prompt = await this.#passkeys.creationPrompt(ownerId, passkeyLabel(now), []);
    return this.#prompt(prompt, ownerId, now);
  }

  async finishCreation(
    address: string,
    response: unknown,
    label: string,
    held?: string,
  ): Promise<NewOwnerDTO> {
    const now = this.#now();
    const { challenge } = this.#passkeys.claim(response);
    const pending = await this.#store.takeChallenge(challenge, now);
    if (!pending?.ownerId) throw new PasskeyError("The passkey prompt ended. Start again.");
    const passkey = await this.#passkeys.verifyCreation(response, challenge);
    const { codes, hashes } = await freshCodes();
    const created = await this.#store.createOwner(
      { ...passkey, ownerId: pending.ownerId, label: keptLabel(label) },
      address,
      now,
      hashes,
      { since: hourBefore(now), owners: OWNER_CREATIONS_PER_HOUR },
    );
    if (created === "too-many") throw new TooManyOwnersError(TOO_MANY_OWNERS);
    if (created === "taken") throw new PasskeyError(PASSKEY_TAKEN);
    return { ...(await this.#login(pending.ownerId, now, held)), codes };
  }

  async beginLogin(address: string): Promise<object> {
    const now = this.#now();
    this.#countPrompt(address, now);
    await this.#store.prune(now, hourBefore(now));
    return this.#prompt(await this.#passkeys.loginPrompt(), null, now);
  }

  async finishLogin(response: unknown, held?: string): Promise<LoginDTO> {
    const now = this.#now();
    const { challenge, credentialId } = this.#passkeys.claim(response);
    if (!(await this.#store.takeChallenge(challenge, now))) {
      throw new PasskeyError("The passkey prompt ended. Start again.");
    }
    const passkey = await this.#store.passkey(credentialId);
    if (!passkey) throw new PasskeyError("Nobody signed up with this passkey. Sign up first.");
    const counter = await this.#passkeys.verifyLogin(response, challenge, passkey);
    await this.#store.saveCounter(credentialId, counter);
    return this.#login(passkey.ownerId, now, held);
  }

  async loginWithCode(code: string, held?: string): Promise<LoginDTO> {
    const now = this.#now();
    const session = await this.#session(now);
    const ownerId = await this.#store.spendCode(
      await hash(typedCode(code)),
      session.record,
      held ? await hash(held) : null,
    );
    if (ownerId === null) {
      throw new RecoveryCodeError("No recovery code that still works matches this text.");
    }
    return { owner: { id: ownerId }, token: session.token, expires: session.record.expires };
  }

  async access(ownerId: Id): Promise<OwnerAccessDTO> {
    const [passkeys, codes, nickname] = await Promise.all([
      this.#store.passkeys(ownerId),
      this.#store.countCodes(ownerId),
      this.#store.nickname(ownerId),
    ]);
    return { passkeys, codes, nickname };
  }

  async beginPasskey(login: HeldLoginDTO): Promise<object> {
    requireFresh(login);
    const ownerId = login.owner.id;
    const now = this.#now();
    const held = (await this.#store.passkeys(ownerId)).map((passkey) => passkey.id);
    const prompt = await this.#passkeys.creationPrompt(ownerId, passkeyLabel(now), held);
    return this.#prompt(prompt, ownerId, now);
  }

  async finishPasskey(ownerId: Id, response: unknown, label: string): Promise<void> {
    const now = this.#now();
    const { challenge } = this.#passkeys.claim(response);
    const pending = await this.#store.takeChallenge(challenge, now);
    // The challenge of another owner, or of a login, must not attach a passkey here.
    if (pending?.ownerId !== ownerId) {
      throw new PasskeyError("The passkey prompt ended. Start again.");
    }
    const passkey = await this.#passkeys.verifyCreation(response, challenge);
    const added = await this.#store.addPasskey(
      { ...passkey, ownerId, label: keptLabel(label) },
      now,
    );
    if (added === "taken") throw new PasskeyError(PASSKEY_TAKEN);
  }

  async labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void> {
    await this.#store.labelPasskey(ownerId, credentialId, keptLabel(label));
  }

  async removePasskey(login: HeldLoginDTO, credentialId: string): Promise<void> {
    requireFresh(login);
    // The person who held the passkey can hold a login that it started, so that login ends with it.
    // `absent`: another tab removed it already, or it belongs to another owner.
    const removal = await this.#store.deletePasskey(login.owner.id, credentialId, login.tokenHash);
    if (removal === "last") {
      throw new LastPasskeyError(
        "This is your only passkey. Add another one, then remove this one.",
      );
    }
  }

  async newCodes(login: HeldLoginDTO): Promise<string[]> {
    requireFresh(login);
    const { codes, hashes } = await freshCodes();
    // The person who held an old code can hold a login that it started.
    await this.#store.replaceCodes(login.owner.id, hashes, login.tokenHash);
    return codes;
  }

  async endOtherLogins(login: HeldLoginDTO): Promise<void> {
    await this.#store.deleteOtherLogins(login.owner.id, login.tokenHash);
  }

  async setNickname(ownerId: Id, nickname: string): Promise<void> {
    const kept = nickname.trim().toLowerCase() || null;
    const problem = kept === null ? null : publicNameProblem(kept);
    if (problem !== null) throw new NicknameError(NICKNAME_PROBLEMS[problem]);
    if (!(await this.#store.setNickname(ownerId, kept))) {
      throw new NicknameError("Another owner has this nickname. Choose another one.");
    }
  }

  async heldLogin(token: string): Promise<HeldLoginDTO | null> {
    const now = this.#now();
    const tokenHash = await hash(token);
    const login = await this.#store.heldLogin(tokenHash, now);
    if (!login) return null;
    const fresh = now.getTime() - login.started.getTime() <= FRESH_LOGIN_MINUTES * MINUTE;
    return { owner: { id: login.ownerId }, tokenHash, fresh };
  }

  async logout(token: string): Promise<void> {
    await this.#store.deleteLogin(await hash(token));
  }

  /** Refuses the address before the service stores a challenge for it. Nobody needs a login to ask. */
  #countPrompt(address: string, now: Date): void {
    if (!this.#prompts.allows(address, now)) throw new TooManyOwnersError(TOO_MANY_PROMPTS);
  }

  async #prompt(prompt: PasskeyPromptDTO, ownerId: Id | null, now: Date): Promise<object> {
    const expires = new Date(now.getTime() + CHALLENGE_MINUTES * MINUTE);
    await this.#store.saveChallenge(prompt.challenge, ownerId, expires);
    return prompt.options;
  }

  async #session(now: Date): Promise<{ token: string; record: LoginRecordDTO }> {
    // Two random UUIDs hold 244 random bits.
    const token = crypto.randomUUID() + crypto.randomUUID();
    const expires = new Date(now.getTime() + LOGIN_DAYS * DAY);
    return { token, record: { tokenHash: await hash(token), expires, started: now } };
  }

  async #login(ownerId: Id, now: Date, held?: string): Promise<LoginDTO> {
    const { token, record } = await this.#session(now);
    const ended = held ? await hash(held) : null;
    await this.#store.saveLogin(record, ownerId, ended);
    return { owner: { id: ownerId }, token, expires: record.expires };
  }
}
