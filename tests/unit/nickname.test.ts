import { expect, it } from "vitest";

import { suggestNickname } from "../../src/gates/web/react/nickname";
import { publicNameProblem } from "../../src/mills/names";

/** Gives the numbers in turn, as a stand-in for `Math.random`. */
const dice = (...rolls: number[]) => {
  let next = 0;
  return () => rolls[next++] ?? 0;
};

it("suggests an adjective, an animal and a number", () => {
  expect(suggestNickname(dice(0, 0, 0))).toBe("amber-badger-0");
  expect(suggestNickname(dice(0.2, 0.55, 0.007))).toBe("calm-otter-7");
  expect(suggestNickname(dice(0.999, 0.999, 0.9999))).toBe("witty-wombat-999");
});

it("suggests only nicknames that the service takes", () => {
  for (let count = 0; count < 200; count++) {
    const nickname = suggestNickname();
    expect(nickname).toMatch(/^[a-z]+-[a-z]+-\d{1,3}$/);
    expect(publicNameProblem(nickname)).toBeNull();
  }
});
