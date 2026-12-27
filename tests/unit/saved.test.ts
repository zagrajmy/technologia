import { expect, it, vi } from "vitest";

import { SavedLibraryService } from "../../src/mills/saved";
import {
  InvalidFileError,
  SaveLimitError,
  StaleCopyError,
  type FilePortProtocol,
  type LibraryFileDTO,
  type SaveOutcome,
  type SavedLibraryStoreProtocol,
} from "../../src/pacts";

const FILE: LibraryFileDTO = { version: 1, categories: {}, labels: {} };
const CONTENT = JSON.stringify(FILE);
const MEGABYTE = 1024 * 1024;

function setupSaved(outcome: SaveOutcome = "saved") {
  const store = {
    list: vi.fn<SavedLibraryStoreProtocol["list"]>(async () => []),
    save: vi.fn<SavedLibraryStoreProtocol["save"]>(async () => outcome),
    load: vi.fn<SavedLibraryStoreProtocol["load"]>(async () => null),
    delete: vi.fn<SavedLibraryStoreProtocol["delete"]>(async () => {}),
  };
  const files = { parse: vi.fn<FilePortProtocol["parse"]>(() => FILE) };
  return { service: new SavedLibraryService(store, files), store, files };
}

it("lists the saved libraries of the owner", async () => {
  const { service, store } = setupSaved();
  const listed = [{ id: "lib1", name: "Mine", revision: "r1" }];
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
