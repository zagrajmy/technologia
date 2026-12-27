import { expect, it, vi } from "vitest";

import { SavedLibraryService } from "../../src/mills/saved";
import {
  InvalidFileError,
  SaveLimitError,
  StaleCopyError,
  type FilePortProtocol,
  type LibraryFileDTO,
  type SavedLibraryStoreProtocol,
} from "../../src/pacts";

const FILE: LibraryFileDTO = { version: 1, categories: {}, labels: {} };
const CONTENT = JSON.stringify(FILE);
const BYTES = new TextEncoder().encode(CONTENT).length;
const MEGABYTE = 1024 * 1024;

function setupSaved(others = { count: 0, bytes: 0 }) {
  const store = {
    list: vi.fn<SavedLibraryStoreProtocol["list"]>(async () => []),
    usage: vi.fn<SavedLibraryStoreProtocol["usage"]>(async () => others),
    save: vi.fn<SavedLibraryStoreProtocol["save"]>(async () => true),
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
  expect(store.usage).toHaveBeenCalledExactlyOnceWith("owner", "lib1");
  expect(store.save).toHaveBeenCalledExactlyOnceWith(
    "owner",
    { id: "lib1", name: "Mine", revision, content: CONTENT },
    "r1",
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
  const { service, store } = setupSaved();
  store.save.mockResolvedValue(false);
  const refusal = service.save("owner", "lib1", "Mine", "old", "{}");
  await expect(refusal).rejects.toThrow(
    new StaleCopyError("The saved copy changed on another device. Load it, then save again."),
  );
  await expect(refusal).rejects.toBeInstanceOf(StaleCopyError);
});

it("takes the hundredth library of an owner and refuses the next", async () => {
  const full = setupSaved({ count: 99, bytes: 0 });
  await expect(full.service.save("owner", "lib1", "Mine", null, "{}")).resolves.toBeTypeOf(
    "string",
  );

  const { service, store } = setupSaved({ count: 100, bytes: 0 });
  const refusal = service.save("owner", "lib1", "Mine", null, "{}");
  await expect(refusal).rejects.toThrow(
    new SaveLimitError(
      "You keep 100 saved libraries, and that is the most. Delete one, then save again.",
    ),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
  expect(store.save).not.toHaveBeenCalled();
});

it("fills the ten megabytes of an owner to the last byte and refuses one byte more", async () => {
  const fits = setupSaved({ count: 1, bytes: 10 * MEGABYTE - BYTES });
  await expect(fits.service.save("owner", "lib1", "Mine", null, "{}")).resolves.toBeTypeOf(
    "string",
  );

  const { service, store } = setupSaved({ count: 1, bytes: 10 * MEGABYTE - BYTES + 1 });
  const refusal = service.save("owner", "lib1", "Mine", null, "{}");
  await expect(refusal).rejects.toThrow(
    new SaveLimitError(
      "Your saved libraries can take 10 MB together. Delete one, then save again.",
    ),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
  expect(store.save).not.toHaveBeenCalled();
});

it("counts the bytes of a library, not its characters", async () => {
  const { service, files } = setupSaved({ count: 1, bytes: 10 * MEGABYTE - BYTES - 1 });
  // One character that takes two bytes.
  files.parse.mockReturnValue({ ...FILE, labels: { é: { name: "", sign: "", colour: "" } } });
  await expect(service.save("owner", "lib1", "Mine", null, "{}")).rejects.toThrow(SaveLimitError);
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
