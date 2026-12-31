import { PGlite } from "@electric-sql/pglite";
import { beforeEach, expect, it } from "vitest";

import type { CreationLimitDTO } from "../../../src/pacts/owners";
import type { SaveLimitsDTO, StoredLibraryDTO } from "../../../src/pacts/saved";

import { PostgresOwnerStore } from "../../../src/links/owners/postgres";
import { PostgresSavedLibraryStore } from "../../../src/links/saved/postgres";

const OWNER = "0d4b5d0e-6b6c-4a39-9d5e-0a3f0a1b2c3d";
const OTHER_OWNER = "7a0c2f8e-1f52-4a64-8f0b-5e6d7c8b9a10";
const NOON = new Date("2026-12-27T12:00:00Z");

const copy = (id: string, revision: string, content = "{}", name = id): StoredLibraryDTO => ({
  id,
  name,
  revision,
  content,
});

const ROOMY: SaveLimitsDTO = { libraries: 100, bytes: 1_000_000 };
const SIGN_UPS: CreationLimitDTO = { since: NOON, owners: 5 };

// One database for the file: a new one takes seconds to start. The wait
// happens here, outside the time limit of a test.
const database = new PGlite();
await database.waitReady;
let store: PostgresSavedLibraryStore;

const put = (owner: string, library: StoredLibraryDTO, seen: string | null, limits = ROOMY) =>
  store.save(owner, library, seen, limits);

beforeEach(async () => {
  const owners = await PostgresOwnerStore.open(database);
  store = await PostgresSavedLibraryStore.open(database);
  await database.query("truncate owners, challenges, owner_creations cascade");
  const passkey = { publicKey: "key", counter: 0, label: "" };
  await owners.createOwner(
    { ...passkey, credentialId: "a", ownerId: OWNER },
    "203.0.113.1",
    NOON,
    [],
    SIGN_UPS,
  );
  await owners.createOwner(
    { ...passkey, credentialId: "b", ownerId: OTHER_OWNER },
    "203.0.113.1",
    NOON,
    [],
    SIGN_UPS,
  );
});

it("keeps what it holds when it opens again", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  const again = await PostgresSavedLibraryStore.open(database);
  expect(await again.load(OWNER, "lib")).toEqual(copy("lib", "r1"));
});

it("stores a first copy whatever the device saw", async () => {
  expect(await put(OWNER, copy("new", "r1"), null)).toBe("saved");
  expect(await put(OWNER, copy("deleted-elsewhere", "r1"), "r0")).toBe("saved");
  expect(await store.load(OWNER, "deleted-elsewhere")).toEqual(copy("deleted-elsewhere", "r1"));
});

it("puts a copy in place of the one the device saw", async () => {
  await put(OWNER, copy("lib", "r1", '{"a":1}', "Old"), null);
  expect(await put(OWNER, copy("lib", "r2", '{"a":2}', "New"), "r1")).toBe("saved");
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r2", '{"a":2}', "New"));
});

it("keeps the stored copy when the device saw another one, or none", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  await put(OWNER, copy("lib", "r2"), "r1");
  expect(await put(OWNER, copy("lib", "r3"), "r1")).toBe("stale");
  expect(await put(OWNER, copy("lib", "r3"), null)).toBe("stale");
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r2"));
});

it("keeps the libraries of two owners apart, also under one id", async () => {
  await put(OWNER, copy("lib", "r1", '{"mine":1}'), null);
  expect(await put(OTHER_OWNER, copy("lib", "r9", '{"theirs":1}'), null)).toBe("saved");
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r1", '{"mine":1}'));
  expect(await store.load(OTHER_OWNER, "lib")).toEqual(copy("lib", "r9", '{"theirs":1}'));
  expect(await store.list(OTHER_OWNER)).toEqual([
    { id: "lib", name: "lib", revision: "r9", viewToken: null },
  ]);

  await store.delete(OTHER_OWNER, "lib");
  expect(await store.load(OTHER_OWNER, "lib")).toBeNull();
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r1", '{"mine":1}'));
});

it("lists the libraries of an owner in name order, without their content", async () => {
  expect(await store.list(OWNER)).toEqual([]);
  await put(OWNER, copy("2", "r2", "{}", "Beta"), null);
  await put(OWNER, copy("3", "r3", "{}", "Alpha"), null);
  await put(OWNER, copy("1", "r1", "{}", "Beta"), null);
  expect(await store.list(OWNER)).toEqual([
    { id: "3", name: "Alpha", revision: "r3", viewToken: null },
    { id: "1", name: "Beta", revision: "r1", viewToken: null },
    { id: "2", name: "Beta", revision: "r2", viewToken: null },
  ]);
});

it("finds a library by the token of its view link, until the link is turned off", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  expect(await store.viewed("token")).toBeNull();
  expect(await store.setViewToken(OWNER, "lib", "token")).toBe(true);
  expect(await store.list(OWNER)).toEqual([
    { id: "lib", name: "lib", revision: "r1", viewToken: "token" },
  ]);
  expect(await store.viewed("token")).toEqual({ ...copy("lib", "r1"), curator: null });
  expect(await store.viewed("other")).toBeNull();
  expect(await store.setViewToken(OWNER, "lib", null)).toBe(true);
  expect(await store.viewed("token")).toBeNull();
});

it("gives the nickname of the owner as the curator of a view link", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  await put(OTHER_OWNER, copy("lib", "r1"), null);
  await store.setViewToken(OWNER, "lib", "token");
  await store.setViewToken(OTHER_OWNER, "lib", "other-token");
  await database.query("update owners set nickname = 'calm-otter-7' where id = $1", [OWNER]);
  expect(await store.viewed("token")).toEqual({ ...copy("lib", "r1"), curator: "calm-otter-7" });
  expect(await store.viewed("other-token")).toEqual({ ...copy("lib", "r1"), curator: null });
});

it("gives null for a token with a NUL character", async () => {
  expect(await store.viewed("a\0b")).toBeNull();
});

it("shows the last saved copy through a view link", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  await store.setViewToken(OWNER, "lib", "token");
  await put(OWNER, copy("lib", "r2", '{"new":true}', "Renamed"), "r1");
  expect(await store.viewed("token")).toEqual({
    ...copy("lib", "r2", '{"new":true}', "Renamed"),
    curator: null,
  });
});

it("sets a view link only for a library of the owner", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  expect(await store.setViewToken(OTHER_OWNER, "lib", "token")).toBe(false);
  expect(await store.setViewToken(OWNER, "gone", "token")).toBe(false);
  expect(await store.viewed("token")).toBeNull();
});

it("ends the view link of a library that is deleted", async () => {
  await put(OWNER, copy("lib", "r1"), null);
  await store.setViewToken(OWNER, "lib", "token");
  await store.delete(OWNER, "lib");
  expect(await store.viewed("token")).toBeNull();
});

it("takes a library up to the number the owner may keep and refuses the next", async () => {
  const limits = { ...ROOMY, libraries: 2 };
  expect(await put(OWNER, copy("a", "r1"), null, limits)).toBe("saved");
  expect(await put(OWNER, copy("b", "r1"), null, limits)).toBe("saved");
  expect(await put(OWNER, copy("c", "r1"), null, limits)).toBe("too-many");
  expect(await put(OWNER, copy("a", "r2"), "r1", limits)).toBe("saved");
  expect(await put(OTHER_OWNER, copy("c", "r1"), null, limits)).toBe("saved");
  expect(await store.load(OWNER, "c")).toBeNull();
});

it("fills the bytes of an owner to the last one and refuses one more", async () => {
  const limits = { ...ROOMY, bytes: 7 };
  expect(await put(OWNER, copy("a", "r1", "12345"), null, limits)).toBe("saved");
  // One character that takes two bytes.
  expect(await put(OWNER, copy("b", "r1", "é"), null, limits)).toBe("saved");
  expect(await put(OWNER, copy("c", "r1", "é"), null, limits)).toBe("too-large");
  expect(await put(OWNER, copy("b", "r2", "12"), "r1", limits)).toBe("saved");
  expect(await put(OWNER, copy("b", "r3", "123"), "r2", limits)).toBe("too-large");
  expect(await put(OTHER_OWNER, copy("a", "r1", "1234567"), null, limits)).toBe("saved");
});

it("keeps the limits when saves of one owner arrive together", async () => {
  const limits = { ...ROOMY, libraries: 3 };
  const outcomes = await Promise.all(
    ["a", "b", "c", "d", "e"].map((id) => put(OWNER, copy(id, "r1"), null, limits)),
  );
  expect(outcomes.filter((outcome) => outcome === "saved")).toHaveLength(3);
  expect(outcomes.filter((outcome) => outcome === "too-many")).toHaveLength(2);
  expect(await store.list(OWNER)).toHaveLength(3);
});

it("deletes only the library that is named", async () => {
  await put(OWNER, copy("a", "r1"), null);
  await put(OWNER, copy("b", "r1"), null);
  await store.delete(OWNER, "a");
  await store.delete(OWNER, "gone");
  expect(await store.list(OWNER)).toEqual([
    { id: "b", name: "b", revision: "r1", viewToken: null },
  ]);
});

it("forgets the libraries of an owner that is deleted", async () => {
  await put(OWNER, copy("a", "r1"), null);
  await database.query("delete from owners where id = $1", [OWNER]);
  expect(await store.list(OWNER)).toEqual([]);
});
