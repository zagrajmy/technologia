import {
  type LibraryDTO,
  type PaletteDTO,
  type StoreWriterProtocol,
  THEME_COLOURS,
  type ThemeChoicesDTO,
  type ThemeColour,
  type ThemeDTO,
} from "../pacts";
import { MIN_LINE_CONTRAST, MIN_TEXT_CONTRAST, THEMES, UNSAVED_THEME_ID } from "../specs";

/** The WCAG relative luminance of a `#rrggbb` colour. */
function luminance(colour: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(colour.slice(at, at + 2), 16);
    // The WCAG limit of 0.04045 lies between the values 10 and 11 of a channel.
    return value <= 10 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Each colour that lies on another one, and the contrast the pair needs. */
const CONTRAST_PAIRS: Array<[ThemeColour, ThemeColour, number]> = [
  ["text", "node", MIN_TEXT_CONTRAST],
  ["link", "background", MIN_LINE_CONTRAST],
  ["ink", "background", MIN_TEXT_CONTRAST],
  ["selected", "background", MIN_LINE_CONTRAST],
  ["requires", "background", MIN_LINE_CONTRAST],
  ["unlocks", "background", MIN_LINE_CONTRAST],
];

/**
 * The colours a theme paints with: those of its pre-made theme, with the
 * replaced ones on top. The `device` preset ignores replaced colours, because
 * a fixed colour cannot fit both the light and the dark look.
 */
export function palette(theme: ThemeDTO): PaletteDTO {
  if (theme.preset === "device") return { colours: null, lowContrast: [] };
  const colours: Record<ThemeColour, string> = { ...THEMES[theme.preset] };
  for (const colour of THEME_COLOURS) colours[colour] = theme[colour] ?? colours[colour];
  return {
    colours,
    lowContrast: CONTRAST_PAIRS.filter(
      ([over, under, least]) => contrast(colours[over], colours[under]) < least,
    ).map(([over, under]) => [over, under]),
  };
}

type ThemeLook = Pick<ThemeDTO, "preset" | ThemeColour>;

/**
 * Equal for two themes that paint the same. The `device` preset ignores replaced
 * colours. A colour counts by its number, so the case of its letters does not matter.
 */
function lookKey(theme: ThemeLook): string {
  if (theme.preset === "device") return theme.preset;
  const numbers = THEME_COLOURS.map((colour) => {
    const value = theme[colour];
    return value && Number.parseInt(value.slice(1), 16);
  });
  return [theme.preset, ...numbers].join();
}

/** Which pre-made or saved theme the colours in use match, and whether unsaved colours exist. */
export function themeChoices({ theme, themes }: LibraryDTO): ThemeChoicesDTO {
  const key = lookKey(theme);
  const preset = key === theme.preset ? theme.preset : null;
  const { [UNSAVED_THEME_ID]: kept, ...named } = themes;
  let matched = preset !== null;
  const saved = Object.entries(named)
    .toSorted(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([id, { name, ...look }]) => {
      const current = !matched && lookKey(look) === key;
      matched ||= current;
      return { id, name, current };
    });
  return { preset, saved, unsaved: matched ? (kept ? "kept" : null) : "current" };
}

/** Keeps the colours in use as the one unsaved theme, when they match no pre-made and no saved theme. */
export function keepUnsaved(w: StoreWriterProtocol, library: LibraryDTO): void {
  if (themeChoices(library).unsaved !== "current") return;
  const { grid: _, ...look } = library.theme;
  w.put(["themes", UNSAVED_THEME_ID], { name: "", ...look });
}

/** A theme replaces the one before it whole: a colour it does not name goes back to its preset. */
export function writeTheme(
  w: StoreWriterProtocol,
  theme: Partial<ThemeDTO> & Pick<ThemeDTO, "preset">,
): void {
  w.put(["theme", "preset"], theme.preset);
  if (theme.grid !== undefined) w.put(["theme", "grid"], theme.grid);
  for (const colour of THEME_COLOURS) w.remove(["theme", colour]);
  for (const colour of THEME_COLOURS) {
    const value = theme[colour];
    if (value !== undefined) w.put(["theme", colour], value);
  }
}
