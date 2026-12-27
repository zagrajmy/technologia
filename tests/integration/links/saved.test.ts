import { PGlite } from "@electric-sql/pglite";
import { beforeEach, expect, it } from "vitest";

import type { StoredLibraryDTO } from "../../../src/pacts";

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

// One database for the file: a new one takes seconds to start. The wait
// happens here, outside the time limit of a test.
const database = new PGlite();
await database.waitReady;
let store: PostgresSavedLibraryStore;

beforeEach(async () => {
  const owners = await PostgresOwnerStore.open(database);
  store = await PostgresSavedLibraryStore.open(database);
  await database.query("truncate owners, challenges, owner_creations cascade");
  const passkey = { publicKey: "key", counter: 0 };
  await owners.createOwner({ ...passkey, credentialId: "a", ownerId: OWNER }, "203.0.113.1", NOON);
  await owners.createOwner(
    { ...passkey, credentialId: "b", ownerId: OTHER_OWNER },
    "203.0.113.1",
    NOON,
  );
});

it("keeps what it holds when it opens again", async () => {
  await store.save(OWNER, copy("lib", "r1"), null);
  const again = await PostgresSavedLibraryStore.open(database);
  expect(await again.load(OWNER, "lib")).toEqual(copy("lib", "r1"));
});

it("stores a first copy whatever the device saw", async () => {
  expect(await store.save(OWNER, copy("new", "r1"), null)).toBe(true);
  expect(await store.save(OWNER, copy("deleted-elsewhere", "r1"), "r0")).toBe(true);
  expect(await store.load(OWNER, "deleted-elsewhere")).toEqual(copy("deleted-elsewhere", "r1"));
});

it("puts a copy in place of the one the device saw", async () => {
  await store.save(OWNER, copy("lib", "r1", '{"a":1}', "Old"), null);
  expect(await store.save(OWNER, copy("lib", "r2", '{"a":2}', "New"), "r1")).toBe(true);
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r2", '{"a":2}', "New"));
});

it("keeps the stored copy when the device saw another one, or none", async () => {
  await store.save(OWNER, copy("lib", "r1"), null);
  await store.save(OWNER, copy("lib", "r2"), "r1");
  expect(await store.save(OWNER, copy("lib", "r3"), "r1")).toBe(false);
  expect(await store.save(OWNER, copy("lib", "r3"), null)).toBe(false);
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r2"));
});

it("keeps the libraries of two owners apart, also under one id", async () => {
  await store.save(OWNER, copy("lib", "r1", '{"mine":1}'), null);
  expect(await store.save(OTHER_OWNER, copy("lib", "r9", '{"theirs":1}'), null)).toBe(true);
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r1", '{"mine":1}'));
  expect(await store.load(OTHER_OWNER, "lib")).toEqual(copy("lib", "r9", '{"theirs":1}'));
  expect(await store.list(OTHER_OWNER)).toEqual([{ id: "lib", name: "lib", revision: "r9" }]);

  await store.delete(OTHER_OWNER, "lib");
  expect(await store.load(OTHER_OWNER, "lib")).toBeNull();
  expect(await store.load(OWNER, "lib")).toEqual(copy("lib", "r1", '{"mine":1}'));
});

it("lists the libraries of an owner in name order, without their content", async () => {
  expect(await store.list(OWNER)).toEqual([]);
  await store.save(OWNER, copy("2", "r2", "{}", "Beta"), null);
  await store.save(OWNER, copy("3", "r3", "{}", "Alpha"), null);
  await store.save(OWNER, copy("1", "r1", "{}", "Beta"), null);
  expect(await store.list(OWNER)).toEqual([
    { id: "3", name: "Alpha", revision: "r3" },
    { id: "1", name: "Beta", revision: "r1" },
    { id: "2", name: "Beta", revision: "r2" },
  ]);
});

it("counts the libraries and the bytes of an owner, without one library", async () => {
  expect(await store.usage(OWNER, "none")).toEqual({ count: 0, bytes: 0 });
  await store.save(OWNER, copy("a", "r1", "12345"), null);
  // One character that takes two bytes.
  await store.save(OWNER, copy("b", "r1", "é"), null);
  await store.save(OTHER_OWNER, copy("c", "r1", "1234567"), null);
  expect(await store.usage(OWNER, "none")).toEqual({ count: 2, bytes: 7 });
  expect(await store.usage(OWNER, "a")).toEqual({ count: 1, bytes: 2 });
});

it("deletes only the library that is named", async () => {
  await store.save(OWNER, copy("a", "r1"), null);
  await store.save(OWNER, copy("b", "r1"), null);
  await store.delete(OWNER, "a");
  await store.delete(OWNER, "gone");
  expect(await store.list(OWNER)).toEqual([{ id: "b", name: "b", revision: "r1" }]);
});

it("forgets the libraries of an owner that is deleted", async () => {
  await store.save(OWNER, copy("a", "r1"), null);
  await database.query("delete from owners where id = $1", [OWNER]);
  expect(await store.list(OWNER)).toEqual([]);
});
