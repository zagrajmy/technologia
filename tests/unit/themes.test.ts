import { describe, expect, it } from "vitest";

import { contrast, palette } from "../../src/mills/themes";
import { THEME_PRESETS } from "../../src/pacts/library";
import { THEMES } from "../../src/specs";

describe("contrast", () => {
  it.each([
    ["#000000", "#ffffff", 21],
    ["#ffffff", "#000000", 21],
    // The darkest channel values take the straight part of the WCAG curve, up to 10 of 255.
    ["#0a0a0a", "#000000", 1.0607053967],
    ["#0b0b0b", "#000000", 1.0669307153],
    ["#336699", "#ffffff", 5.9977868397],
    ["#ff0000", "#0000ff", 2.1489361702],
    ["#00ff00", "#000000", 15.304],
  ])("gives the WCAG ratio of %s and %s", (a, b, ratio) => {
    expect(contrast(a, b)).toBeCloseTo(ratio, 8);
  });
});

describe("palette", () => {
  it("gives no colours to a library that follows the device, whatever it replaced", () => {
    expect(palette({ preset: "device", grid: true, text: "#ffffff" })).toEqual({
      colours: null,
      lowContrast: [],
    });
  });

  it("puts a replaced colour on top of the pre-made theme", () => {
    expect(palette({ preset: "night", grid: true, background: "#101010" }).colours).toEqual({
      ...THEMES.night,
      background: "#101010",
    });
  });

  it.each(THEME_PRESETS)("finds every pair of the %s theme easy to read", (preset) => {
    expect(palette({ preset, grid: true }).lowContrast).toEqual([]);
  });

  it("names each pair that is hard to tell apart", () => {
    const theme = { preset: "paper", grid: true, text: "#fefefe", unlocks: "#e0e6ee" } as const;
    expect(palette(theme).lowContrast).toEqual([
      ["text", "node"],
      ["unlocks", "background"],
    ]);
  });
});
