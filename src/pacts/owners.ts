import { type Id, RefusalError } from "./common";

// The save service and the app share these shapes.

/** A person who owns saved libraries. The app knows an owner by this id only. */
export interface OwnerDTO {
  id: Id;
}

/** One passkey of an owner, as the save service keeps it. */
export interface PasskeyDTO {
  /** The name the browser gives the passkey, in base64url. */
  credentialId: string;
  ownerId: Id;
  /** The COSE public key, in base64url. */
  publicKey: string;
  /** How many times the passkey says it signed. It stays zero on a passkey that does not count. */
  counter: number;
  /** The text the owner tells the passkey by. It can be empty. */
  label: string;
}

/** A passkey as its owner sees it. */
export interface OwnerPasskeyDTO {
  /** The name the browser gives the passkey, in base64url. */
  id: string;
  created: Date;
  /** The text the owner tells the passkey by. It can be empty. */
  label: string;
}

/** What an owner sees of their account: the passkeys, how many recovery codes still work, and the nickname. */
export interface OwnerAccessDTO {
  passkeys: OwnerPasskeyDTO[];
  codes: number;
  /** The name that the public sees for the owner. Null while the owner has none. It logs nobody in. */
  nickname: string | null;
  /** The person who runs the service lets this owner give a view link a name. */
  namesViewLinks: boolean;
}

/** The settings of an owner that their own record holds. */
export type OwnerProfileDTO = Pick<OwnerAccessDTO, "nickname" | "namesViewLinks">;

/** What a response from a browser says about itself, before any check. */
export interface PasskeyClaimDTO {
  challenge: string;
  credentialId: string;
}

/** The options that start a passkey prompt in the browser, and the challenge they hold. */
export interface PasskeyPromptDTO {
  options: object;
  challenge: string;
}

/** A login the save service gave out. The token proves it, and the service keeps only its hash. */
export interface LoginDTO {
  owner: OwnerDTO;
  token: string;
  expires: Date;
}

/** A login as the store saves it. */
export interface LoginRecordDTO {
  tokenHash: string;
  expires: Date;
  started: Date;
}

/** The login that a token proves. */
export interface HeldLoginDTO {
  owner: OwnerDTO;
  /** The hash of the token. It names this login to the store. */
  tokenHash: string;
  /** The login started a short time ago, so it may change the passkeys and the recovery codes. */
  fresh: boolean;
}

/** The login of a new owner, and the recovery codes in readable form. The service keeps only their hashes. */
export interface NewOwnerDTO extends LoginDTO {
  codes: string[];
}

/** A new owner as the app gets it. The recovery codes show once. */
export interface SignUpDTO {
  owner: OwnerDTO;
  codes: string[];
}

/** Null while no save service answers. The app then offers no login. */
export type LoginStateDTO = { owner: OwnerDTO | null } | null;

export type PasskeyRemoval = "removed" | "last" | "absent";

export type OwnerCreation = "created" | "too-many" | "taken";

export type PasskeyAddition = "added" | "taken";

/**
 * The save service refused a passkey response: it is malformed, late, used before, from an unknown
 * passkey, or for a passkey that an owner holds. The app raises it too, when the passkey of another
 * owner answers the prompt of a change.
 */
export class PasskeyError extends RefusalError {}

/** No recovery code that still works matches the text a person sent. */
export class RecoveryCodeError extends RefusalError {}

/** An owner asked to remove the only passkey they have. */
export class LastPasskeyError extends RefusalError {}

/** An owner asked for a nickname that has a wrong shape, is reserved, or belongs to another owner. */
export class NicknameError extends RefusalError {}

/** The request needs a login, and the browser holds none that works. */
export class NotLoggedInError extends RefusalError {}

/** The request changes the passkeys or the recovery codes, and the login started too long ago for that. */
export class StaleLoginError extends RefusalError {}

/** The most owners that one network address may create from `since` on. */
export interface CreationLimitDTO {
  since: Date;
  owners: number;
}

/** What the save service keeps about owners. Each method takes the time, so the store reads no clock. */
export interface OwnerStoreProtocol {
  /** Forgets the challenges and the logins that ended by `now`, and the creations before `creationsFrom`. */
  prune(now: Date, creationsFrom: Date): Promise<void>;
  /** `ownerId` is the owner the challenge creates. A challenge for a login has none. */
  saveChallenge(challenge: string, ownerId: Id | null, expires: Date): Promise<void>;
  /** Removes the challenge, so that it works once. Null when it is unknown or ended by `now`. */
  takeChallenge(challenge: string, now: Date): Promise<{ ownerId: Id | null } | null>;
  /** How many owners `address` created from `since` on. */
  creationsSince(address: string, since: Date): Promise<number>;
  /**
   * Saves the owner of `passkey` with that one passkey and the recovery codes with these hashes,
   * and counts the creation for `address`. It saves all of them or none. It saves none and
   * gives `too-many` when `address` is at `limit`, and `taken` when an owner holds the passkey
   * id. It checks one address at a time.
   */
  createOwner(
    passkey: PasskeyDTO,
    address: string,
    now: Date,
    codeHashes: string[],
    limit: CreationLimitDTO,
  ): Promise<OwnerCreation>;
  /** Saves one more passkey of an owner that exists. Gives `taken` when an owner holds the passkey id. */
  addPasskey(passkey: PasskeyDTO, now: Date): Promise<PasskeyAddition>;
  passkey(credentialId: string): Promise<PasskeyDTO | null>;
  /** The passkeys of the owner, the oldest first. */
  passkeys(ownerId: Id): Promise<OwnerPasskeyDTO[]>;
  /**
   * Removes a passkey of the owner unless it is their last one, and with it every login of the
   * owner but the one with `keptTokenHash`. It does both or neither. Gives `last` when it kept the
   * passkey for that reason, and `absent` when the owner has no such passkey. Both keep the logins.
   */
  deletePasskey(ownerId: Id, credentialId: string, keptTokenHash: string): Promise<PasskeyRemoval>;
  /** Changes nothing when the owner has no such passkey. */
  labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void>;
  /**
   * Puts the recovery codes with these hashes in place of all that the owner had, and ends every
   * login of the owner but the one with `keptTokenHash`. It does both or neither.
   */
  replaceCodes(ownerId: Id, hashes: string[], keptTokenHash: string): Promise<void>;
  /**
   * Removes the recovery code, so that it works once, saves `login` for its owner, ends the login
   * with `endedTokenHash`, and gives the owner. It does all or nothing, so a failure leaves the code
   * usable. Null when no code has the hash, and then no login ends.
   */
  spendCode(hash: string, login: LoginRecordDTO, endedTokenHash: string | null): Promise<Id | null>;
  countCodes(ownerId: Id): Promise<number>;
  /** An owner that the store does not hold has no nickname and no right. */
  profile(ownerId: Id): Promise<OwnerProfileDTO>;
  /**
   * Gives the owner the nickname, or none with null. Without a nickname, the
   * view links of the owner lose their names. False when another owner has the
   * nickname, and then nothing changes.
   */
  setNickname(ownerId: Id, nickname: string | null): Promise<boolean>;
  saveCounter(credentialId: string, counter: number): Promise<void>;
  /** Saves the login and ends the one with `endedTokenHash`. It does both or neither. */
  saveLogin(login: LoginRecordDTO, ownerId: Id, endedTokenHash: string | null): Promise<void>;
  /** The owner and the start of a login. Null when the login is unknown or ended by `now`. */
  heldLogin(tokenHash: string, now: Date): Promise<{ ownerId: Id; started: Date } | null>;
  deleteLogin(tokenHash: string): Promise<void>;
  /** Deletes every login of the owner but the one with `tokenHash`. */
  deleteOtherLogins(ownerId: Id, tokenHash: string): Promise<void>;
}

/** The passkey checks of the save service. Every method that reads a response raises `PasskeyError` on a bad one. */
export interface PasskeyPortProtocol {
  /**
   * `label` is the name the device of the person shows for the passkey. A
   * device that holds one of the passkeys in `exclude` makes no new one.
   */
  creationPrompt(ownerId: Id, label: string, exclude: string[]): Promise<PasskeyPromptDTO>;
  loginPrompt(): Promise<PasskeyPromptDTO>;
  claim(response: unknown): PasskeyClaimDTO;
  /** The new passkey, once the response answers `challenge` for this site. */
  verifyCreation(
    response: unknown,
    challenge: string,
  ): Promise<Omit<PasskeyDTO, "ownerId" | "label">>;
  /** The new counter of `passkey`, once it signed `challenge` for this site. */
  verifyLogin(response: unknown, challenge: string, passkey: PasskeyDTO): Promise<number>;
}

/** The save service, as the app reaches it. */
export interface OwnerGatewayProtocol {
  /** The logged-in owner, or null. Rejects when no save service answers. */
  current(): Promise<OwnerDTO | null>;
  /**
   * Asks the person for a new passkey and gives it `label`. Null when they
   * cancel. Rejects with `TooManyRequestsError` or `PasskeyError`.
   */
  create(label: string): Promise<SignUpDTO | null>;
  /**
   * Asks the person for a passkey they have. Null when they cancel. Rejects with
   * `TooManyRequestsError` or `PasskeyError`.
   */
  login(): Promise<OwnerDTO | null>;
  /** Logs in with a recovery code. Rejects with `RecoveryCodeError`. */
  recover(code: string): Promise<OwnerDTO>;
  logout(): Promise<void>;
  /** The passkeys and the recovery codes of the logged-in owner. */
  access(): Promise<OwnerAccessDTO>;
  /**
   * Asks the logged-in owner for one more passkey and gives it `label`. False
   * when they cancel. Rejects with `PasskeyError`.
   */
  addPasskey(label: string): Promise<boolean>;
  labelPasskey(id: string, label: string): Promise<void>;
  /** Rejects with `LastPasskeyError`. */
  removePasskey(id: string): Promise<void>;
  /** Makes a new set of recovery codes for the logged-in owner. The old set stops working. */
  newCodes(): Promise<string[]>;
  /** Ends every login of the logged-in owner but the one of this browser. */
  endOtherLogins(): Promise<void>;
  /**
   * Gives the logged-in owner a nickname, or none with the empty text. Rejects
   * with `NicknameError`.
   */
  setNickname(nickname: string): Promise<void>;
}

/** The owners of the save service. */
export interface OwnerServiceProtocol {
  /** The options for a new passkey. Raises `TooManyRequestsError`. */
  beginCreation(address: string): Promise<object>;
  /**
   * Creates the owner with a set of recovery codes and logs them in. The
   * passkey gets `label`, without control characters or the spaces around it, cut to
   * `PASSKEY_LABEL_LETTERS`. Each way to log in ends the login of `held`, the token that the
   * browser held, as it saves the new one. Raises `TooManyRequestsError` or `PasskeyError`.
   */
  finishCreation(
    address: string,
    response: unknown,
    label: string,
    held?: string,
  ): Promise<NewOwnerDTO>;
  /** The options to log in with any passkey of the site. Raises `TooManyRequestsError`. */
  beginLogin(address: string): Promise<object>;
  /** Raises `PasskeyError`. */
  finishLogin(response: unknown, held?: string): Promise<LoginDTO>;
  /** Logs in the owner of a recovery code. The code works once. Raises `RecoveryCodeError`. */
  loginWithCode(code: string, held?: string): Promise<LoginDTO>;
  access(ownerId: Id): Promise<OwnerAccessDTO>;
  /** The options for one more passkey of the owner. Raises `StaleLoginError`. */
  beginPasskey(login: HeldLoginDTO): Promise<object>;
  /** Saves the passkey with `label`, cut as in `finishCreation`. Raises `PasskeyError`. */
  finishPasskey(ownerId: Id, response: unknown, label: string): Promise<void>;
  /** Gives a passkey of the owner another label, cut as in `finishCreation`. */
  labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void>;
  /**
   * Removes any passkey of the owner but the last, and with it ends every login of the owner but
   * `login`. Raises `StaleLoginError` or `LastPasskeyError`.
   */
  removePasskey(login: HeldLoginDTO, credentialId: string): Promise<void>;
  /**
   * Makes a new set of recovery codes, cancels the old set, and ends every login of the owner but
   * `login`. Raises `StaleLoginError`.
   */
  newCodes(login: HeldLoginDTO): Promise<string[]>;
  /** Ends every login of the owner but `login`. A stale login may do this. */
  endOtherLogins(login: HeldLoginDTO): Promise<void>;
  /**
   * Gives the owner a nickname, in small letters and without the spaces
   * around it. The empty text takes the nickname away, and with it the names
   * of the view links of the owner. Raises `NicknameError` when the nickname
   * breaks the rule of a public name or another owner has it.
   */
  setNickname(ownerId: Id, nickname: string): Promise<void>;
  /** The login a token proves. Null when the login is unknown or ended. */
  heldLogin(token: string): Promise<HeldLoginDTO | null>;
  logout(token: string): Promise<void>;
}

/** The login of the app at the save service. */
export interface LoginServiceProtocol {
  /** The same object until the login changes. */
  state(): LoginStateDTO;
  subscribe(listener: () => void): () => void;
  /**
   * Creates an owner with a new passkey that has `label`, and logs them in.
   * Gives the recovery codes, or null when the person cancels. Rejects with
   * `TooManyRequestsError` or `PasskeyError`.
   */
  create(label: string): Promise<string[] | null>;
  /** Rejects with `TooManyRequestsError` or `PasskeyError`. */
  login(): Promise<void>;
  /** Logs in with a recovery code. Rejects with `RecoveryCodeError`. */
  recover(code: string): Promise<void>;
  logout(): Promise<void>;
  access(): Promise<OwnerAccessDTO>;
  /**
   * False when the person cancels. Rejects with `PasskeyError`. When the save service refuses
   * a stale login, this method, `removePasskey` and `newCodes` ask for a passkey, log in again
   * and try once more. They reject with `StaleLoginError` when the person closes that prompt,
   * with `PasskeyError` when the passkey of another owner answers it, and with
   * `TooManyRequestsError` when the address started too many passkey prompts.
   */
  addPasskey(label: string): Promise<boolean>;
  labelPasskey(id: string, label: string): Promise<void>;
  /** Rejects with `LastPasskeyError`. */
  removePasskey(id: string): Promise<void>;
  newCodes(): Promise<string[]>;
  endOtherLogins(): Promise<void>;
  /** The empty text takes the nickname away. Rejects with `NicknameError`. */
  setNickname(nickname: string): Promise<void>;
}
