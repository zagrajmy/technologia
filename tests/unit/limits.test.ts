import { expect, it, vi } from "vitest";

import type { CategoryDTO } from "../../src/pacts";

import { arrange, crossings } from "../../src/mills/layout";
import { palette } from "../../src/mills/themes";

// Low limits, so that a small case stands exactly on each of them.
vi.mock("../../src/specs", async (original) => ({
  ...(await original<object>()),
  ARRANGE_MAX_SWEPT_LINKS: 3,
  ARRANGE_MAX_SCALE: 1.2,
  MIN_LINE_CONTRAST: 21,
}));

const category = (ids: string[], links: Array<[string, string]>): CategoryDTO => ({
  name: "c",
  pinned: false,
  nodes: Object.fromEntries(
    ids.map((id, x) => [id, { name: id, description: "", x, y: 0, labels: {} }]),
  ),
  edges: Object.fromEntries(
    links.map(([source, target]) => [`${source}>${target}`, { source, target }]),
  ),
});

it("untangles a tree with as many links as the limit", () => {
  const links: Array<[string, string]> = [
    ["a", "underA"],
    ["b", "underB"],
    ["a", "underB"],
  ];
  const at = arrange(category(["a", "b", "underB", "underA"], links), {
    x: 0,
    y: 0,
    width: 1000,
    height: 600,
  });
  expect(crossings(links.map(([source, target]) => [at[source]!, at[target]!]))).toBe(0);
});

it("stops growing the layout at the largest scale", () => {
  const links: Array<[string, string]> = [
    ["a", "b"],
    ["c", "d"],
  ];
  // The two blocks fit side by side only in an area 1.2 times as wide.
  const at = arrange(category(["a", "c", "b", "d"], links), {
    x: 0,
    y: 0,
    width: 350,
    height: 100,
  });
  expect(at.c?.x).toBe(at.a?.x);
  expect(at.c?.y).toBeGreaterThan(at.b?.y ?? 0);
});

it("finds a pair with exactly the least contrast easy to tell apart", () => {
  const { lowContrast } = palette({
    preset: "night",
    grid: true,
    background: "#000000",
    link: "#ffffff",
    selected: "#fefefe",
  });
  expect(lowContrast).not.toContainEqual(["link", "background"]);
  expect(lowContrast).toContainEqual(["selected", "background"]);
});
