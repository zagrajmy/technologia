import { expect, it } from "vitest";

import {
  buildShareLink,
  buildViewLink,
  parseShareHash,
  parseViewHash,
} from "../../src/gates/web/react/sharelink";

const ticket = { lib: "lib-1", room: "room-1", key: "k&=y" };

it("reads back the ticket it wrote", () => {
  const link = buildShareLink("https://example.test/app/", ticket);
  expect(parseShareHash(new URL(link).hash)).toEqual(ticket);
});

it.each(["", "#", "#join?lib=a&room=b", "#other?lib=a&room=b&key=c"])(
  "rejects the hash %j",
  (hash) => {
    expect(parseShareHash(hash)).toBeNull();
  },
);

it("reads back the token of a view link", () => {
  const link = buildViewLink("https://example.test/app/", "to/k en");
  expect(link).toBe("https://example.test/app/#view/to%2Fk%20en");
  expect(parseViewHash(new URL(link).hash)).toBe("to/k en");
});

it.each(["", "#", "#view/", "#view", "#join?lib=a&room=b&key=c", "#other#view/token"])(
  "finds no view link in the hash %j",
  (hash) => {
    expect(parseViewHash(hash)).toBeNull();
  },
);

it.each(["#view/%", "#view/%E0%A4%A", "#view/%zz"])(
  "finds no view link in the hash %j, which does not decode",
  (hash) => {
    expect(parseViewHash(hash)).toBeNull();
  },
);
