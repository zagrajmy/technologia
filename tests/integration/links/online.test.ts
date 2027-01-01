import { beforeEach, expect, it, vi } from "vitest";

import { HttpOwnerGateway } from "../../../src/links/login/http";
import { HttpSavedLibraries } from "../../../src/links/online/http";
import { InvalidFileError, type LibraryFileDTO } from "../../../src/pacts/library";
import { NotLoggedInError } from "../../../src/pacts/owners";
import {
  NotNameableError,
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  ViewLinkNameError,
} from "../../../src/pacts/saved";
import { Device } from "../passkeys";
import { startService } from "../service";

const FILE: LibraryFileDTO = {
  version: 1,
  theme: { preset: "night", grid: false },
  themes: {},
  categories: {
    c1: {
      name: "Magic",
      pinned: true,
      nodes: { a: { name: "Spark", description: "", x: 0, y: 0, labels: { l1: true } } },
      edges: {},
    },
  },
  labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
};

let service: Awaited<ReturnType<typeof startService>>;
let request: ReturnType<typeof vi.fn<typeof fetch>>;
let saved: HttpSavedLibraries;

/** Creates an owner. The browser of the test stays logged in as that owner. */
async function signUp(): Promise<void> {
  const device = new Device();
  await new HttpOwnerGateway(service.request, {
    create: async ({ optionsJSON }) => device.create(optionsJSON),
    login: async ({ optionsJSON }) => device.login(optionsJSON),
  }).create("");
}

beforeEach(async () => {
  service = await startService();
  request = vi.fn<typeof fetch>(service.request);
  saved = new HttpSavedLibraries(request);
  await signUp();
});

it("saves a library and loads it back", async () => {
  expect(await saved.list()).toEqual([]);
  const revision = await saved.save("lib 1/2", "Mine & yours", null, FILE);
  expect(revision).toMatch(/^[\da-f-]{36}$/);
  expect(await saved.list()).toEqual([
    { id: "lib 1/2", name: "Mine & yours", revision, viewToken: null, viewName: null },
  ]);
  expect(await saved.load("lib 1/2")).toEqual({
    id: "lib 1/2",
    name: "Mine & yours",
    revision,
    file: FILE,
  });
});

it("sends a library as JSON, and what the device saw in the address", async () => {
  const first = await saved.save("lib 1/2", "Mine & yours", null, FILE);
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib%201%2F2?name=Mine+%26+yours", {
    method: "PUT",
    body: JSON.stringify(FILE),
    headers: { "Content-Type": "application/json" },
  });
  await saved.save("lib 1/2", "Mine", first, FILE);
  expect(request).toHaveBeenLastCalledWith(`/api/libraries/lib%201%2F2?name=Mine&seen=${first}`, {
    method: "PUT",
    body: JSON.stringify(FILE),
    headers: { "Content-Type": "application/json" },
  });
  await saved.list();
  expect(request).toHaveBeenLastCalledWith("/api/libraries", { method: "GET" });
  await saved.load("lib 1/2");
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib%201%2F2", { method: "GET" });
  await saved.delete("lib 1/2");
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib%201%2F2", { method: "DELETE" });
});

it("saves over the copy it saw, and is refused after another device saved", async () => {
  const first = await saved.save("lib", "Mine", null, FILE);
  const second = await saved.save("lib", "Mine", first, { ...FILE, labels: {} });
  expect(second).not.toBe(first);

  const refusal = saved.save("lib", "Mine", first, FILE);
  await expect(refusal).rejects.toThrow(
    new StaleCopyError("The saved copy changed on another device. Save again to see the changes."),
  );
  await expect(refusal).rejects.toBeInstanceOf(StaleCopyError);
  expect((await saved.load("lib"))?.file.labels).toEqual({});
});

it("deletes a saved library, and loads nothing of it then", async () => {
  await saved.save("lib", "Mine", null, FILE);
  await saved.delete("lib");
  expect(await saved.load("lib")).toBeNull();
  expect(await saved.list()).toEqual([]);
});

it("keeps the libraries of another owner out of reach", async () => {
  await saved.save("lib", "Mine", null, FILE);
  await signUp();
  expect(await saved.list()).toEqual([]);
  expect(await saved.load("lib")).toBeNull();
  await saved.delete("lib");
  expect(await saved.save("lib", "Theirs", null, FILE)).toBeTypeOf("string");
});

it.each([
  ["a list", () => saved.list()],
  ["a load", () => saved.load("lib")],
  ["a save", () => saved.save("lib", "Mine", null, FILE)],
  ["a delete", () => saved.delete("lib")],
  ["a view link", () => saved.openViewLink("lib")],
  ["the end of a view link", () => saved.closeViewLink("lib")],
])("refuses %s of a browser that is not logged in", async (_, ask) => {
  await service.request("/api/session", { method: "DELETE" });
  const refusal = ask();
  await expect(refusal).rejects.toThrow(new NotLoggedInError("Log in to continue."));
  await expect(refusal).rejects.toBeInstanceOf(NotLoggedInError);
});

it("shows a saved library through its view link to a browser that is not logged in", async () => {
  await saved.save("lib 1/2", "Mine", null, FILE);
  const token = await saved.openViewLink("lib 1/2");
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib%201%2F2/view", { method: "PUT" });
  expect(await saved.list()).toEqual([expect.objectContaining({ viewToken: token })]);

  await service.request("/api/session", { method: "DELETE" });
  expect(await saved.loadViewed({ kind: "viewLink", token })).toEqual({
    name: "Mine",
    file: FILE,
    curator: null,
  });
  expect(request).toHaveBeenLastCalledWith(`/api/views/${token}`, { method: "GET" });
  expect(await saved.loadViewed({ kind: "viewLink", token: "a/b" })).toBeNull();
  expect(request).toHaveBeenLastCalledWith("/api/views/a%2Fb", { method: "GET" });
});

it("names a view link and shows the library by the nickname and the name with no login", async () => {
  await saved.save("lib 1/2", "Mine", null, FILE);
  await saved.openViewLink("lib 1/2");
  await service.request("/api/owner/nickname?nickname=calm-otter-7", { method: "PUT" });
  await service.letName("calm-otter-7");
  await saved.nameViewLink("lib 1/2", "Magic-Trees");
  expect(request).toHaveBeenLastCalledWith(
    "/api/libraries/lib%201%2F2/view/name?name=Magic-Trees",
    {
      method: "PUT",
    },
  );
  expect(await saved.list()).toEqual([expect.objectContaining({ viewName: "magic-trees" })]);

  await service.request("/api/session", { method: "DELETE" });
  expect(
    await saved.loadViewed({
      kind: "namedViewLink",
      nickname: "calm-otter-7",
      name: "magic-trees",
    }),
  ).toEqual({
    name: "Mine",
    file: FILE,
    curator: "calm-otter-7",
  });
  expect(request).toHaveBeenLastCalledWith("/api/views/calm-otter-7/magic-trees", {
    method: "GET",
  });
  expect(
    await saved.loadViewed({ kind: "namedViewLink", nickname: "a/b", name: "c d" }),
  ).toBeNull();
  expect(request).toHaveBeenLastCalledWith("/api/views/a%2Fb/c%20d", { method: "GET" });
});

it("tells why the service refuses the name of a view link, and takes a name away", async () => {
  await saved.save("lib", "Mine", null, FILE);
  await saved.openViewLink("lib");
  const refusal = saved.nameViewLink("lib", "a & b");
  await expect(refusal).rejects.toThrow(/^A name has 3 to 40 characters/);
  await expect(refusal).rejects.toBeInstanceOf(ViewLinkNameError);
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib/view/name?name=a+%26+b", {
    method: "PUT",
  });
  const unable = saved.nameViewLink("lib", "magic");
  await expect(unable).rejects.toThrow(/^This view link cannot take a name/);
  await expect(unable).rejects.toBeInstanceOf(NotNameableError);

  await service.request("/api/owner/nickname?nickname=calm-otter-7", { method: "PUT" });
  await service.letName("calm-otter-7");
  await saved.nameViewLink("lib", "magic");
  expect(await saved.list()).toEqual([expect.objectContaining({ viewName: "magic" })]);
  await saved.nameViewLink("lib", "");
  expect(await saved.list()).toEqual([expect.objectContaining({ viewName: null })]);
  expect(
    await saved.loadViewed({ kind: "namedViewLink", nickname: "calm-otter-7", name: "magic" }),
  ).toBeNull();
});

it("shows nothing through a view link that the owner turned off", async () => {
  await saved.save("lib", "Mine", null, FILE);
  const token = await saved.openViewLink("lib");
  await saved.closeViewLink("lib");
  expect(request).toHaveBeenLastCalledWith("/api/libraries/lib/view", { method: "DELETE" });
  expect(await saved.loadViewed({ kind: "viewLink", token })).toBeNull();
  expect(await saved.list()).toEqual([
    expect.objectContaining({ viewToken: null, viewName: null }),
  ]);
});

it.each([
  ["a view link", () => saved.openViewLink("gone")],
  ["the end of a view link", () => saved.closeViewLink("gone")],
  ["a name of a view link", () => saved.nameViewLink("gone", "magic")],
])("refuses %s for a library that is not saved", async (_, ask) => {
  const refusal = ask();
  await expect(refusal).rejects.toThrow(
    new NotSavedError("This library is no longer saved online."),
  );
  await expect(refusal).rejects.toBeInstanceOf(NotSavedError);
});

it("refuses a library that is not an export file", async () => {
  const refusal = saved.save("lib", "Mine", null, { ...FILE, version: 2 as 1 });
  await expect(refusal).rejects.toThrow(
    new InvalidFileError("The file is not a Technologia export."),
  );
  await expect(refusal).rejects.toBeInstanceOf(InvalidFileError);
  expect(await saved.list()).toEqual([]);
});

it("keeps nothing of a library that the file format does not name", async () => {
  await saved.save("lib", "Mine", null, { ...FILE, extra: "x".repeat(100) } as LibraryFileDTO);
  expect(await saved.load("lib")).toEqual(expect.objectContaining({ file: FILE }));
});

it("refuses a library above one megabyte", async () => {
  const label = { name: "x".repeat(1024 * 1024), sign: "", colour: "" };
  const refusal = saved.save("lib", "Mine", null, { ...FILE, labels: { big: label } });
  await expect(refusal).rejects.toThrow(
    new SaveLimitError("This library is too large for the save service."),
  );
  await expect(refusal).rejects.toBeInstanceOf(SaveLimitError);
});

it("fails on an answer that is not the one it asked for", async () => {
  const odd = new HttpSavedLibraries(async () => Response.json({ libraries: [{ id: 1 }] }));
  await expect(odd.list()).rejects.toThrow(/expected string/);
  await expect(odd.save("lib", "Mine", null, FILE)).rejects.toThrow(/expected string/);
  await expect(odd.load("lib")).rejects.toThrow(/expected string/);
  await expect(odd.openViewLink("lib")).rejects.toThrow(/expected string/);
  await expect(odd.loadViewed({ kind: "viewLink", token: "token" })).rejects.toThrow(
    /expected string/,
  );
});

it("asks the browser when it is given no other way to send", async () => {
  const asked = vi.fn<typeof fetch>(async () => Response.json({ libraries: [] }));
  vi.stubGlobal("fetch", asked);
  try {
    expect(await new HttpSavedLibraries().list()).toEqual([]);
    expect(asked).toHaveBeenCalledExactlyOnceWith("/api/libraries", { method: "GET" });
  } finally {
    vi.unstubAllGlobals();
  }
});
