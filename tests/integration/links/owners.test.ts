import { PGlite } from "@electric-sql/pglite";
import { beforeEach, expect, it } from "vitest";

import { PostgresOwnerStore } from "../../../src/links/owners/postgres";
import { type CreationLimitDTO, type PasskeyDTO } from "../../../src/pacts/owners";

const OWNER = "0d4b5d0e-6b6c-4a39-9d5e-0a3f0a1b2c3d";
const OTHER_OWNER = "7a0c2f8e-1f52-4a64-8f0b-5e6d7c8b9a10";
const NOON = new Date("2026-12-22T12:00:00Z");
const SECOND = 1000;
const later = (ms: number) => new Date(NOON.getTime() + ms);

const passkey = (credentialId: string, ownerId = OWNER): PasskeyDTO => ({
  credentialId,
  ownerId,
  publicKey: `key-of-${credentialId}`,
  counter: 0,
  label: "",
});

// One database for the file: a new one takes seconds to start. The wait
// happens here, outside the time limit of a test.
const database = new PGlite();
await database.waitReady;
let store: PostgresOwnerStore;

/** A limit that no creation here reaches. */
const ROOMY: CreationLimitDTO = { since: new Date(0), owners: 1000 };

/** Creates an owner under that limit. */
const create = (owner: PasskeyDTO, address: string, now: Date, codeHashes: string[]) =>
  store.createOwner(owner, address, now, codeHashes, ROOMY);

beforeEach(async () => {
  store = await PostgresOwnerStore.open(database);
  await database.query("truncate owners, challenges, owner_creations cascade");
});

it("keeps what it holds when it opens again", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  const again = await PostgresOwnerStore.open(database);
  expect(await again.passkey("a")).toEqual(passkey("a"));
});

it("gives a challenge once, with the owner it creates", async () => {
  await store.saveChallenge("create", OWNER, later(SECOND));
  await store.saveChallenge("login", null, later(SECOND));
  expect(await store.takeChallenge("create", NOON)).toEqual({ ownerId: OWNER });
  expect(await store.takeChallenge("create", NOON)).toBeNull();
  expect(await store.takeChallenge("login", NOON)).toEqual({ ownerId: null });
  expect(await store.takeChallenge("unknown", NOON)).toBeNull();
});

it("gives no challenge at the moment it ends", async () => {
  await store.saveChallenge("create", OWNER, later(SECOND));
  expect(await store.takeChallenge("create", later(SECOND))).toBeNull();
  expect(await store.takeChallenge("create", later(SECOND - 1))).toEqual({ ownerId: OWNER });
});

it("forgets the challenges that ended and keeps the others", async () => {
  await store.saveChallenge("ended", OWNER, NOON);
  await store.saveChallenge("open", OWNER, later(1));
  await store.prune(NOON, NOON);
  const { rows } = await database.query("select challenge from challenges");
  expect(rows).toEqual([{ challenge: "open" }]);
});

it("forgets the logins that ended and keeps the others", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await store.saveLogin("ended", OWNER, NOON);
  await store.saveLogin("open", OWNER, later(1));
  await store.prune(NOON, NOON);
  const { rows } = await database.query("select token_hash from logins");
  expect(rows).toEqual([{ token_hash: "open" }]);
});

it("forgets the creations before the given time and keeps the others", async () => {
  await create(passkey("a"), "203.0.113.1", later(-1), []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.2", NOON, []);
  await store.prune(NOON, NOON);
  const { rows } = await database.query("select address from owner_creations");
  expect(rows).toEqual([{ address: "203.0.113.2" }]);
});

it("counts the owners one address created from a time on", async () => {
  await create(passkey("a"), "203.0.113.1", later(-1), []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await create(passkey("c", crypto.randomUUID()), "203.0.113.2", NOON, []);
  expect(await store.creationsSince("203.0.113.1", later(-1))).toBe(2);
  expect(await store.creationsSince("203.0.113.1", NOON)).toBe(1);
  expect(await store.creationsSince("203.0.113.1", later(1))).toBe(0);
  expect(await store.creationsSince("203.0.113.3", later(-1))).toBe(0);
});

it("saves no owner for an address at its limit, and counts from the given time on", async () => {
  await create(passkey("a"), "203.0.113.1", later(-1), []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  const third = passkey("c", crypto.randomUUID());

  expect(
    await store.createOwner(third, "203.0.113.1", NOON, ["one"], { since: later(-1), owners: 2 }),
  ).toBe("too-many");
  expect(await store.passkey("c")).toBeNull();
  expect(await store.countCodes(third.ownerId)).toBe(0);
  expect(await store.creationsSince("203.0.113.1", later(-1))).toBe(2);
  expect((await database.query("select id from owners")).rows).toHaveLength(2);

  // An older creation does not count, and neither does another address.
  expect(await store.createOwner(third, "203.0.113.1", NOON, [], { since: NOON, owners: 2 })).toBe(
    "created",
  );
  const fourth = passkey("d", crypto.randomUUID());
  expect(
    await store.createOwner(fourth, "203.0.113.2", NOON, [], { since: later(-1), owners: 2 }),
  ).toBe("created");
});

it("saves an owner with the passkey", async () => {
  await create({ ...passkey("a"), counter: 7 }, "203.0.113.1", NOON, []);
  expect(await store.passkey("a")).toEqual({ ...passkey("a"), counter: 7 });
  expect(await store.passkey("b")).toBeNull();
  const { rows } = await database.query("select id, created_at from owners");
  expect(rows).toEqual([{ id: OWNER, created_at: NOON }]);
});

it("saves the recovery codes of a new owner with the owner", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, ["one", "two"]);
  expect(await store.countCodes(OWNER)).toBe(2);
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBe(OWNER);
});

it("saves no owner and counts no creation when the passkey has an owner already", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, ["one"]);
  expect(await create(passkey("a", OTHER_OWNER), "203.0.113.1", NOON, ["two"])).toBe("taken");
  expect(await store.spendCode("two", "login-two", later(SECOND))).toBeNull();
  expect(await store.passkey("a")).toEqual(passkey("a"));
  expect(await store.creationsSince("203.0.113.1", NOON)).toBe(1);
  expect((await database.query("select id from owners")).rows).toEqual([{ id: OWNER }]);
});

it("raises on a creation that fails for another reason than a taken passkey", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await expect(create(passkey("b"), "203.0.113.1", NOON, [])).rejects.toThrow(/owners_pkey/);
});

it("saves the counter of one passkey", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.saveCounter("a", 4_000_000_000);
  expect(await store.passkey("a")).toEqual({ ...passkey("a"), counter: 4_000_000_000 });
  expect(await store.passkey("b")).toEqual(passkey("b", OTHER_OWNER));
});

it("keeps the higher counter when a lower one arrives later", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await store.saveCounter("a", 7);
  await store.saveCounter("a", 5);
  expect((await store.passkey("a"))?.counter).toBe(7);
});

it("gives the owner of a login until the login ends", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await store.saveLogin("hash", OWNER, later(SECOND));
  expect(await store.loginOwner("hash", later(SECOND - 1))).toBe(OWNER);
  expect(await store.loginOwner("hash", later(SECOND))).toBeNull();
  expect(await store.loginOwner("unknown", NOON)).toBeNull();
});

it("deletes one login", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await store.saveLogin("first", OWNER, later(SECOND));
  await store.saveLogin("second", OWNER, later(SECOND));
  await store.deleteLogin("first");
  expect(await store.loginOwner("first", NOON)).toBeNull();
  expect(await store.loginOwner("second", NOON)).toBe(OWNER);
});

it("keeps the day a passkey was made, and lists the passkeys of one owner from the oldest", async () => {
  await create(passkey("b"), "203.0.113.1", later(SECOND), []);
  await create(passkey("other", OTHER_OWNER), "203.0.113.1", NOON, []);
  expect(await store.addPasskey(passkey("c"), later(2 * SECOND))).toBe("added");
  await store.addPasskey(passkey("a"), later(2 * SECOND));
  expect(await store.passkeys(OWNER)).toEqual([
    { id: "b", created: later(SECOND), label: "" },
    { id: "a", created: later(2 * SECOND), label: "" },
    { id: "c", created: later(2 * SECOND), label: "" },
  ]);
  expect(await store.passkey("c")).toEqual(passkey("c"));
  expect(await store.passkeys("11111111-1111-4111-8111-111111111111")).toEqual([]);
});

it("adds no passkey that an owner has already, and none for an owner it does not hold", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  expect(await store.addPasskey(passkey("a"), NOON)).toBe("taken");
  await expect(store.addPasskey(passkey("b", OTHER_OWNER), NOON)).rejects.toThrow(/foreign key/);
});

it("gives a passkey from before the column the day its owner signed up", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", later(SECOND), []);
  await database.query("alter table passkeys drop column created_at");
  const again = await PostgresOwnerStore.open(database);
  expect(await again.passkeys(OWNER)).toEqual([{ id: "a", created: NOON, label: "" }]);
  expect(await again.passkeys(OTHER_OWNER)).toEqual([
    { id: "b", created: later(SECOND), label: "" },
  ]);
  await again.addPasskey(passkey("c"), later(2 * SECOND));
  expect((await again.passkeys(OWNER)).at(-1)).toEqual({
    id: "c",
    created: later(2 * SECOND),
    label: "",
  });
});

it("keeps the label a passkey is saved with, and changes the label of one passkey of one owner", async () => {
  await create({ ...passkey("a"), label: "Phone" }, "203.0.113.1", NOON, []);
  await create(passkey("other", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.addPasskey({ ...passkey("b"), label: "Laptop" }, later(SECOND));
  expect(await store.passkey("a")).toEqual({ ...passkey("a"), label: "Phone" });
  const labels = async (ownerId: string) =>
    (await store.passkeys(ownerId)).map(({ label }) => label);
  expect(await labels(OWNER)).toEqual(["Phone", "Laptop"]);

  await store.labelPasskey(OWNER, "b", "Key");
  await store.labelPasskey(OWNER, "other", "Stolen");
  await store.labelPasskey(OTHER_OWNER, "a", "Stolen");
  await store.labelPasskey(OWNER, "unknown", "Stolen");
  expect(await labels(OWNER)).toEqual(["Phone", "Key"]);
  expect(await labels(OTHER_OWNER)).toEqual([""]);
  await store.labelPasskey(OWNER, "b", "");
  expect(await labels(OWNER)).toEqual(["Phone", ""]);
});

it("gives a passkey from before the label column the empty label", async () => {
  await create({ ...passkey("a"), label: "Phone" }, "203.0.113.1", NOON, []);
  await database.query("alter table passkeys drop column label");
  const again = await PostgresOwnerStore.open(database);
  expect(await again.passkeys(OWNER)).toEqual([{ id: "a", created: NOON, label: "" }]);
});

it("deletes a passkey of an owner who has another one, and never the last", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("other", OTHER_OWNER), "203.0.113.1", NOON, []);
  expect(await store.deletePasskey(OWNER, "a")).toBe("last");
  await store.addPasskey(passkey("b"), NOON);
  expect(await store.deletePasskey(OWNER, "other")).toBe("absent");
  expect(await store.deletePasskey(OTHER_OWNER, "a")).toBe("absent");
  expect(await store.deletePasskey(OWNER, "unknown")).toBe("absent");
  expect(await store.deletePasskey(OWNER, "a")).toBe("removed");
  expect(await store.deletePasskey(OWNER, "a")).toBe("absent");
  expect(await store.deletePasskey(OWNER, "b")).toBe("last");
  expect(await store.passkeys(OWNER)).toEqual([{ id: "b", created: NOON, label: "" }]);
  expect(await store.passkeys(OTHER_OWNER)).toHaveLength(1);
});

it("gives the owner of a recovery code once", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.replaceCodes(OWNER, ["one", "two"]);
  await store.replaceCodes(OTHER_OWNER, ["three"]);
  expect(await store.countCodes(OWNER)).toBe(2);
  expect(await store.spendCode("three", "login-three", later(SECOND))).toBe(OTHER_OWNER);
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBe(OWNER);
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBeNull();
  expect(await store.spendCode("unknown", "login-unknown", later(SECOND))).toBeNull();
  expect(await store.countCodes(OWNER)).toBe(1);
  expect(await store.countCodes(OTHER_OWNER)).toBe(0);
});

it("puts a new set of recovery codes in place of the old set of one owner", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.replaceCodes(OWNER, ["one", "two"]);
  await store.replaceCodes(OTHER_OWNER, ["three"]);
  await store.replaceCodes(OWNER, ["four", "five", "six"]);
  expect(await store.countCodes(OWNER)).toBe(3);
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBeNull();
  expect(await store.spendCode("four", "login-four", later(SECOND))).toBe(OWNER);
  expect(await store.spendCode("three", "login-three", later(SECOND))).toBe(OTHER_OWNER);
});

it("keeps the old set when a code of the new set belongs to another owner", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.replaceCodes(OWNER, ["one"]);
  await store.replaceCodes(OTHER_OWNER, ["three"]);
  await expect(store.replaceCodes(OWNER, ["four", "three"])).rejects.toThrow(/duplicate key/);
  expect(await store.spendCode("four", "login-four", later(SECOND))).toBeNull();
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBe(OWNER);
});

it("saves a login with the recovery code that it spends, and none for a code it does not hold", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, ["one"]);
  expect(await store.spendCode("unknown", "login-unknown", later(SECOND))).toBeNull();
  expect(await store.loginOwner("login-unknown", NOON)).toBeNull();
  expect(await store.spendCode("one", "login-one", later(SECOND))).toBe(OWNER);
  expect(await store.loginOwner("login-one", NOON)).toBe(OWNER);
  expect(await store.countCodes(OWNER)).toBe(0);
});

it("keeps the recovery code when the login cannot be saved", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, ["one"]);
  await store.saveLogin("taken", OWNER, later(SECOND));
  await expect(store.spendCode("one", "taken", later(SECOND))).rejects.toThrow(/duplicate key/);
  expect(await store.countCodes(OWNER)).toBe(1);
});

const nicknameOf = async (ownerId: string) => (await store.profile(ownerId)).nickname;
const mayName = async (ownerId: string) => (await store.profile(ownerId)).namesViewLinks;

it("keeps the nickname of one owner, and takes it away", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  expect(await nicknameOf(OWNER)).toBeNull();
  expect(await store.setNickname(OWNER, "calm-otter-7")).toBe(true);
  expect(await nicknameOf(OWNER)).toBe("calm-otter-7");
  expect(await nicknameOf(OTHER_OWNER)).toBeNull();
  expect(await store.setNickname(OWNER, null)).toBe(true);
  expect(await nicknameOf(OWNER)).toBeNull();
});

it("gives no nickname for an owner it does not hold", async () => {
  expect(await nicknameOf(OWNER)).toBeNull();
});

it("refuses the nickname that another owner has, and frees a nickname that its owner left", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  await store.setNickname(OWNER, "calm-otter-7");
  expect(await store.setNickname(OTHER_OWNER, "calm-otter-7")).toBe(false);
  expect(await nicknameOf(OTHER_OWNER)).toBeNull();
  expect(await store.setNickname(OWNER, "calm-otter-7")).toBe(true);

  await store.setNickname(OWNER, "bold-heron-12");
  expect(await store.setNickname(OTHER_OWNER, "calm-otter-7")).toBe(true);
  expect(await store.setNickname(OTHER_OWNER, null)).toBe(true);
  expect(await store.setNickname(OWNER, null)).toBe(true);
});

it("fails on an error of the database that is no taken nickname", async () => {
  await expect(store.setNickname("not-a-uuid", "calm-otter-7")).rejects.toThrow(/uuid/);
});

it("lets no owner name view links until the database says so", async () => {
  await create(passkey("a"), "203.0.113.1", NOON, []);
  await create(passkey("b", OTHER_OWNER), "203.0.113.1", NOON, []);
  expect(await mayName(OWNER)).toBe(false);
  await store.setNickname(OWNER, "calm-otter-7");
  await database.query("update owners set names_view_links = true where nickname = 'calm-otter-7'");
  expect(await mayName(OWNER)).toBe(true);
  expect(await mayName(OTHER_OWNER)).toBe(false);
});

it("lets an owner that it does not hold name no view links", async () => {
  expect(await mayName(OWNER)).toBe(false);
});
