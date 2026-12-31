import { expect, it, vi } from "vitest";

import { SavedLibraryService } from "../../src/mills/saved";
import {
  InvalidFileError,
  type FilePortProtocol,
  type LibraryFileDTO,
} from "../../src/pacts/library";
import {
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewsError,
  type SaveOutcome,
  type SavedLibraryStoreProtocol,
} from "../../src/pacts/saved";

const FILE: LibraryFileDTO = { version: 1, categories: {}, labels: {} };
const CONTENT = JSON.stringify(FILE);
const MEGABYTE = 1024 * 1024;

function setupSaved(outcome: SaveOutcome = "saved") {
  const store = {
    list: vi.fn<SavedLibraryStoreProtocol["list"]>(async () => []),
    save: vi.fn<SavedLibraryStoreProtocol["save"]>(async () => outcome),
    load: vi.fn<SavedLibraryStoreProtocol["load"]>(async () => null),
    delete: vi.fn<SavedLibraryStoreProtocol["delete"]>(async () => {}),
    setView: vi.fn<SavedLibraryStoreProtocol["setView"]>(async () => true),
    viewed: vi.fn<SavedLibraryStoreProtocol["viewed"]>(async () => null),
  };
  const files = { parse: vi.fn<FilePortProtocol["parse"]>(() => FILE) };
  const clock = { now: new Date("2026-12-27T12:00:00Z") };
  return { service: new SavedLibraryService(store, files, () => clock.now), store, files, clock };
}

it("lists the saved libraries of the owner", async () => {
  const { service, store } = setupSaved();
  const listed = [{ id: "lib1", name: "Mine", revision: "r1", view: null }];
  store.list.mockResolvedValue(listed);
  expect(await service.list("owner")).toBe(listed);
  expect(store.list).toHaveBeenCalledExactlyOnceWith("owner");
});

it("stores the checked file under a new revision, in place of the copy the device saw", async () => {
  const { service, store, files } = setupSaved();
  const revision = await service.save("owner", "lib1", "Mine", "r1", '{ "raw": true }');
  expect(revision).toMatch(/^[\da-f-]{36}$/);
  expect(files.parse).toHaveBeenCalledExactlyOnceWith('{ "raw": true }');
  expect(store.save).toHaveBeenCalledExactlyOnceWith(
    "owner",
    { id: "lib1", name: "Mine", revision, content: CONTENT },
    "r1",
    { libraries: 100, bytes: 10 * MEGABYTE },
  );
});

it("gives each save a revision of its own", async () => {
  const { service } = setupSaved();
  const first = await service.save("owner", "lib1", "Mine", null, "{}");
  expect(await service.save("owner", "lib1", "Mine", first, "{}")).not.toBe(first);
});

it("stores nothing of a body that is not an export file", async () => {
  const { service, store, files } = setupSaved();
  files.parse.mockImplementation(() => {
    throw new InvalidFileError("The file is not JSON.");
  });
  await expect(service.save("owner", "lib1", "Mine", null, "x")).rejects.toThrow(InvalidFileError);
  expect(store.save).not.toHaveBeenCalled();
});

it("refuses a save when the store holds a copy that the device did not see", async () => {
  const { service } = setupSaved("stale");
  const refusal = service.save("owner", "lib1", "Mine", "old", "{}");
  await expect(refusal).rejects.toThrow(
    new StaleCopyError("The saved copy changed on another device. Save again to see the changes."),
  );
  await expect(refusal).rejects.toBeInstanceOf(StaleCopyError);
});

it("refuses a save past the hundred libraries of an owner", async () => {
  const { service } = setupSaved("too-many");
  const refusal = service.save("owner", "lib1", "Mine", null, "{}");
  await expect(refusal).rejects.toThrow(
    new SaveLimitError(
      "You keep 100 saved libraries, and that is the most. Delete one, then save again.",
    ),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
});

it("refuses a save past the ten megabytes of an owner", async () => {
  const { service } = setupSaved("too-large");
  const refusal = service.save("owner", "lib1", "Mine", null, "{}");
  await expect(refusal).rejects.toThrow(
    new SaveLimitError(
      "Your saved libraries can take 10 MB together. Delete one, then save again.",
    ),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
});

/** A file whose stored text takes `bytes` bytes. */
function fileOf(bytes: number): LibraryFileDTO {
  const empty = { ...FILE, labels: { l1: { name: "", sign: "", colour: "" } } };
  const rest = bytes - JSON.stringify(empty).length;
  // "é" takes two bytes, so only a count in bytes reaches the limit.
  const name = "é".repeat(Math.floor(rest / 2)) + "x".repeat(rest % 2);
  return { ...FILE, labels: { l1: { name, sign: "", colour: "" } } };
}

it("refuses a library whose stored text is over one megabyte", async () => {
  const { service, store, files } = setupSaved();
  files.parse.mockReturnValue(fileOf(MEGABYTE + 1));
  const refusal = service.save("owner", "lib1", "Mine", null, "{}");
  await expect(refusal).rejects.toThrow(
    new SaveLimitError("This library is too large for the save service."),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
  expect(store.save).not.toHaveBeenCalled();
});

it("stores a library of exactly one megabyte", async () => {
  const { service, store, files } = setupSaved();
  files.parse.mockReturnValue(fileOf(MEGABYTE));
  await service.save("owner", "lib1", "Mine", null, "{}");
  expect(store.save).toHaveBeenCalledOnce();
});

it("loads a saved library as a file", async () => {
  const { service, store, files } = setupSaved();
  store.load.mockResolvedValue({ id: "lib1", name: "Mine", revision: "r1", content: CONTENT });
  expect(await service.load("owner", "lib1")).toEqual({
    id: "lib1",
    name: "Mine",
    revision: "r1",
    file: FILE,
  });
  expect(store.load).toHaveBeenCalledExactlyOnceWith("owner", "lib1");
  expect(files.parse).toHaveBeenCalledExactlyOnceWith(CONTENT);
});

it("loads nothing when the store holds no such library", async () => {
  const { service, files } = setupSaved();
  expect(await service.load("owner", "gone")).toBeNull();
  expect(files.parse).not.toHaveBeenCalled();
});

it("deletes a saved library of the owner", async () => {
  const { service, store } = setupSaved();
  await service.delete("owner", "lib1");
  expect(store.delete).toHaveBeenCalledExactlyOnceWith("owner", "lib1");
});

/** As many views from one address as it may ask for in a minute. */
const fill = (service: SavedLibraryService) =>
  Promise.all(Array.from({ length: 60 }, () => service.view("203.0.113.1", "token")));

it("turns the view link on with a new token each time, and off with none", async () => {
  const { service, store } = setupSaved();
  const first = await service.openView("owner", "lib1");
  expect(first).toMatch(/^[\da-f-]{36}$/);
  expect(store.setView).toHaveBeenLastCalledWith("owner", "lib1", first);
  expect(await service.openView("owner", "lib1")).not.toBe(first);
  await service.closeView("owner", "lib1");
  expect(store.setView).toHaveBeenLastCalledWith("owner", "lib1", null);
});

it.each([
  ["a view link", (service: SavedLibraryService) => service.openView("owner", "gone")],
  ["the end of a view link", (service: SavedLibraryService) => service.closeView("owner", "gone")],
])("refuses %s for a library that is not saved", async (_, ask) => {
  const { service, store } = setupSaved();
  store.setView.mockResolvedValue(false);
  await expect(ask(service)).rejects.toThrow(
    new NotSavedError("This library is no longer saved online."),
  );
});

it("shows the library of a view link as a checked file, without its id or revision", async () => {
  const { service, store, files } = setupSaved();
  store.viewed.mockResolvedValue({ id: "lib1", name: "Mine", revision: "r1", content: "stored" });
  expect(await service.view("203.0.113.1", "token")).toEqual({ name: "Mine", file: FILE });
  expect(store.viewed).toHaveBeenCalledExactlyOnceWith("token");
  expect(files.parse).toHaveBeenCalledExactlyOnceWith("stored");
});

it("shows nothing for a token that no view link has", async () => {
  const { service, files } = setupSaved();
  expect(await service.view("203.0.113.1", "token")).toBeNull();
  expect(files.parse).not.toHaveBeenCalled();
});

it("answers 60 views of one address in a minute and refuses the next", async () => {
  const { service, store, clock } = setupSaved();
  await fill(service);
  // One millisecond before the minute ends.
  clock.now = new Date("2026-12-27T12:00:59.999Z");
  await expect(service.view("203.0.113.1", "token")).rejects.toThrow(
    new TooManyViewsError("Too many requests from your network. Try again in a minute."),
  );
  expect(store.viewed).toHaveBeenCalledTimes(60);
  expect(await service.view("203.0.113.2", "token")).toBeNull();
});

it("counts the views of an address again when the minute ends", async () => {
  const { service, clock } = setupSaved();
  await fill(service);
  clock.now = new Date("2026-12-27T12:01:00Z");
  await fill(service);
  await expect(service.view("203.0.113.1", "token")).rejects.toThrow(TooManyViewsError);
});

it("shows nothing for a token with a NUL character, and counts the request", async () => {
  const { service, store } = setupSaved();
  expect(await service.view("203.0.113.1", "a\0b")).toBeNull();
  expect(store.viewed).not.toHaveBeenCalled();
  await Promise.all(Array.from({ length: 59 }, () => service.view("203.0.113.1", "a\0b")));
  await expect(service.view("203.0.113.1", "a\0b")).rejects.toThrow(TooManyViewsError);
});

it("refuses to save a library whose id is longer than 200 letters", async () => {
  const { service, store } = setupSaved();
  await service.save("owner", "x".repeat(200), "Mine", null, "text");
  await expect(service.save("owner", "x".repeat(201), "Mine", null, "text")).rejects.toThrow(
    new SaveLimitError("The id of this library is too long for the save service."),
  );
  expect(store.save).toHaveBeenCalledOnce();
});
