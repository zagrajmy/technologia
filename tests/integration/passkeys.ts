import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

import { isoCBOR } from "@simplewebauthn/server/helpers";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

export const ORIGIN = "https://tech.example";
export const HOST = "tech.example";

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_NEW_PASSKEY = 0x40;

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest();

/** One passkey on a device, which answers the prompts as a browser does. */
export class Device {
  readonly #key = generateKeyPairSync("ec", { namedCurve: "P-256" });
  readonly #id: Buffer;
  origin = ORIGIN;
  host = HOST;
  /** A device that does not verify its user answers without the flag. */
  verifiesUser = true;
  /** How many times the passkey signed. */
  counter = 0;
  /** A self-made statement about the new passkey. A device sends none when it is not asked. */
  statement: { fmt: string; attStmt: Map<string, number | Uint8Array> } = {
    fmt: "none",
    attStmt: new Map(),
  };

  constructor(idBytes = 16) {
    this.#id = randomBytes(idBytes);
  }

  get credentialId(): string {
    return this.#id.toString("base64url");
  }

  /** Signs `data` as the passkey does. */
  sign(data: Uint8Array): Uint8Array {
    return new Uint8Array(sign("sha256", data, this.#key.privateKey));
  }

  create(options: { challenge: string }): RegistrationResponseJSON {
    const { x, y } = this.#key.publicKey.export({ format: "jwk" });
    const publicKey = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(x ?? "", "base64url"))],
        [-3, new Uint8Array(Buffer.from(y ?? "", "base64url"))],
      ]),
    );
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.#id.length);
    const authenticatorData = Buffer.concat([
      this.#head(HAS_NEW_PASSKEY),
      Buffer.alloc(16),
      idLength,
      this.#id,
      publicKey,
    ]);
    const attestation = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, number | Uint8Array>>([
        ["fmt", this.statement.fmt],
        ["attStmt", this.statement.attStmt],
        ["authData", new Uint8Array(authenticatorData)],
      ]),
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      response: {
        clientDataJSON: this.#clientData("webauthn.create", options.challenge),
        attestationObject: Buffer.from(attestation).toString("base64url"),
      },
      clientExtensionResults: {},
    };
  }

  login(options: { challenge: string }): AuthenticationResponseJSON {
    this.counter += 1;
    const authenticatorData = this.#head(0);
    const clientDataJSON = this.#clientData("webauthn.get", options.challenge);
    const signed = Buffer.concat([
      authenticatorData,
      sha256(Buffer.from(clientDataJSON, "base64url")),
    ]);
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      response: {
        clientDataJSON,
        authenticatorData: authenticatorData.toString("base64url"),
        signature: Buffer.from(this.sign(signed)).toString("base64url"),
      },
      clientExtensionResults: {},
    };
  }

  /** The hash of the host, the flags and the counter, which start every answer of a device. */
  #head(flags: number): Buffer {
    const head = Buffer.alloc(5);
    head.writeUInt8(USER_PRESENT | (this.verifiesUser ? USER_VERIFIED : 0) | flags);
    head.writeUInt32BE(this.counter, 1);
    return Buffer.concat([sha256(Buffer.from(this.host)), head]);
  }

  #clientData(type: string, challenge: string): string {
    const clientData = { type, challenge, origin: this.origin, crossOrigin: false };
    return Buffer.from(JSON.stringify(clientData)).toString("base64url");
  }
}
