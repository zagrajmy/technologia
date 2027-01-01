import { expect, it } from "vitest";

import { publicNameProblem } from "../../src/mills/names";

it.each(["abc", "a-c", "a1c", "123", "a--b", "calm-otter-7", "a".repeat(40)])(
  "takes the public name %j",
  (name) => {
    expect(publicNameProblem(name)).toBeNull();
  },
);

it.each([
  "",
  "ab",
  "a".repeat(41),
  "-ab",
  "ab-",
  "-abc",
  "abc-",
  "Abc",
  "a_c",
  "a c",
  "a.c",
  "żółw",
  "abc\n",
  "x-abc!",
  "!abc-x",
])("refuses the public name %j for its shape", (name) => {
  expect(publicNameProblem(name)).toBe("shape");
});

it.each([
  "admin",
  "api",
  "app",
  "demo",
  "help",
  "join",
  "official",
  "support",
  "technologia",
  "view",
])("refuses the reserved public name %j", (name) => {
  expect(publicNameProblem(name)).toBe("reserved");
});
