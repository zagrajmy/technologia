import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import * as z from "zod";

import { type Id } from "../../pacts/common";
import {
  PasskeyError,
  type PasskeyClaimDTO,
  type PasskeyDTO,
  type PasskeyPortProtocol,
  type PasskeyPromptDTO,
} from "../../pacts/owners";

const credential = { id: z.string(), rawId: z.string(), type: z.literal("public-key") };
const creationSchema = z.object({
  ...credential,
  response: z.object({ clientDataJSON: z.string(), attestationObject: z.string() }),
});
const loginSchema = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: z.string(),
    authenticatorData: z.string(),
    signature: z.string(),
    userHandle: z.string().optional(),
  }),
});
/** A passkey id and a challenge are base64url. The store looks both up, and PostgreSQL fails on a NUL character. */
const base64url = z.string().regex(/^[\w-]+$/);
const claimSchema = z.object({
  id: base64url,
  response: z.object({ clientDataJSON: z.string() }),
});
const clientDataSchema = z.object({ challenge: base64url });

/** A passkey id takes at most 1023 bytes, so 1364 letters of base64url. PostgreSQL cannot index a much longer one. */
const PASSKEY_ID_LETTERS = 1364;

const invalid = (error: unknown) =>
  new PasskeyError("The passkey response is not valid.", { cause: error });

/** Runs a check that throws on a bad response, and names every failure a `PasskeyError`. */
async function checked<Result>(check: () => Result | Promise<Result>): Promise<Result> {
  try {
    return await check();
  } catch (error) {
    throw invalid(error);
  }
}

/** `checked` for a check that does not wait. */
function checkedSync<Result>(check: () => Result): Result {
  try {
    return check();
  } catch (error) {
    throw invalid(error);
  }
}

export class SimpleWebAuthnPasskeys implements PasskeyPortProtocol {
  readonly #name: string;
  readonly #origin: string;
  /** A passkey is bound to this host name, so it stops working when the host name of the app changes. */
  readonly #host: string;

  /** `origin` is the address of the app page, such as `https://example.org`. */
  constructor(name: string, origin: string) {
    this.#name = name;
    this.#origin = origin;
    this.#host = new URL(origin).hostname;
  }

  async creationPrompt(ownerId: Id, label: string, exclude: string[]): Promise<PasskeyPromptDTO> {
    const options = await generateRegistrationOptions({
      rpName: this.#name,
      rpID: this.#host,
      userName: label,
      userDisplayName: label,
      userID: new TextEncoder().encode(ownerId),
      attestationType: "none",
      // A device makes one passkey for an owner, and a second one would replace the first.
      excludeCredentials: exclude.map((id) => ({ id })),
      // The login names no owner, so the passkey itself must hold the owner.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    return { options, challenge: options.challenge };
  }

  async loginPrompt(): Promise<PasskeyPromptDTO> {
    const options = await generateAuthenticationOptions({
      rpID: this.#host,
      userVerification: "required",
    });
    return { options, challenge: options.challenge };
  }

  claim(response: unknown): PasskeyClaimDTO {
    return checkedSync(() => {
      const { id, response: signed } = claimSchema.parse(response);
      const clientData = JSON.parse(isoBase64URL.toUTF8String(signed.clientDataJSON));
      return { challenge: clientDataSchema.parse(clientData).challenge, credentialId: id };
    });
  }

  verifyCreation(
    response: unknown,
    challenge: string,
  ): Promise<Omit<PasskeyDTO, "ownerId" | "label">> {
    return checked(async () => {
      const { registrationInfo } = await verifyRegistrationResponse({
        response: { ...creationSchema.parse(response), clientExtensionResults: {} },
        expectedChallenge: challenge,
        expectedOrigin: this.#origin,
        expectedRPID: this.#host,
      });
      if (!registrationInfo) throw new Error("The response is not verified.");
      const { id, publicKey, counter } = registrationInfo.credential;
      if (id.length > PASSKEY_ID_LETTERS) throw new Error("The passkey id is too long.");
      return { credentialId: id, publicKey: isoBase64URL.fromBuffer(publicKey), counter };
    });
  }

  verifyLogin(response: unknown, challenge: string, passkey: PasskeyDTO): Promise<number> {
    return checked(async () => {
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response: { ...loginSchema.parse(response), clientExtensionResults: {} },
        expectedChallenge: challenge,
        expectedOrigin: this.#origin,
        expectedRPID: this.#host,
        credential: {
          id: passkey.credentialId,
          publicKey: isoBase64URL.toBuffer(passkey.publicKey),
          counter: passkey.counter,
        },
      });
      if (!verified) throw new Error("The response is not verified.");
      return authenticationInfo.newCounter;
    });
  }
}
