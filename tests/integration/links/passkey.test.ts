import { expect, it } from "vitest";

import { SimpleWebAuthnPasskeys } from "../../../src/links/passkey/simplewebauthn";
import { PasskeyError } from "../../../src/pacts/owners";
import { Device, HOST, ORIGIN } from "../passkeys";

const OWNER = "0d4b5d0e-6b6c-4a39-9d5e-0a3f0a1b2c3d";
const passkeys = new SimpleWebAuthnPasskeys("Technologia", ORIGIN);

/** A device with a passkey that the port accepted, and the passkey as a store keeps it. */
async function created() {
  const device = new Device();
  const { challenge } = await passkeys.creationPrompt(OWNER, "label", []);
  const passkey = await passkeys.verifyCreation(device.create({ challenge }), challenge);
  return { device, passkey: { ...passkey, ownerId: OWNER, label: "" } };
}

/** What `check` throws. */
async function refusal(check: () => unknown): Promise<unknown> {
  try {
    await check();
  } catch (error) {
    return error;
  }
  return null;
}

/** The answer of the port to a new passkey with an id of `idBytes` bytes. */
const verifyIdOf = (idBytes: number) =>
  passkeys.verifyCreation(new Device(idBytes).create({ challenge: "abc" }), "abc");

const isRefusal = (error: unknown) =>
  error instanceof PasskeyError &&
  error.message === "The passkey response is not valid." &&
  error.cause instanceof Error;

it("asks for a passkey that holds the owner and verifies the person", async () => {
  const { options, challenge } = await passkeys.creationPrompt(OWNER, "Technologia 2026-12-22", []);
  expect(options).toMatchObject({
    challenge,
    rp: { name: "Technologia", id: HOST },
    user: {
      id: Buffer.from(OWNER).toString("base64url"),
      name: "Technologia 2026-12-22",
      displayName: "Technologia 2026-12-22",
    },
    attestation: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: [],
  });
  expect(challenge).not.toBe("");
});

it("asks for no passkey from a device that holds one the owner has", async () => {
  const { options } = await passkeys.creationPrompt(OWNER, "label", ["YWJj", "ZGVm"]);
  expect(options).toMatchObject({
    excludeCredentials: [
      { id: "YWJj", type: "public-key" },
      { id: "ZGVm", type: "public-key" },
    ],
  });
});

it("asks each time with a new challenge", async () => {
  const first = await passkeys.creationPrompt(OWNER, "label", []);
  const second = await passkeys.creationPrompt(OWNER, "label", []);
  expect(first.challenge).not.toBe(second.challenge);
  expect((await passkeys.loginPrompt()).challenge).not.toBe(
    (await passkeys.loginPrompt()).challenge,
  );
});

it("asks for a login with any passkey of the host", async () => {
  const { options, challenge } = await passkeys.loginPrompt();
  expect(options).toMatchObject({ challenge, rpId: HOST, userVerification: "required" });
});

it("reads the challenge and the passkey a response names", () => {
  const device = new Device();
  const claim = { challenge: "abc", credentialId: device.credentialId };
  expect(passkeys.claim(device.create({ challenge: "abc" }))).toEqual(claim);
  expect(passkeys.claim(device.login({ challenge: "abc" }))).toEqual(claim);
});

it.each([
  ["nothing", null],
  ["no passkey name", { response: { clientDataJSON: "e30" } }],
  ["no client data", { id: "a", response: {} }],
  ["client data that is not JSON", { id: "a", response: { clientDataJSON: "eA" } }],
  ["client data with no challenge", { id: "a", response: { clientDataJSON: "e30" } }],
  [
    "a passkey name that is not base64url",
    { ...new Device().login({ challenge: "abc" }), id: "a\0" },
  ],
  ["a challenge that is not base64url", new Device().login({ challenge: "a\0" })],
  ["an empty challenge", new Device().login({ challenge: "" })],
])("refuses to read a response with %s", async (_, response) => {
  expect(await refusal(() => passkeys.claim(response))).toSatisfy(isRefusal);
});

it("accepts a new passkey that answers the challenge", async () => {
  const { device, passkey } = await created();
  expect(passkey).toEqual({
    credentialId: device.credentialId,
    ownerId: OWNER,
    publicKey: expect.stringMatching(/^[\w-]{20,}$/),
    counter: 0,
    label: "",
  });
});

it("accepts a new passkey whose id is 1023 bytes, and refuses one of 1024", async () => {
  expect((await verifyIdOf(1023)).credentialId).toHaveLength(1364);
  const tooLong = await refusal(() => verifyIdOf(1024));
  expect(tooLong).toSatisfy(isRefusal);
  expect(tooLong).toHaveProperty("cause.message", "The passkey id is too long.");
});

it("refuses a new passkey that answers another challenge", async () => {
  const response = new Device().create({ challenge: "abc" });
  expect(await refusal(() => passkeys.verifyCreation(response, "abd"))).toSatisfy(isRefusal);
});

it("refuses a new passkey made for another site", async () => {
  const elsewhere = new Device();
  elsewhere.origin = "https://evil.example";
  const response = elsewhere.create({ challenge: "abc" });
  expect(await refusal(() => passkeys.verifyCreation(response, "abc"))).toSatisfy(isRefusal);

  const otherHost = new Device();
  otherHost.host = "evil.example";
  expect(
    await refusal(() => passkeys.verifyCreation(otherHost.create({ challenge: "abc" }), "abc")),
  ).toSatisfy(isRefusal);
});

it("refuses a new passkey from a device that did not verify the person", async () => {
  const device = new Device();
  device.verifiesUser = false;
  expect(
    await refusal(() => passkeys.verifyCreation(device.create({ challenge: "abc" }), "abc")),
  ).toSatisfy(isRefusal);
});

it("refuses a new passkey whose own statement about it is false", async () => {
  const device = new Device();
  device.statement = {
    fmt: "packed",
    attStmt: new Map<string, number | Uint8Array>([
      ["alg", -7],
      ["sig", device.sign(Buffer.from("something else"))],
    ]),
  };
  const error = await refusal(() =>
    passkeys.verifyCreation(device.create({ challenge: "abc" }), "abc"),
  );
  expect(error).toSatisfy(isRefusal);
  expect(error).toHaveProperty("cause.message", "The response is not verified.");
});

it.each([
  ["nothing", null],
  ["another type", { type: "password" }],
  ["no statement", { response: { clientDataJSON: "e30" } }],
])("refuses a new passkey response with %s", async (_, change) => {
  const response = change && { ...new Device().create({ challenge: "abc" }), ...change };
  expect(await refusal(() => passkeys.verifyCreation(response, "abc"))).toSatisfy(isRefusal);
});

it("accepts a login that the passkey signed, and gives its new counter", async () => {
  const { device, passkey } = await created();
  const { challenge } = await passkeys.loginPrompt();
  expect(await passkeys.verifyLogin(device.login({ challenge }), challenge, passkey)).toBe(1);
  expect(
    await passkeys.verifyLogin(device.login({ challenge }), challenge, { ...passkey, counter: 1 }),
  ).toBe(2);
});

it("refuses a login that answers another challenge", async () => {
  const { device, passkey } = await created();
  expect(
    await refusal(() => passkeys.verifyLogin(device.login({ challenge: "abc" }), "abd", passkey)),
  ).toSatisfy(isRefusal);
});

it("refuses a login that another passkey signed", async () => {
  const { passkey } = await created();
  const other = await created();
  const response = {
    ...other.device.login({ challenge: "abc" }),
    id: passkey.credentialId,
    rawId: passkey.credentialId,
  };
  const error = await refusal(() => passkeys.verifyLogin(response, "abc", passkey));
  expect(error).toSatisfy(isRefusal);
  expect(error).toHaveProperty("cause.message", "The response is not verified.");
});

it("refuses a login made for another site", async () => {
  const { device, passkey } = await created();
  device.origin = "https://evil.example";
  expect(
    await refusal(() => passkeys.verifyLogin(device.login({ challenge: "abc" }), "abc", passkey)),
  ).toSatisfy(isRefusal);
  device.origin = ORIGIN;
  device.host = "evil.example";
  expect(
    await refusal(() => passkeys.verifyLogin(device.login({ challenge: "abc" }), "abc", passkey)),
  ).toSatisfy(isRefusal);
});

it("refuses a login from a device that did not verify the person", async () => {
  const { device, passkey } = await created();
  device.verifiesUser = false;
  expect(
    await refusal(() => passkeys.verifyLogin(device.login({ challenge: "abc" }), "abc", passkey)),
  ).toSatisfy(isRefusal);
});

it("refuses a login whose counter is not above the stored one", async () => {
  const { device, passkey } = await created();
  const copy = { ...passkey, counter: 1 };
  expect(
    await refusal(() => passkeys.verifyLogin(device.login({ challenge: "abc" }), "abc", copy)),
  ).toSatisfy(isRefusal);
});

it.each([
  ["nothing", null],
  ["another type", { type: "password" }],
  ["no signature", { response: { clientDataJSON: "e30", authenticatorData: "e30" } }],
])("refuses a login response with %s", async (_, change) => {
  const { device, passkey } = await created();
  const response = change && { ...device.login({ challenge: "abc" }), ...change };
  expect(await refusal(() => passkeys.verifyLogin(response, "abc", passkey))).toSatisfy(isRefusal);
});
