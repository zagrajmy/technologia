import { expect, it } from "vitest";

import { buildShareLink, buildViewLink, parseLink } from "../../src/gates/web/react/sharelink";

const ticket = { lib: "lib-1", room: "room-1", key: "k&=y" };

it("reads back the ticket it wrote", () => {
  const link = buildShareLink("https://example.test/app/", ticket);
  expect(parseLink(new URL(link).hash)).toEqual({ kind: "join", ticket });
});

it("reads back the token of a view link", () => {
  const link = buildViewLink("https://example.test/app/", "to/k en");
  expect(link).toBe("https://example.test/app/#view/to%2Fk%20en");
  expect(parseLink(new URL(link).hash)).toEqual({ kind: "viewLink", token: "to/k en" });
});

it("reads the address of the example library", () => {
  expect(parseLink("#demo")).toEqual({ kind: "demo" });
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
  expect(parseLink(hash)).toBeNull();
});

it.each(["#view/%", "#view/%E0%A4%A", "#view/%zz"])(
  "finds no link in the hash %j, which does not decode",
  (hash) => {
    expect(parseLink(hash)).toBeNull();
  },
);
