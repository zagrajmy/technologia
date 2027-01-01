import { expect, it, vi } from "vitest";

import { clearLink } from "../../src/gates/web/react/address";
import {
  buildNamedViewLink,
  buildShareLink,
  buildViewLink,
  parseLink,
  parseNamedViewLink,
} from "../../src/gates/web/react/sharelink";

const ticket = { lib: "lib-1", room: "room-1", key: "k&=y" };
const inHash = (hash: string) => parseLink({ hash, pathname: "/" });

it("reads back the ticket it wrote", () => {
  const link = buildShareLink("https://example.test/app/", ticket);
  expect(inHash(new URL(link).hash)).toEqual({ kind: "join", ticket });
});

it("reads back the token of a view link", () => {
  const link = buildViewLink("https://example.test/app/", "to/k en");
  expect(link).toBe("https://example.test/app/#view/to%2Fk%20en");
  expect(inHash(new URL(link).hash)).toEqual({
    kind: "view",
    link: { kind: "viewLink", token: "to/k en" },
  });
});

it("reads the address of the example library", () => {
  expect(inHash("#demo")).toEqual({ kind: "demo" });
});

it.each([
  "",
  "#",
  "#join?lib=a&room=b",
  "#other?lib=a&room=b&key=c",
  "#view/",
  "#view",
  "#other#view/token",
  "#demo/",
  "#demonstration",
])("finds no link in the hash %j", (hash) => {
  expect(inHash(hash)).toBeNull();
});

it.each(["#view/%", "#view/%E0%A4%A", "#view/%zz"])(
  "finds no link in the hash %j, which does not decode",
  (hash) => {
    expect(inHash(hash)).toBeNull();
  },
);

it("reads back the nickname and the name of a named view link", () => {
  const link = buildNamedViewLink("https://example.test", "calm-otter-7", "magic-trees");
  expect(link).toBe("https://example.test/l/calm-otter-7/magic-trees");
  expect(parseNamedViewLink(new URL(link).pathname)).toEqual({
    kind: "namedViewLink",
    nickname: "calm-otter-7",
    name: "magic-trees",
  });
});

it("reads a named view link in capital letters and with a slash at its end", () => {
  expect(parseNamedViewLink("/l/Calm-Otter-7/Magic/")).toEqual({
    kind: "namedViewLink",
    nickname: "calm-otter-7",
    name: "magic",
  });
});

it.each([
  "/",
  "/l",
  "/l/",
  "/l/calm-otter-7",
  "/l/calm-otter-7/",
  "/l//magic",
  "/l/a/b/c",
  "/x/a/b",
  "/app/l/a/b",
  "/l/a%20b/c",
  "/l/a/b.html",
])("finds no named view link in the path %j", (pathname) => {
  expect(parseNamedViewLink(pathname)).toBeNull();
});

it("takes the link in the hash before the one in the path", () => {
  const pathname = "/l/calm-otter-7/magic";
  expect(parseLink({ hash: "#view/token", pathname })).toEqual({
    kind: "view",
    link: { kind: "viewLink", token: "token" },
  });
  expect(parseLink({ hash: "#demo", pathname })).toEqual({ kind: "demo" });
  expect(parseLink({ hash: "#other", pathname })).toEqual({
    kind: "view",
    link: { kind: "namedViewLink", nickname: "calm-otter-7", name: "magic" },
  });
});

it.each([
  ["", "/"],
  ["#other", "/"],
  ["#view/token", "/l/calm-otter-7/magic"],
  ["#demo", "/l/calm-otter-7/magic"],
])("leaves a named view link with the hash %j for the path %s", (hash, left) => {
  const replaceState = vi.fn<History["replaceState"]>();
  vi.stubGlobal("location", { hash, pathname: "/l/calm-otter-7/magic", search: "" });
  vi.stubGlobal("history", { replaceState });
  clearLink();
  expect(replaceState).toHaveBeenCalledWith(null, "", left);
  vi.unstubAllGlobals();
});
