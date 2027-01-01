import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import * as z from "zod";

import { TooManyRequestsError } from "../../pacts/common";
import {
  LastPasskeyError,
  NicknameError,
  PasskeyError,
  RecoveryCodeError,
  StaleLoginError,
  type OwnerAccessDTO,
  type OwnerDTO,
  type OwnerGatewayProtocol,
  type SignUpDTO,
} from "../../pacts/owners";
import { saveService, type Call, type Refusals } from "../service/http";

/** The two passkey prompts of the browser. */
export interface PasskeyPromptsProtocol {
  create: typeof startRegistration;
  login: typeof startAuthentication;
}

type Options<Prompt extends keyof PasskeyPromptsProtocol> = Parameters<
  PasskeyPromptsProtocol[Prompt]
>[0]["optionsJSON"];

const sessionSchema = z.object({ owner: z.object({ id: z.string() }).nullable() });
const loggedInSchema = z.object({ owner: z.object({ id: z.string() }) });
const codesSchema = z.object({ codes: z.array(z.string()) });
const signUpSchema = loggedInSchema.extend(codesSchema.shape);
const accessSchema = z.object({
  // JSON holds a date as text.
  passkeys: z.array(z.object({ id: z.string(), created: z.coerce.date(), label: z.string() })),
  codes: z.number(),
  nickname: z.string().nullable(),
  namesViewLinks: z.boolean(),
});
// The browser checks the options itself, so they pass through unread.
const createOptionsSchema = z.custom<Options<"create">>();
const loginOptionsSchema = z.custom<Options<"login">>();

const REFUSALS: Refusals = {
  401: PasskeyError,
  403: StaleLoginError,
  409: LastPasskeyError,
  422: NicknameError,
  429: TooManyRequestsError,
};

/** The label for a passkey, as the end of an address. */
const labelled = (label: string): string => `?${new URLSearchParams({ label })}`;

/** Null when the person closed the prompt or let it run out, which the browser reports the same way. */
async function answered<Answer>(prompt: Promise<Answer>): Promise<Answer | null> {
  try {
    return await prompt;
  } catch (error) {
    if (error instanceof Error && error.name === "NotAllowedError") return null;
    throw error;
  }
}

export class HttpOwnerGateway implements OwnerGatewayProtocol {
  readonly #call: Call;
  /** The login with a recovery code refuses for its own reason. */
  readonly #callWithCode: Call;
  readonly #prompts: PasskeyPromptsProtocol;

  constructor(
    request: typeof fetch = (...call) => fetch(...call),
    prompts: PasskeyPromptsProtocol = { create: startRegistration, login: startAuthentication },
  ) {
    this.#call = saveService(request, REFUSALS);
    this.#callWithCode = saveService(request, { 401: RecoveryCodeError });
    this.#prompts = prompts;
  }

  async current(): Promise<OwnerDTO | null> {
    return sessionSchema.parse(await this.#call("GET", "/api/session")).owner;
  }

  async create(label: string): Promise<SignUpDTO | null> {
    const optionsJSON = createOptionsSchema.parse(await this.#call("POST", "/api/owners/options"));
    const response = await answered(this.#prompts.create({ optionsJSON }));
    if (!response) return null;
    return signUpSchema.parse(await this.#call("POST", `/api/owners${labelled(label)}`, response));
  }

  async login(): Promise<OwnerDTO | null> {
    const optionsJSON = loginOptionsSchema.parse(await this.#call("POST", "/api/session/options"));
    const response = await answered(this.#prompts.login({ optionsJSON }));
    if (!response) return null;
    return loggedInSchema.parse(await this.#call("POST", "/api/session", response)).owner;
  }

  async recover(code: string): Promise<OwnerDTO> {
    const answer = await this.#callWithCode("POST", "/api/session/code", { code });
    return loggedInSchema.parse(answer).owner;
  }

  async logout(): Promise<void> {
    await this.#call("DELETE", "/api/session");
  }

  async access(): Promise<OwnerAccessDTO> {
    return accessSchema.parse(await this.#call("GET", "/api/owner"));
  }

  async addPasskey(label: string): Promise<boolean> {
    const optionsJSON = createOptionsSchema.parse(
      await this.#call("POST", "/api/owner/passkeys/options"),
    );
    const response = await answered(this.#prompts.create({ optionsJSON }));
    if (!response) return false;
    await this.#call("POST", `/api/owner/passkeys${labelled(label)}`, response);
    return true;
  }

  async labelPasskey(id: string, label: string): Promise<void> {
    await this.#call("PUT", `/api/owner/passkeys/${encodeURIComponent(id)}${labelled(label)}`);
  }

  async removePasskey(id: string): Promise<void> {
    await this.#call("DELETE", `/api/owner/passkeys/${encodeURIComponent(id)}`);
  }

  async newCodes(): Promise<string[]> {
    return codesSchema.parse(await this.#call("POST", "/api/owner/codes")).codes;
  }

  async endOtherLogins(): Promise<void> {
    await this.#call("DELETE", "/api/owner/logins");
  }

  async setNickname(nickname: string): Promise<void> {
    const query = new URLSearchParams({ nickname });
    await this.#call("PUT", `/api/owner/nickname?${query}`);
  }
}
