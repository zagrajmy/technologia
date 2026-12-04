import { expect, it } from "vitest";

import { buildShareLink, parseShareHash } from "../../src/gates/web/react/sharelink";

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
