import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import * as z from "zod";

import {
  PasskeyError,
  TooManyOwnersError,
  type OwnerDTO,
  type OwnerGatewayProtocol,
} from "../../pacts";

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
// The browser checks the options itself, so they pass through unread.
const createOptionsSchema = z.custom<Options<"create">>();
const loginOptionsSchema = z.custom<Options<"login">>();
const refusalSchema = z.object({ error: z.string() });

/** The error that stands for each status with which the save service refuses. */
export type Refusals = Record<number, new (message: string) => Error>;

const REFUSALS: Refusals = {
  401: PasskeyError,
  429: TooManyOwnersError,
};

/**
 * Asks the save service. Gives the JSON body of the answer, or null when it
 * has none. Throws the error that `refusals` names for the status of a refusal.
 */
export async function ask(
  request: typeof fetch,
  refusals: Refusals,
  method: string,
  path: string,
  body?: object,
): Promise<unknown> {
  const answer = await request(path, {
    method,
    ...(body && {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  });
  if (answer.ok) return answer.status === 204 ? null : answer.json();
  const refusal = refusalSchema.safeParse(await answer.json().catch(() => {}));
  const Refusal = refusals[answer.status] ?? Error;
  throw new Refusal(refusal.data?.error ?? `The save service answered ${answer.status}.`);
}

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
  readonly #request: typeof fetch;
  readonly #prompts: PasskeyPromptsProtocol;

  constructor(
    request: typeof fetch = (...call) => fetch(...call),
    prompts: PasskeyPromptsProtocol = { create: startRegistration, login: startAuthentication },
  ) {
    this.#request = request;
    this.#prompts = prompts;
  }

  async current(): Promise<OwnerDTO | null> {
    return sessionSchema.parse(await this.#call("GET", "/api/session")).owner;
  }

  async create(): Promise<OwnerDTO | null> {
    const optionsJSON = createOptionsSchema.parse(await this.#call("POST", "/api/owners/options"));
    const response = await answered(this.#prompts.create({ optionsJSON }));
    if (!response) return null;
    return loggedInSchema.parse(await this.#call("POST", "/api/owners", response)).owner;
  }

  async login(): Promise<OwnerDTO | null> {
    const optionsJSON = loginOptionsSchema.parse(await this.#call("POST", "/api/session/options"));
    const response = await answered(this.#prompts.login({ optionsJSON }));
    if (!response) return null;
    return loggedInSchema.parse(await this.#call("POST", "/api/session", response)).owner;
  }

  async logout(): Promise<void> {
    await this.#call("DELETE", "/api/session");
  }

  #call(method: string, path: string, body?: object): Promise<unknown> {
    return ask(this.#request, REFUSALS, method, path, body);
  }
}
